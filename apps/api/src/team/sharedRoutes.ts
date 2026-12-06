import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb, type Prisma as CentralPrisma } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { validId } from "../catalog/validation.js";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { parseClock } from "./attendance.js";
import { hashPin, parseEmployee, pinLookup } from "./employee.js";
import { clockSharedEmployee, reconcileSharedClock } from "./sharedAttendance.js";
import { verifySharedEmployeeCode } from "./sharedVerify.js";
import { createEmployeeAccess } from "./employeeAccess.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };
const publicFields = { id: true, legacyId: true, name: true, role: true, active: true, pay: true, version: true, clockedIn: true, clockedInAt: true } as const;
class TeamNotReady extends Error {}
const versionValid = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < 2147483647;
const publicEmployee = <T extends { legacyId: bigint }>(row: T) => {
  if (row.legacyId < 1n || row.legacyId > BigInt(Number.MAX_SAFE_INTEGER)) throw new TeamNotReady("Identificador de empleado incompatible.");
  return { ...row, legacyId: Number(row.legacyId) };
};

/** No montar hasta completar y verificar todas las dependencias del POS. */
export function createSharedTeamRoutes(deps: Dependencies) {
  const routes = Router({ mergeParams: true });
  routes.use(async (req, res, next) => {
    try {
      if (req.method !== "GET" && !deps.allowedOrigin(req.get("origin"))) return res.sendStatus(403);
      const session = await deps.getSession(req.headers.cookie);
      if (!session || session.user.banned) return res.sendStatus(401);
      if (typeof req.params.workspaceId !== "string") return res.sendStatus(404);
      res.locals.actor = session.user.id; res.locals.workspace = req.params.workspaceId;
      res.set("Cache-Control", "no-store"); return next();
    } catch (error) { return next(error); }
  });
  const run = <T>(res: Response, work: (tx: CentralPrisma.TransactionClient, workspaceId: string) => Promise<T>) => {
    const workspaceId = res.locals.workspace as string;
    return withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner"], async (tx) => {
      if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new TeamNotReady("El equipo todavía no fue migrado.");
      return work(tx, workspaceId);
    }, undefined, 15000);
  };
  routes.get("/attendance/status", async (_req, res, next) => {
    try { const rows = await run(res, (tx, workspaceId) => tx.sharedEmployee.findMany({ where: { workspaceId, active: true, deletedAt: null }, select: { id: true, legacyId: true, name: true, role: true, clockedIn: true, clockedInAt: true }, orderBy: { name: "asc" } })); return res.json(rows.map(publicEmployee)); } catch (error) { return next(error); }
  });
  routes.get("/employees", async (_req, res, next) => {
    try { const rows = await run(res, (tx, workspaceId) => tx.sharedEmployee.findMany({ where: { workspaceId, deletedAt: null }, select: { ...publicFields, membership: { select: { user: { select: { username: true } } } } }, orderBy: [{ name: "asc" }, { id: "asc" }] })); return res.json(rows.map(({ membership, ...row }) => ({ ...publicEmployee(row), username: membership?.user.username ?? null }))); } catch (error) { return next(error); }
  });
  routes.post("/employees/:id/access", async (req, res, next) => {
    const { username, password } = req.body ?? {};
    if (!validId(req.params.id) || typeof username !== "string" || typeof password !== "string") return res.sendStatus(400);
    try {
      const created = await createEmployeeAccess(res.locals.actor, res.locals.workspace, req.params.id, username.trim(), password);
      return created ? res.status(201).json(created) : res.status(400).json({ error: "Revisá el usuario, la contraseña y que el empleado sea cajero o encargado activo." });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") return res.status(409).json({ error: "El usuario ya existe o el empleado ya tiene acceso." });
      return next(error);
    }
  });
  routes.post("/employees", async (req, res, next) => {
    const input = parseEmployee(req.body, true); if (!input?.pin) return res.status(400).json({ error: "Revisá los datos y el código del empleado." });
    try {
      const row = await run(res, async (tx, workspaceId) => {
        const rows = await tx.$queryRaw<Array<{ next_employee_legacy_id: bigint | null }>>`SELECT next_employee_legacy_id FROM shared_floor_imports WHERE workspace_id = ${workspaceId} FOR UPDATE`;
        const id = rows[0]?.next_employee_legacy_id;
        if (id == null || id > BigInt(Number.MAX_SAFE_INTEGER)) throw new TeamNotReady("La secuencia del equipo requiere revisión antes de crear empleados.");
        const employee = await tx.sharedEmployee.create({ data: { workspaceId, legacyId: id, name: input.name, role: input.role, active: input.active, pay: input.pay ?? Prisma.DbNull, pinHash: await hashPin(input.pin!), pinLookup: pinLookup(input.pin!, workspaceId) }, select: publicFields });
        await tx.sharedFloorImport.update({ where: { workspaceId }, data: { nextEmployeeLegacyId: id + 1n } });
        return publicEmployee(employee);
      });
      return res.status(201).json(row);
    } catch (error) { return next(error); }
  });
  routes.put("/employees/:id", async (req, res, next) => {
    const input = parseEmployee(req.body, false), version = req.body?.version;
    if (!validId(req.params.id) || !input || !versionValid(version)) return res.status(400).json({ error: "Revisá los datos del empleado." });
    try {
      const result = await run(res, async (tx, workspaceId) => {
        const pinData = input.pin ? { pinHash: await hashPin(input.pin), pinLookup: pinLookup(input.pin, workspaceId) } : {};
        const updated = await tx.sharedEmployee.updateMany({ where: { workspaceId, id: req.params.id, version, deletedAt: null, ...(input.active ? {} : { clockedIn: false }) }, data: { name: input.name, role: input.role, active: input.active, pay: input.pay ?? Prisma.DbNull, ...pinData, version: { increment: 1 } } });
        if (updated.count) {
          const membership = await tx.workspaceMembership.findUnique({ where: { workspaceId_employeeId: { workspaceId, employeeId: req.params.id } }, select: { userId: true, role: true } });
          const role = input.role === "Cajero" ? "staff" : input.role === "Encargado" ? "manager" : null;
          if (membership && (!input.active || !role || membership.role !== role)) {
            if (role && membership.role !== role) await tx.workspaceMembership.update({ where: { workspaceId_employeeId: { workspaceId, employeeId: req.params.id } }, data: { role } });
            await tx.session.deleteMany({ where: { userId: membership.userId } });
          }
        }
        return updated;
      });
      return result.count ? res.sendStatus(204) : res.status(409).json({ error: "El empleado cambió, ya no existe o está en turno. Registrá su salida y actualizá antes de guardar." });
    } catch (error) { return next(error); }
  });
  routes.delete("/employees/:id", async (req, res, next) => {
    if (!validId(req.params.id) || !versionValid(req.body?.version)) return res.sendStatus(400);
    try {
      const result = await run(res, async (tx, workspaceId) => {
        const updated = await tx.sharedEmployee.updateMany({ where: { workspaceId, id: req.params.id, version: req.body.version, deletedAt: null, clockedIn: false }, data: { active: false, deletedAt: new Date(), pinHash: "archived", pinLookup: null, version: { increment: 1 } } });
        if (updated.count) {
          const membership = await tx.workspaceMembership.findUnique({ where: { workspaceId_employeeId: { workspaceId, employeeId: req.params.id } }, select: { userId: true } });
          if (membership) await tx.session.deleteMany({ where: { userId: membership.userId } });
        }
        return updated;
      });
      return result.count ? res.sendStatus(204) : res.status(409).json({ error: "El empleado cambió, ya no existe o está en turno. Registrá su salida antes de eliminarlo." });
    } catch (error) { return next(error); }
  });
  routes.post("/employees/verify-code", async (req, res, next) => {
    const { employeeId, pin } = req.body ?? {};
    if (!Number.isSafeInteger(employeeId) || employeeId < 1 || typeof pin !== "string" || !/^\d{4}$/.test(pin)) return res.sendStatus(400);
    try {
      const employee = await run(res, (tx, workspaceId) => tx.sharedEmployee.findUnique({ where: { workspaceId_legacyId: { workspaceId, legacyId: BigInt(employeeId) } }, select: { id: true } }));
      const result = await verifySharedEmployeeCode(centralDb, res.locals.actor as string, res.locals.workspace as string, employee?.id ?? randomUUID(), pin);
      if (result.status === "valid") return res.sendStatus(204);
      if (result.status === "blocked") { res.set("Retry-After", "60"); return res.status(429).json({ error: "Demasiados intentos. Esperá antes de volver a intentar." }); }
      return res.status(400).json({ error: "Código incorrecto o empleado inactivo." });
    } catch (error) { return next(error); }
  });
  routes.post("/attendance/clock", async (req, res, next) => {
    const input = parseClock(req.body); if (!input) return res.status(400).json({ error: "Ingresá un código de cuatro números." });
    try {
      const result = await clockSharedEmployee(centralDb, res.locals.actor as string, res.locals.workspace as string, input);
      if (result.status === "completed") return res.json(result);
      if (result.status === "blocked") { res.set("Retry-After", String(result.retryAfter ?? 60)); return res.status(429).json({ error: "Demasiados intentos. Esperá un minuto." }); }
      return result.status === "invalid" ? res.status(400).json({ error: "Código incorrecto o empleado inactivo." }) : res.status(409).json({ error: "No se pudo completar este intento." });
    } catch (error) { return next(error); }
  });
  routes.post("/attendance/reconcile", async (req, res, next) => {
    if (!validId(req.body?.id)) return res.sendStatus(400);
    try { const result = await reconcileSharedClock(centralDb, res.locals.actor as string, res.locals.workspace as string, req.body.id); return result.status === "conflict" ? res.sendStatus(409) : res.json(result); } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404);
    if (error instanceof TeamNotReady) return res.status(409).json({ error: error.message });
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return res.status(409).json({ error: "Ese código ya pertenece a otro empleado." });
    return next(error);
  });
  return routes;
}
