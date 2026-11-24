import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError } from "../db/sharedWorkspace.js";
import { CashConflict, parseCashOperation } from "./service.js";
import { readSharedCash, sharedCashOperation } from "./sharedService.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };

/** No montar hasta que el POS y todos sus dominios usen la base compartida. */
export function createSharedCashRoutes(deps: Dependencies) {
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
  const read = (res: Response) => readSharedCash(centralDb, res.locals.actor as string, res.locals.workspace as string);
  routes.get("/active", async (_req, res, next) => {
    try { const shift = await read(res); return res.json(shift ? { id: shift.id } : null); } catch (error) { return next(error); }
  });
  routes.get("/current", async (_req, res, next) => {
    try { return res.json(await read(res)); } catch (error) { return next(error); }
  });
  routes.post("/operations", async (req, res, next) => {
    const input = parseCashOperation(req.body);
    if (!input) return res.status(400).json({ error: "Revisá los datos del movimiento." });
    try {
      const result = await sharedCashOperation(centralDb, res.locals.actor as string, res.locals.workspace as string, input);
      return res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404);
    if (error instanceof CashConflict) return res.status(409).json({ error: error.message });
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2003", "P2034"].includes(String(error.code))) return res.status(409).json({ error: "La caja o el movimiento cambió. Actualizá antes de continuar." });
    return next(error);
  });
  return routes;
}
