import { createPrintSettingsRoutes } from "../printing/routes.js";
import { createSharedSettingsRoutes } from "../settings/sharedRoutes.js";
import { Router } from "express";
import { centralDb } from "@mistro/db/central";
import { createSharedCatalogRoutes } from "../catalog/sharedRoutes.js";
import { createSharedInventoryRoutes } from "../inventory/sharedRoutes.js";
import { createSharedTeamRoutes } from "../team/sharedRoutes.js";
import { createSharedCashRoutes } from "../cash/sharedRoutes.js";
import { createSharedTerminalRoutes } from "../offline/sharedRoutes.js";
import { createSharedPosRoutes } from "../pos/sharedRoutes.js";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "./sharedWorkspace.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };

/** Agrupa los dominios para evitar seleccionar bases distintas para una misma cafetería. */
export function createSharedWorkspaceRoutes(deps: Dependencies) {
  const routes = Router();
  routes.get("/:workspaceId/check", async (req, res, next) => {
    try {
      const session = await deps.getSession(req.headers.cookie);
      if (!session || session.user.banned) return res.sendStatus(401);
      const workspaceId = req.params.workspaceId;
      const ready = await withSharedWorkspace(centralDb, session.user.id, workspaceId, ["owner"], async (tx) => {
        const catalog = await tx.sharedCatalogImport.findUnique({ where: { workspaceId } });
        const inventory = await tx.sharedInventoryImport.findUnique({ where: { workspaceId } });
        const floor = await tx.sharedFloorImport.findUnique({ where: { workspaceId } });
        const operations = await tx.sharedOperationsImport.findUnique({ where: { workspaceId } });
        return !!catalog && catalog.nextLegacyId !== null && !!inventory && !!floor && floor.nextEmployeeLegacyId !== null && !!operations;
      });
      res.set("Cache-Control", "no-store");
      return ready ? res.json({ id: workspaceId, available: true }) : res.status(409).json({ error: "La cafetería todavía no está lista en la base compartida." });
    } catch (error) { if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404); return next(error); }
  });
  routes.use("/:workspaceId/printing", createPrintSettingsRoutes(deps));
  routes.use("/:workspaceId/settings", createSharedSettingsRoutes(deps));
  routes.use("/:workspaceId/catalog", createSharedCatalogRoutes(deps));
  routes.use("/:workspaceId/inventory", createSharedInventoryRoutes(deps));
  routes.use("/:workspaceId/team", createSharedTeamRoutes(deps));
  routes.use("/:workspaceId/cash", createSharedCashRoutes(deps));
  routes.use("/:workspaceId/offline-terminal", createSharedTerminalRoutes(deps));
  routes.use("/:workspaceId/pos", createSharedPosRoutes(deps));
  return routes;
}
