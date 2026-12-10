import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError } from "../db/sharedWorkspace.js";
import { claimPrintJob, finishPrintJob, pairPrintDevice, PrintDeviceError, revokePrintDevice } from "./deviceService.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };

/** Operaciones de vinculación solo para una sesión de propietario y un origen confiable. */
export function createPrintSettingsRoutes(deps: Dependencies) {
  const routes = Router({ mergeParams: true });
  routes.use(async (req, res, next) => {
    try {
      if (!deps.allowedOrigin(req.get("origin"))) return res.sendStatus(403);
      const session = await deps.getSession(req.headers.cookie);
      if (!session || session.user.banned) return res.sendStatus(401);
      if (typeof req.params.workspaceId !== "string") return res.sendStatus(404);
      res.locals.actor = session.user.id; res.locals.workspace = req.params.workspaceId;
      res.set("Cache-Control", "no-store"); return next();
    } catch (error) { return next(error); }
  });
  routes.post("/pair", async (_req, res, next) => {
    try { return res.json(await pairPrintDevice(centralDb, res.locals.actor as string, res.locals.workspace as string)); } catch (error) { return next(error); }
  });
  routes.post("/revoke", async (_req, res, next) => {
    try { await revokePrintDevice(centralDb, res.locals.actor as string, res.locals.workspace as string); return res.sendStatus(204); } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => error instanceof SharedWorkspaceAccessError ? res.sendStatus(404) : next(error));
  return routes;
}

/** La credencial de impresión solo permite reclamar y confirmar trabajos de su cafetería. */
export function createPrintAgentRoutes() {
  const routes = Router();
  const attempts = new Map<string, { count: number; until: number }>();
  routes.use((req, res, next) => {
    const now = Date.now();
    const ip = (process.env.NODE_ENV === "production" ? req.get("x-real-ip") : req.socket.remoteAddress) ?? "unknown";
    let limit = attempts.get(ip);
    if (!limit || limit.until <= now) {
      if (attempts.size >= 10000) for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      if (!attempts.has(ip) && attempts.size >= 10000) return res.sendStatus(429);
      limit = { count: 0, until: now + 60000 }; attempts.set(ip, limit);
    }
    if (++limit.count > 120) return res.sendStatus(429);
    return next();
  });
  routes.use((req, res, next) => {
    const match = /^Bearer ([a-f0-9]{64})$/.exec(req.get("authorization") ?? "");
    const actorId = req.get("x-print-owner") ?? "";
    const workspaceId = req.get("x-print-workspace") ?? "";
    if (!match || !actorId || actorId.length > 200 || !workspaceId || workspaceId.length > 200) return res.sendStatus(401);
    res.locals.device = { actorId, workspaceId, token: match[1] };
    res.set("Cache-Control", "no-store"); return next();
  });
  routes.post("/claim", async (_req, res, next) => {
    try { return res.json({ job: await claimPrintJob(centralDb, res.locals.device) }); } catch (error) { return next(error); }
  });
  routes.post("/finish", async (req, res, next) => {
    if (typeof req.body?.jobId !== "string" || (req.body?.state !== "sent" && req.body?.state !== "uncertain")) return res.sendStatus(400);
    try { await finishPrintJob(centralDb, res.locals.device, req.body.jobId, req.body.state); return res.sendStatus(204); } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => error instanceof PrintDeviceError || error instanceof SharedWorkspaceAccessError ? res.sendStatus(401) : next(error));
  return routes;
}
