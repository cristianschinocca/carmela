import { Router } from "express";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };

export function parseSettings(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const v = input as Record<string, unknown>;
  const limits = { name: 120, address: 240, hours: 500, instagram: 30 } as const;
  for (const [field, max] of Object.entries(limits)) {
    if (typeof v[field] !== "string" || (v[field] as string).length > max || /[\u0000-\u001f\u007f]/.test(v[field] as string)) return null;
  }
  const name = (v.name as string).trim(), address = (v.address as string).trim(), hours = (v.hours as string).trim();
  const instagram = (v.instagram as string).trim().replace(/^@/, "");
  if (!name || (instagram && !/^[a-zA-Z0-9._]{1,30}$/.test(instagram)) || !Number.isSafeInteger(v.version) || Number(v.version) < 0 || Number(v.version) >= 2147483647) return null;
  return { name, address, hours, instagram, version: v.version as number };
}

export function createSharedSettingsRoutes(deps: Dependencies) {
  const routes = Router({ mergeParams: true });
  routes.use(async (req, res, next) => {
    try {
      if (req.method !== "GET" && !deps.allowedOrigin(req.get("origin"))) return res.sendStatus(403);
      const session = await deps.getSession(req.headers.cookie);
      if (!session || session.user.banned) return res.sendStatus(401);
      res.locals.actor = session.user.id; res.locals.workspace = req.params.workspaceId;
      res.set("Cache-Control", "no-store"); return next();
    } catch (error) { return next(error); }
  });
  routes.get("/", async (_req, res, next) => {
    try {
      const workspaceId = res.locals.workspace as string;
      const data = await withSharedWorkspace(centralDb, res.locals.actor, workspaceId, ["owner"], async tx => {
        const settings = await tx.sharedBusinessSettings.findUnique({ where: { workspaceId } });
        if (settings) return { name: settings.name, address: settings.address, hours: settings.hours, instagram: settings.instagram, version: settings.version };
        const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } });
        return { name: workspace.name, address: "", hours: "", instagram: "", version: 0 };
      });
      return res.json(data);
    } catch (error) { if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404); return next(error); }
  });
  routes.put("/", async (req, res, next) => {
    const input = parseSettings(req.body);
    if (!input) return res.status(400).json({ error: "Revisá los datos del local." });
    try {
      const workspaceId = res.locals.workspace as string;
      const saved = await withSharedWorkspace(centralDb, res.locals.actor, workspaceId, ["owner"], async tx => {
        // El control de versión evita reemplazar cambios de otra terminal.
        if (input.version === 0) {
          return tx.$queryRaw<Array<{ version: number }>>`
            INSERT INTO shared_business_settings (workspace_id, name, address, hours, instagram, version)
            VALUES (${workspaceId}, ${input.name}, ${input.address}, ${input.hours}, ${input.instagram}, 1)
            ON CONFLICT (workspace_id) DO NOTHING RETURNING version`;
        }
        return tx.$queryRaw<Array<{ version: number }>>`
          UPDATE shared_business_settings SET name = ${input.name}, address = ${input.address},
            hours = ${input.hours}, instagram = ${input.instagram}, version = version + 1
          WHERE workspace_id = ${workspaceId} AND version = ${input.version} RETURNING version`;

      });
      if (!saved.length) return res.status(409).json({ error: "Los datos cambiaron en otra terminal. Actualizá antes de guardar." });
      return res.json({ ...input, version: saved[0].version });
    } catch (error) { if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404); return next(error); }
  });
  return routes;
}
