import { supplierRoutes, SupplierConflict, parseSupplierIds, linkSuppliers } from "./suppliers.js";
import { Router, type NextFunction, type Request, type Response } from "express";
import { centralDb, type Prisma } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { validId } from "../catalog/validation.js";
import { parseStockChange, StockConflict } from "./productStock.js";
import { applySharedProductStockChange } from "./sharedProductStock.js";
import { compatibleUnits, parseIngredient, parseRecipe } from "./recipes.js";

type Dependencies = { getSession: (cookie: string | undefined) => Promise<{ user: { id: string; banned?: boolean | null } } | null>; allowedOrigin: (origin: string | undefined) => boolean };
class InventoryNotReady extends Error {}
const validVersion = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < 2147483647;

/** No montar hasta completar las demás dependencias del POS. */
export function createSharedInventoryRoutes(deps: Dependencies) {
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
  routes.use(supplierRoutes);
  routes.get("/products", async (req, res, next) => {
    const offset = req.query.offset ?? "0";
    if (typeof offset !== "string" || !/^\d{1,7}$/.test(offset)) return res.status(400).json({ error: "Paginación inválida." });
    try {
      const workspaceId = res.locals.workspace as string;
      const products = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        if (!await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new InventoryNotReady("El inventario todavía no fue migrado.");
        return tx.sharedCatalogProduct.findMany({ where: { workspaceId }, orderBy: [{ position: "asc" }, { id: "asc" }], skip: Number(offset), take: 101, select: { id: true, legacyId: true, sharedStock: true } });
      });
      return res.json({ items: products.slice(0, 100).map(({ id, legacyId, sharedStock }) => {
        if (legacyId <= 0n || legacyId > BigInt(Number.MAX_SAFE_INTEGER)) throw new InventoryNotReady("Identificador de producto incompatible.");
        if (!sharedStock) return { productId: id, legacyId: Number(legacyId), stock: null };
        const { workspaceId: _id, ...stock } = sharedStock;
        return { productId: id, legacyId: Number(legacyId), stock };
      }), nextOffset: products.length > 100 ? Number(offset) + 100 : null });
    } catch (error) { return next(error); }
  });
  routes.get("/products/:productId", async (req, res, next) => {
    if (!validId(req.params.productId)) return res.sendStatus(400);
    try {
      const workspaceId = res.locals.workspace as string;
      const product = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        if (!await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new InventoryNotReady("El inventario todavía no fue migrado.");
        return tx.sharedCatalogProduct.findUnique({ where: { workspaceId_id: { workspaceId, id: req.params.productId } }, select: { sharedStock: true } });
      });
      if (!product) return res.sendStatus(404);
      if (!product.sharedStock) return res.json({ productId: req.params.productId, quantity: 0, minimum: 0, enabled: false, version: 0 });
      const { workspaceId: _id, ...stock } = product.sharedStock; return res.json(stock);
    } catch (error) { return next(error); }
  });
  routes.get("/ingredients", async (_req, res, next) => {
    try {
      const workspaceId = res.locals.workspace as string;
      const ingredients = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        if (!await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new InventoryNotReady("El inventario todavía no fue migrado.");
        return tx.sharedInventoryIngredient.findMany({ where: { workspaceId }, include: { suppliers: { select: { supplierId: true } } }, orderBy: { name: "asc" } });
      });
      return res.json(ingredients.map(({ workspaceId: _id, suppliers, ...ingredient }) => ({ ...ingredient, supplierIds: suppliers.map(link => link.supplierId) })));
    } catch (error) { return next(error); }
  });
  routes.get("/recipes", async (_req, res, next) => {
    try {
      const workspaceId = res.locals.workspace as string;
      const recipes = await withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
        if (!await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new InventoryNotReady("El inventario todavía no fue migrado.");
        return tx.sharedInventoryRecipe.findMany({ where: { workspaceId }, include: { ingredients: true }, orderBy: { name: "asc" } });
      });
      return res.json(recipes.map(({ workspaceId: _id, ingredients, ...recipe }) => ({ ...recipe, ingredients: ingredients.map(({ workspaceId: _lineId, ...line }) => line) })));
    } catch (error) { return next(error); }
  });
  routes.post("/movements", async (req, res, next) => {
    const input = parseStockChange(req.body);
    if (!input) return res.status(400).json({ error: "Movimiento de stock inválido." });
    try {
      const result = await applySharedProductStockChange(centralDb, res.locals.actor as string, res.locals.workspace as string, input);
      return res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) { return next(error); }
  });
  const write = <T>(res: Response, work: (tx: Prisma.TransactionClient, workspaceId: string) => Promise<T>) => {
    const workspaceId = res.locals.workspace as string;
    return withSharedWorkspace(centralDb, res.locals.actor as string, workspaceId, ["owner", "manager", "staff"], async (tx) => {
      if (!await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new InventoryNotReady("El inventario todavía no fue migrado.");
      return work(tx, workspaceId);
    });
  };
  routes.post("/ingredients", async (req, res, next) => {
    const supplierIds = parseSupplierIds(req.body?.supplierIds ?? []);
    const input = parseIngredient(req.body); if (!input || !supplierIds) return res.status(400).json({ error: "Insumo inválido." });
    try { const { workspaceId: _id, ...ingredient } = await write(res, async (tx, workspaceId) => { const ingredient = await tx.sharedInventoryIngredient.create({ data: { ...input, workspaceId } }); await linkSuppliers(tx, workspaceId, ingredient.id, supplierIds!); return ingredient; }); return res.status(201).json(ingredient); } catch (error) { return next(error); }
  });
  routes.put("/ingredients/:id", async (req, res, next) => {
    const supplierIds = req.body?.supplierIds === undefined ? undefined : parseSupplierIds(req.body.supplierIds);
    const input = parseIngredient(req.body);
    if (supplierIds === null || !validId(req.params.id) || !input || !validVersion(req.body?.version)) return res.status(400).json({ error: "Insumo inválido." });
    try {
      const result = await write(res, async (tx, workspaceId) => {
        const rows = await tx.$queryRaw<Array<{ unit: string; version: number }>>`SELECT unit, version FROM shared_inventory_ingredients WHERE workspace_id = ${workspaceId} AND id = ${req.params.id}::uuid FOR UPDATE`;
        if (!rows.length) return "missing";
        if (rows[0].version !== req.body.version) return "conflict";
        if (rows[0].unit !== input.unit && await tx.sharedInventoryRecipeLine.count({ where: { workspaceId, ingredientId: req.params.id } })) return "used";
        await tx.sharedInventoryIngredient.update({ where: { workspaceId_id: { workspaceId, id: req.params.id } }, data: { ...input, version: { increment: 1 } } });
        if (supplierIds) await linkSuppliers(tx, workspaceId, req.params.id as string, supplierIds);
        return "ok";
      });
      if (result === "missing") return res.sendStatus(404);
      if (result === "conflict") return res.status(409).json({ error: "El insumo cambió; actualizá antes de guardar." });
      if (result === "used") return res.status(409).json({ error: "No podés cambiar la unidad de un insumo vinculado a una receta." });
      return res.sendStatus(204);
    } catch (error) { return next(error); }
  });
  routes.delete("/ingredients/:id", async (req, res, next) => {
    if (!validId(req.params.id) || !validVersion(req.body?.version)) return res.sendStatus(400);
    try { const result = await write(res, (tx, workspaceId) => tx.sharedInventoryIngredient.deleteMany({ where: { workspaceId, id: req.params.id, version: req.body.version } })); return res.sendStatus(result.count ? 204 : 409); } catch (error) { return next(error); }
  });
  routes.post("/recipes", async (req, res, next) => {
    const input = parseRecipe(req.body); if (!input) return res.status(400).json({ error: "Receta inválida." });
    try {
      const result = await write(res, async (tx, workspaceId) => {
        for (const line of [...input.ingredients].sort((a, b) => a.ingredientId.localeCompare(b.ingredientId))) {
          const rows = await tx.$queryRaw<Array<{ unit: "unidad" | "kg" | "g" | "l" | "ml" }>>`SELECT unit FROM shared_inventory_ingredients WHERE workspace_id = ${workspaceId} AND id = ${line.ingredientId}::uuid FOR UPDATE`;
          if (!rows.length || !compatibleUnits(rows[0].unit, line.unit)) return null;
        }
        if (!await tx.sharedCatalogProduct.findUnique({ where: { workspaceId_id: { workspaceId, id: input.productId } }, select: { id: true } })) return null;
        const recipe = await tx.sharedInventoryRecipe.create({ data: { workspaceId, name: input.name, productId: input.productId } });
        await tx.sharedInventoryRecipeLine.createMany({ data: input.ingredients.map((line) => ({ ...line, workspaceId, recipeId: recipe.id })) });
        const { workspaceId: _id, ...rest } = recipe;
        const ingredients = await tx.sharedInventoryRecipeLine.findMany({ where: { workspaceId, recipeId: recipe.id } });
        return { ...rest, ingredients: ingredients.map(({ workspaceId: _lineId, ...line }) => line) };
      });
      return result ? res.status(201).json(result) : res.status(400).json({ error: "Producto, insumo o unidad inválidos." });
    } catch (error) { return next(error); }
  });
  routes.put("/recipes/:id", async (req, res, next) => {
    const input = parseRecipe(req.body);
    if (!validId(req.params.id) || !input || !validVersion(req.body?.version)) return res.status(400).json({ error: "Receta inválida." });
    try {
      const result = await write(res, async (tx, workspaceId) => {
        const recipes = await tx.$queryRaw<Array<{ version: number }>>`SELECT version FROM shared_inventory_recipes WHERE workspace_id = ${workspaceId} AND id = ${req.params.id}::uuid FOR UPDATE`;
        if (!recipes.length) return "missing";
        if (recipes[0].version !== req.body.version) return "conflict";
        for (const line of [...input.ingredients].sort((a, b) => a.ingredientId.localeCompare(b.ingredientId))) {
          const rows = await tx.$queryRaw<Array<{ unit: "unidad" | "kg" | "g" | "l" | "ml" }>>`SELECT unit FROM shared_inventory_ingredients WHERE workspace_id = ${workspaceId} AND id = ${line.ingredientId}::uuid FOR UPDATE`;
          if (!rows.length || !compatibleUnits(rows[0].unit, line.unit)) return "invalid";
        }
        if (!await tx.sharedCatalogProduct.findUnique({ where: { workspaceId_id: { workspaceId, id: input.productId } }, select: { id: true } })) return "invalid";
        await tx.sharedInventoryRecipeLine.deleteMany({ where: { workspaceId, recipeId: req.params.id } });
        await tx.sharedInventoryRecipe.update({ where: { workspaceId_id: { workspaceId, id: req.params.id } }, data: { name: input.name, productId: input.productId, version: { increment: 1 } } });
        await tx.sharedInventoryRecipeLine.createMany({ data: input.ingredients.map((line) => ({ ...line, workspaceId, recipeId: req.params.id })) });
        return "ok";
      });
      if (result === "missing") return res.sendStatus(404);
      if (result === "conflict") return res.status(409).json({ error: "La receta cambió; actualizá antes de guardar." });
      if (result === "invalid") return res.status(400).json({ error: "Producto, insumo o unidad inválidos." });
      return res.sendStatus(204);
    } catch (error) { return next(error); }
  });
  routes.delete("/recipes/:id", async (req, res, next) => {
    if (!validId(req.params.id) || !validVersion(req.body?.version)) return res.sendStatus(400);
    try { const result = await write(res, (tx, workspaceId) => tx.sharedInventoryRecipe.deleteMany({ where: { workspaceId, id: req.params.id, version: req.body.version } })); return res.sendStatus(result.count ? 204 : 409); } catch (error) { return next(error); }
  });
  routes.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (error instanceof SharedWorkspaceAccessError) return res.sendStatus(404);
    if (error instanceof SupplierConflict) return res.status(409).json({ error: error.message });
    if (error instanceof InventoryNotReady) return res.status(409).json({ error: error.message });
    if (error instanceof StockConflict) return error.reason === "missing" ? res.status(404).json({ error: "Producto no encontrado." }) : res.status(409).json({ error: error.reason === "version" ? "El stock cambió; actualizá antes de continuar." : error.reason === "negative" ? "La cantidad resultante no es válida." : "La operación ya se utilizó con otros datos." });
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2003", "P2034"].includes(String(error.code))) return res.status(409).json({ error: "El stock cambió. Actualizá antes de continuar." });
    return next(error);
  });
  return routes;
}
