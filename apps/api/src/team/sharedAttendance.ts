import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { validId } from "../catalog/validation.js";
import { parseClock } from "./attendance.js";
import { pinLookup, verifyPin } from "./employee.js";
import { failAttendanceGuard, lockAttendanceGuard, resetAttendanceGuard } from "./sharedAttendanceGuard.js";

type ClockInput = NonNullable<ReturnType<typeof parseClock>>;
type Result = { status: "completed"; name: string; kind: "Entrada" | "Salida"; at: string; replayed: boolean } | { status: "invalid" | "blocked" | "cancelled" | "conflict"; retryAfter?: number };
const completed = (row: { employeeName: string | null; kind: string | null; occurredAt: Date | null }, replayed: boolean): Result => ({ status: "completed", name: row.employeeName!, kind: row.kind as "Entrada" | "Salida", at: row.occurredAt!.toISOString(), replayed });

/** El actor procede de la sesión verificada; el PIN nunca se almacena en la operación. */
export async function clockSharedEmployee(db: typeof centralDb, userId: string, workspaceId: string, input: ClockInput): Promise<Result> {
  if (!parseClock(input)) return { status: "invalid" };
  const lookup = pinLookup(input.pin, workspaceId);
  const payloadHash = createHash("sha256").update(`${userId}\0${lookup}`).digest("hex");
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new Error("El equipo todavía no fue copiado.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`attendance:${workspaceId}:${input.id}`}, 0))`;
    const now = new Date();
    const guard = await lockAttendanceGuard(tx, workspaceId, userId, now);
    if (guard.blocked_until && guard.blocked_until > now) return { status: "blocked", retryAfter: Math.max(1, Math.ceil((guard.blocked_until.getTime() - now.getTime()) / 1000)) };
    const fail = async (): Promise<Result> => await failAttendanceGuard(tx, workspaceId, guard, now) ? { status: "blocked", retryAfter: 60 } : { status: "invalid" };
    const previous = await tx.sharedAttendanceOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous) {
      if (previous.actorId !== userId || (previous.status === "completed" && previous.payloadHash !== payloadHash)) return fail();
      return previous.status === "cancelled" ? { status: "cancelled" } : completed(previous, true);
    }
    const [employee] = await tx.$queryRaw<Array<{ id: string; name: string; pin_hash: string; active: boolean; deleted_at: Date | null; clocked_in: boolean }>>`SELECT id, name, pin_hash, active, deleted_at, clocked_in FROM shared_employees WHERE workspace_id = ${workspaceId} AND pin_lookup = ${lookup} FOR UPDATE`;
    if (!await verifyPin(input.pin, employee?.pin_hash) || !employee?.active || employee.deleted_at) return fail();
    await resetAttendanceGuard(tx, workspaceId, guard, now);
    const kind = employee.clocked_in ? "Salida" : "Entrada";
    await tx.sharedEmployee.update({ where: { id: employee.id }, data: { clockedIn: !employee.clocked_in, clockedInAt: employee.clocked_in ? null : now, version: { increment: 1 } } });
    await tx.sharedAttendanceOperation.create({ data: { workspaceId, id: input.id, status: "completed", payloadHash, employeeId: employee.id, employeeName: employee.name, kind, occurredAt: now, actorId: userId } });
    return { status: "completed", name: employee.name, kind, at: now.toISOString(), replayed: false };
  }, undefined, 15000);
}

export async function reconcileSharedClock(db: typeof centralDb, userId: string, workspaceId: string, id: string): Promise<Result> {
  if (!validId(id)) return { status: "invalid" };
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new Error("El equipo todavía no fue copiado.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`attendance:${workspaceId}:${id}`}, 0))`;
    const previous = await tx.sharedAttendanceOperation.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
    if (previous) {
      if (previous.actorId !== userId) return { status: "conflict" };
      return previous.status === "cancelled" ? { status: "cancelled" } : completed(previous, true);
    }
    await tx.sharedAttendanceOperation.create({ data: { workspaceId, id, status: "cancelled", actorId: userId } });
    return { status: "cancelled" };
  });
}
