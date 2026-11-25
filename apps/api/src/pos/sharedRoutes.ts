import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { validId } from "../catalog/validation.js";
import { parseTerminal } from "../offline/terminal.js";
import { AccountError, parseAccountChange } from "./account.js";
import { parseAccountBatch } from "./accountBatch.js";
import { verifySharedEmployeeCodes } from "../team/sharedVerify.js";
import { reconcileSharedAccountBatch, saveSharedAccountBatch } from "./sharedAccountBatch.js";
import { changeSharedOperator } from "./sharedOperatorChange.js";
import { CounterError, parseCounterOpen } from "./counter.js";
import { FloorConflict, parseFloor } from "./floorSync.js";
import { parseRecipeVersions } from "./offlineSettlement.js";
import { parseSettlement, SettlementError } from "./settlement.js";
import { saveSharedAccountWithPin } from "./sharedAccountWithPin.js";
import { readSharedAccounts } from "./sharedAccountsRead.js";
import { openSharedCounter } from "./sharedCounter.js";
import { readSharedFloor, saveSharedFloor } from "./sharedFloorSync.js";
import { OfflineTerminalError, settleSharedOfflineWithPin } from "./sharedOfflineSettlement.js";
import { readSharedOfflineInventory } from "./sharedOfflineSnapshot.js";
import { reconcileSharedSettlement, settleSharedTableWithPin } from "./sharedSettlement.js";
import { readSharedSalesReport, readSharedSalesSummary } from "./sharedSalesReport.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };
const pinValid = (pin: unknown): pin is string => typeof pin === "string" && /^\d{4}$/.test(pin);

/** Router de integración: no debe montarse hasta migrar todos los dominios del POS. */
export function createSharedPosRoutes(deps: Dependencies) {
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
  const context = (res: Response) => [centralDb, res.locals.actor as string, res.locals.workspace as string] as const;
  const failure = (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404);
    if (error instanceof OfflineTerminalError) return res.status(403).json({ error: error.message });
    if (error instanceof AccountError || error instanceof SettlementError) return res.status(error.reason === "missing" ? 404 : 409).json({ error: error.message, code: error.reason });
    if (error instanceof CounterError || error instanceof FloorConflict) return res.status(409).json({ error: error.message });
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2003", "P2034"].includes(String(error.code))) return res.status(409).json({ error: "Los datos cambiaron. Actualizá antes de continuar." });
    return next(error);
  };
  const result = (res: Response, value: { status: string; replayed?: boolean }) => {
    if (value.status === "blocked") return res.status(429).json({ error: "Demasiados intentos. Esperá antes de reintentar." });
    if (value.status === "invalid") return res.status(400).json({ error: "Código incorrecto o empleado inactivo." });
    const { status: _status, ...body } = value;
    return res.status(value.replayed ? 200 : 201).json(body);
  };
  routes.get("/accounts", async (_req, res, next) => { try { return res.json(await readSharedAccounts(...context(res))); } catch (error) { return next(error); } });
  routes.get("/sales/summary", async (req, res, next) => {
    const from = typeof req.query.from === "string" ? new Date(req.query.from) : null;
    const to = typeof req.query.to === "string" ? new Date(req.query.to) : null;
    if (!from || !to || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to.getTime() - from.getTime() > 48 * 60 * 60 * 1000) return res.status(400).json({ error: "El período del resumen no es válido." });
    try { return res.json(await readSharedSalesSummary(res.locals.actor as string, res.locals.workspace as string, from, to)); } catch (error) { return next(error); }
  });
  routes.get("/sales/report", async (req, res, next) => {
    const from = typeof req.query.from === "string" ? new Date(req.query.from) : null;
    const to = typeof req.query.to === "string" ? new Date(req.query.to) : null;
    const timeZone = typeof req.query.timeZone === "string" ? req.query.timeZone : "";
    if (!from || !to || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to.getTime() - from.getTime() > 32 * 24 * 60 * 60 * 1000 || !timeZone || timeZone.length > 100) return res.status(400).json({ error: "El período del reporte no es válido." });
    try { new Intl.DateTimeFormat("en", { timeZone }); } catch { return res.status(400).json({ error: "La zona horaria no es válida." }); }
    try {
      return res.json(await readSharedSalesReport(res.locals.actor as string, res.locals.workspace as string, from, to, timeZone));
    } catch (error) { return next(error); }
  });
  routes.get("/sales", async (req, res, next) => {
    const from = typeof req.query.from === "string" ? new Date(req.query.from) : null;
    const to = typeof req.query.to === "string" ? new Date(req.query.to) : null;
    if (!from || !to || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to.getTime() - from.getTime() > 48 * 60 * 60 * 1000) return res.status(400).json({ error: "El período de ventas no es válido." });
    try {
      const workspaceId = res.locals.workspace as string;
      const sales = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner"], (tx) => tx.sharedSale.findMany({ where: { workspaceId, createdAt: { gte: from, lt: to } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 201, select: { id: true, tableName: true, createdAt: true, guests: true, subtotal: true, discount: true, total: true, payment: true, items: true } }));
      return res.json({ items: sales.slice(0, 200).map((sale) => ({ ...sale, subtotal: sale.subtotal.toString(), discount: sale.discount.toString(), total: sale.total.toString() })), hasMore: sales.length > 200 });
    } catch (error) { return next(error); }
  });
  routes.get("/floor", async (_req, res, next) => { try { return res.json(await readSharedFloor(...context(res))); } catch (error) { return next(error); } });
  routes.get("/offline-snapshot", async (_req, res, next) => { try { return res.json(await readSharedOfflineInventory(...context(res))); } catch (error) { return next(error); } });
  routes.put("/floor", async (req, res, next) => {
    const input = parseFloor(req.body); if (!input) return res.status(400).json({ error: "Plano inválido." });
    try { return res.json(await saveSharedFloor(...context(res), input)); } catch (error) { return next(error); }
  });
  routes.post("/counter", async (req, res, next) => {
    const input = parseCounterOpen(req.body); if (!input) return res.status(400).json({ error: "Indicá el responsable y su código." });
    try { return result(res, await openSharedCounter(...context(res), input)); } catch (error) { return next(error); }
  });
  routes.put("/accounts", async (req, res, next) => {
    const input = parseAccountChange(req.body); if (!input?.operatorId || !pinValid(req.body?.employeePin)) return res.status(400).json({ error: "Indicá el responsable y su código." });
    try { return result(res, await saveSharedAccountWithPin(...context(res), input, req.body.employeePin)); } catch (error) { return next(error); }
  });
  routes.put("/account-transfers", async (req, res, next) => {
    const input = parseAccountBatch(req.body);
    const authorizations: unknown = req.body?.authorizations;
    if (!input || !Array.isArray(authorizations) || authorizations.length < 1 || authorizations.length > 4 || authorizations.some((entry) => !entry || !validId(entry.employeeId) || !pinValid(entry.pin)) || new Set(authorizations.map((entry) => entry.employeeId)).size !== authorizations.length) return res.status(400).json({ error: "Indicá los códigos de los responsables." });
    try {
      const check = await verifySharedEmployeeCodes(...context(res), authorizations);
      if (check.status !== "valid") return result(res, check);
      const value = await saveSharedAccountBatch(...context(res), input, check.verified);
      return res.status(value.replayed ? 200 : 201).json(value);
    } catch (error) { return next(error); }
  });
  routes.post("/account-transfers/reconcile", async (req, res, next) => {
    if (!validId(req.body?.id)) return res.sendStatus(400);
    try { return res.json(await reconcileSharedAccountBatch(...context(res), req.body.id)); } catch (error) { return next(error); }
  });
  routes.put("/account-operator", async (req, res, next) => {
    const { id, tableId, expectedVersion, currentOperatorId, newOperatorId, currentPin, newPin } = req.body ?? {};
    if (!validId(id) || !validId(tableId) || !validId(currentOperatorId) || !validId(newOperatorId) || currentOperatorId === newOperatorId || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion > 2147483646 || !pinValid(currentPin) || !pinValid(newPin)) return res.status(400).json({ error: "Indicá ambos responsables y sus códigos." });
    try {
      const check = await verifySharedEmployeeCodes(...context(res), [{ employeeId: currentOperatorId, pin: currentPin }, { employeeId: newOperatorId, pin: newPin }]);
      if (check.status !== "valid") return result(res, check);
      const value = await changeSharedOperator(...context(res), { id, tableId, expectedVersion, currentOperatorId, newOperatorId }, check.verified);
      return res.status(value.replayed ? 200 : 201).json(value);
    } catch (error) { return next(error); }
  });
  routes.post("/settlements", async (req, res, next) => {
    const input = parseSettlement(req.body); if (!input || !validId(req.body?.operatorId) || !pinValid(req.body?.employeePin)) return res.status(400).json({ error: "Indicá el responsable y su código." });
    try { return result(res, await settleSharedTableWithPin(...context(res), input, req.body.operatorId, req.body.employeePin)); } catch (error) { return next(error); }
  });
  routes.post("/offline-settlements", async (req, res, next) => {
    const account = parseAccountChange(req.body?.account), settlement = parseSettlement(req.body?.settlement), versions = parseRecipeVersions(req.body?.recipeVersions);
    const terminal = parseTerminal({ deviceId: req.get("x-terminal-id"), token: req.get("x-terminal-token") });
    if (!account || !settlement || !versions || typeof req.body?.occurredAt !== "string" || !pinValid(req.body?.employeePin)) return res.status(400).json({ error: "Datos de sincronización inválidos." });
    if (!terminal) return res.status(403).json({ error: "Esta terminal no está autorizada para sincronizar cobros." });
    try { return result(res, await settleSharedOfflineWithPin(...context(res), account, settlement, versions, req.body.occurredAt, terminal, req.body.employeePin)); } catch (error) { return next(error); }
  });
  routes.post("/settlements/reconcile", async (req, res, next) => {
    if (!validId(req.body?.id) || !validId(req.body?.tableId)) return res.sendStatus(400);
    try { return res.json(await reconcileSharedSettlement(...context(res), req.body.id, req.body.tableId)); } catch (error) { return next(error); }
  });
  routes.use(failure);
  return routes;
}
