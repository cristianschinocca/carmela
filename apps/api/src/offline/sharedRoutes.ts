import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { parseTerminal } from "./terminal.js";

type Identity = NonNullable<ReturnType<typeof parseTerminal>>;
type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };
class TerminalConflict extends Error {}

/** No montar hasta que el POS y todos sus dominios usen la base compartida. */
export function createSharedTerminalRoutes(deps: Dependencies) {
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
  const run = (res: Response, identity: Identity | null, register: boolean) => {
    const actor = res.locals.actor as string, workspaceId = res.locals.workspace as string;
    return withSharedWorkspace(centralDb, actor, workspaceId, ["owner"], async (tx) => {
      if (!await tx.sharedOperationsImport.findUnique({ where: { workspaceId } })) throw new TerminalConflict("La migración de operaciones todavía no está completa.");
      if (register && identity) await tx.sharedOfflineTerminal.createMany({ data: [{ workspaceId, deviceId: identity.deviceId, tokenHash: createHash("sha256").update(identity.token).digest("hex"), registeredBy: actor }], skipDuplicates: true });
      const terminal = await tx.sharedOfflineTerminal.findUnique({ where: { workspaceId } });
      const actual = terminal ? Buffer.from(terminal.tokenHash, "hex") : Buffer.alloc(0);
      const candidate = identity ? createHash("sha256").update(identity.token).digest() : Buffer.alloc(0);
      const isCurrent = !!terminal && !!identity && terminal.deviceId === identity.deviceId && actual.length === candidate.length && timingSafeEqual(actual, candidate);
      if (register && !isCurrent) throw new TerminalConflict("Ya hay otra PC registrada para esta cafetería.");
      return { registered: !!terminal, isCurrent, registeredAt: terminal?.registeredAt ?? null };
    });
  };
  routes.get("/", async (req, res, next) => {
    try { return res.json(await run(res, parseTerminal({ deviceId: req.get("x-terminal-id"), token: req.get("x-terminal-token") }), false)); } catch (error) { return next(error); }
  });
  routes.post("/", async (req, res, next) => {
    const identity = parseTerminal(req.body);
    if (!identity) return res.status(400).json({ error: "Datos de terminal inválidos." });
    try { return res.json(await run(res, identity, true)); } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404);
    if (error instanceof TerminalConflict) return res.status(409).json({ error: error.message });
    return next(error);
  });
  return routes;
}
