import type { RequestHandler } from "express";
import { centralDb } from "@mistro/db/central";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null> };

/** Selecciona una sola fuente a partir de la membresía del servidor, nunca del navegador. */
export function workspaceStorageSelector(deps: Dependencies): RequestHandler {
  return async (req, res, next) => {
    try {
      const session = await deps.getSession(req.headers.cookie);
      if (!session || session.user.banned) return res.sendStatus(401);
      const workspaceId = req.params.workspaceId;
      if (typeof workspaceId !== "string") return res.sendStatus(404);
      const workspace = await centralDb.workspace.findFirst({ where: { id: workspaceId, status: "active", memberships: { some: { userId: session.user.id } } }, select: { storageMode: true } });
      if (!workspace) return res.sendStatus(404);
      if (workspace.storageMode !== "legacy" && workspace.storageMode !== "shared") return res.sendStatus(503);
      res.locals.workspaceStorage = workspace.storageMode;
      res.set("Cache-Control", "no-store"); return next();
    } catch (error) { return next(error); }
  };
}
