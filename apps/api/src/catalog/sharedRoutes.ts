import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb, type Prisma } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { categoryInput, productInput, validId } from "./validation.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };
class CatalogNotReady extends Error {}

/** No montar hasta conectar todas las operaciones del catálogo y sus dependencias. */
export function createSharedCatalogRoutes(deps: Dependencies) {
  const routes = Router({ mergeParams: true });
  routes.use(async (req, res, next) => {
    try {
      if (!["GET", "HEAD"].includes(req.method) && !deps.allowedOrigin(req.get("origin"))) return res.sendStatus(403);
      const session = await deps.getSession(req.headers.cookie);
      if (!session || session.user.banned) return res.sendStatus(401);
      if (typeof req.params.workspaceId !== "string") return res.sendStatus(404);
      res.locals.actor = session.user.id; res.locals.workspace = req.params.workspaceId;
      res.set("Cache-Control", "no-store"); return next();
    } catch (error) { return next(error); }
  });
  routes.get("/categories", async (_req, res, next) => {
    try {
      const workspaceId = res.locals.workspace as string;
      const categories = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        if (!await tx.sharedCatalogImport.findUnique({ where: { workspaceId } })) throw new Error("El catálogo compartido todavía no está preparado.");
        return tx.sharedCatalogCategory.findMany({ where: { workspaceId }, orderBy: [{ position: "asc" }, { id: "asc" }] });
      });
      return res.json(categories.map(({ workspaceId: _workspaceId, ...category }) => category));
    } catch (error) { return next(error); }
  });
  routes.get("/products", async (req, res, next) => {
    const raw = req.query.offset ?? "0";
    if (typeof raw !== "string" || !/^\d{1,7}$/.test(raw)) return res.status(400).json({ error: "Paginación inválida." });
    try {
      const workspaceId = res.locals.workspace as string;
      const products = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        if (!await tx.sharedCatalogImport.findUnique({ where: { workspaceId } })) throw new Error("El catálogo compartido todavía no está preparado.");
        return tx.sharedCatalogProduct.findMany({ where: { workspaceId }, orderBy: [{ position: "asc" }, { id: "asc" }], skip: Number(raw), take: 101 });
      });
      return res.json({ items: products.slice(0, 100).map(({ workspaceId: _workspaceId, legacyId, ...product }) => {
        const id = Number(legacyId);
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Identificador de producto incompatible.");
        return { ...product, legacyId: id };
      }), nextOffset: products.length > 100 ? Number(raw) + 100 : null });
    } catch (error) { return next(error); }
  });
  routes.post("/products", async (req, res, next) => {
    const data = productInput(req.body);
    if (!data) return res.status(400).json({ error: "Datos de producto inválidos." });
    try {
      const workspaceId = res.locals.workspace as string;
      const product = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        const rows = await tx.$queryRaw<Array<{ next_legacy_id: bigint | null }>>`SELECT next_legacy_id FROM shared_catalog_imports WHERE workspace_id = ${workspaceId} FOR UPDATE`;
        const id = rows[0]?.next_legacy_id;
        if (id == null || id > BigInt(Number.MAX_SAFE_INTEGER)) throw new CatalogNotReady("La secuencia del catálogo requiere revisión antes de crear productos.");
        const created = await tx.sharedCatalogProduct.create({ data: { ...data, workspaceId, legacyId: id } });
        await tx.sharedCatalogImport.update({ where: { workspaceId }, data: { nextLegacyId: id + 1n } });
        return created;
      });
      const { workspaceId: _workspaceId, legacyId, ...rest } = product;
      return res.status(201).json({ ...rest, legacyId: Number(legacyId) });
    } catch (error) { return next(error); }
  });
  // Todas las escrituras comparten este bloqueo por cafetería, incluido el alta.
  const write = <T>(res: Response, work: (tx: Prisma.TransactionClient, workspaceId: string) => Promise<T>) => {
    const workspaceId = res.locals.workspace as string;
    return withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
      const rows = await tx.$queryRaw<Array<{ workspace_id: string }>>`SELECT workspace_id FROM shared_catalog_imports WHERE workspace_id = ${workspaceId} FOR UPDATE`;
      if (!rows.length) throw new CatalogNotReady("El catálogo compartido todavía no está preparado.");
      return work(tx, workspaceId);
    }, undefined, 30000);
  };
  routes.post("/categories", async (req, res, next) => {
    const data = categoryInput(req.body); if (!data) return res.status(400).json({ error: "Datos de categoría inválidos." });
    try { const { workspaceId: _id, ...category } = await write(res, (tx, workspaceId) => tx.sharedCatalogCategory.create({ data: { ...data, workspaceId } })); return res.status(201).json(category); } catch (error) { return next(error); }
  });
  routes.put("/categories/:id", async (req, res, next) => {
    const data = categoryInput(req.body); if (!validId(req.params.id) || !data) return res.status(400).json({ error: "Datos de categoría inválidos." });
    try { const { workspaceId: _id, ...category } = await write(res, (tx, workspaceId) => tx.sharedCatalogCategory.update({ where: { workspaceId_id: { workspaceId, id: req.params.id } }, data })); return res.json(category); } catch (error) { return next(error); }
  });
  routes.delete("/categories/:id", async (req, res, next) => {
    if (!validId(req.params.id)) return res.sendStatus(400);
    try { await write(res, (tx, workspaceId) => tx.sharedCatalogCategory.delete({ where: { workspaceId_id: { workspaceId, id: req.params.id } } })); return res.sendStatus(204); } catch (error) { return next(error); }
  });
  routes.put("/products/:id", async (req, res, next) => {
    const data = productInput(req.body); if (!validId(req.params.id) || !data) return res.status(400).json({ error: "Datos de producto inválidos." });
    try {
      const result = await write(res, async (tx, workspaceId) => {
        const { workspaceId: _id, legacyId, ...product } = await tx.sharedCatalogProduct.update({ where: { workspaceId_id: { workspaceId, id: req.params.id } }, data });
        if (legacyId <= 0n || legacyId > BigInt(Number.MAX_SAFE_INTEGER)) throw new CatalogNotReady("Identificador de producto incompatible.");
        return { ...product, legacyId: Number(legacyId) };
      });
      return res.json(result);
    } catch (error) { return next(error); }
  });
  routes.delete("/products/:id", async (req, res, next) => {
    if (!validId(req.params.id)) return res.sendStatus(400);
    try { await write(res, (tx, workspaceId) => tx.sharedCatalogProduct.delete({ where: { workspaceId_id: { workspaceId, id: req.params.id } } })); return res.sendStatus(204); } catch (error) { return next(error); }
  });
  routes.put("/order/:kind", async (req, res, next) => {
    const { kind } = req.params, ids: unknown = req.body?.ids;
    if ((kind !== "products" && kind !== "categories") || !Array.isArray(ids) || ids.length > 1000 || !ids.every(validId) || new Set(ids).size !== ids.length) return res.status(400).json({ error: "El orden solicitado no es válido." });
    try {
      const updated = await write(res, async (tx, workspaceId) => {
        const rows = kind === "products" ? await tx.sharedCatalogProduct.findMany({ where: { workspaceId }, select: { id: true } }) : await tx.sharedCatalogCategory.findMany({ where: { workspaceId }, select: { id: true } });
        const present = new Set(rows.map((row) => row.id));
        if (rows.length !== ids.length || ids.some((id: string) => !present.has(id))) return false;
        for (const [position, id] of ids.entries()) {
          if (kind === "products") await tx.sharedCatalogProduct.update({ where: { workspaceId_id: { workspaceId, id } }, data: { position } });
          else await tx.sharedCatalogCategory.update({ where: { workspaceId_id: { workspaceId, id } }, data: { position } });
        }
        return true;
      });
      return updated ? res.sendStatus(204) : res.status(409).json({ error: "El catálogo cambió. Actualizá la página y volvé a intentar." });
    } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404);
    if (error instanceof CatalogNotReady) return res.status(409).json({ error: error.message });
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2003"].includes(String(error.code))) return res.status(409).json({ error: "La categoría o el producto no están disponibles." });
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") return res.status(404).json({ error: "No se encontró el registro." });
    return next(error);
  });
  return routes;
}
