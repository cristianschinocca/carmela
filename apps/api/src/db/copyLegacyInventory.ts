import { centralDb } from "@mistro/db/central";
import { tenantDatabase } from "@mistro/db/tenant";
import { withSharedWorkspace } from "./sharedWorkspace.js";
import { hash } from "./migrationHash.js";
import { legacyCatalogSnapshot } from "./legacyCatalogSnapshot.js";

export class InventoryCopyError extends Error {}

/** Copia interna; el origen sigue activo y el cambio definitivo requiere detener escrituras. */
export async function copyLegacyInventory(db: typeof centralDb, source: ReturnType<typeof tenantDatabase>, userId: string, workspaceId: string, verifyOnly = false) {
  return source.$transaction(async (legacy) => {
    await legacy.$executeRaw`LOCK TABLE "workspace_identity", "catalog_categories", "catalog_products", "inventory_ingredients", "inventory_recipes", "inventory_recipe_lines", "product_stock", "product_stock_movements" IN SHARE MODE`;
    const identity = await legacy.workspaceIdentity.findUnique({ where: { id: "workspace" } });
    if (identity?.workspaceId !== workspaceId) throw new InventoryCopyError("La base de origen no corresponde a esta cafetería.");

    const categories = await legacy.catalogCategory.findMany({ orderBy: { id: "asc" } });
    const products = await legacy.catalogProduct.findMany({ orderBy: { id: "asc" } });
    const ingredients = await legacy.inventoryIngredient.findMany({ orderBy: { id: "asc" } });
    const recipes = await legacy.inventoryRecipe.findMany({ orderBy: { id: "asc" } });
    const lines = await legacy.inventoryRecipeLine.findMany({ orderBy: [{ recipeId: "asc" }, { ingredientId: "asc" }] });
    const stocks = await legacy.productStock.findMany({ orderBy: { productId: "asc" } });
    const movements = await legacy.productStockMovement.findMany({ orderBy: { id: "asc" } });
    const catalog = { categories, products };
    const inventory = { ingredients, recipes, lines, stocks, movements };
    const sourceHash = hash({ catalog, inventory });
    const { sourceHash: catalogHash } = await legacyCatalogSnapshot(legacy, workspaceId, categories, products);

    return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`catalog-import:${workspaceId}`}, 0))`;
      const catalogImport = await tx.sharedCatalogImport.findUnique({ where: { workspaceId } });
      if (!catalogImport || catalogImport.sourceHash !== catalogHash) throw new InventoryCopyError("El catálogo debe copiarse y coincidir con el origen antes del inventario.");

      const targetCategories = await tx.sharedCatalogCategory.findMany({ orderBy: { id: "asc" } });
      const targetProducts = await tx.sharedCatalogProduct.findMany({ orderBy: { id: "asc" } });
      const withoutWorkspace = <T extends { workspaceId: string }>(rows: T[]) => rows.map(({ workspaceId: _workspaceId, ...row }) => row);
      if (hash(catalog) !== hash({ categories: withoutWorkspace(targetCategories), products: withoutWorkspace(targetProducts) })) {
        throw new InventoryCopyError("El catálogo de destino cambió; no se copió el inventario.");
      }
      const targetIngredients = await tx.sharedInventoryIngredient.findMany({ orderBy: { id: "asc" } });
      const targetRecipes = await tx.sharedInventoryRecipe.findMany({ orderBy: { id: "asc" } });
      const targetLines = await tx.sharedInventoryRecipeLine.findMany({ orderBy: [{ recipeId: "asc" }, { ingredientId: "asc" }] });
      const targetStocks = await tx.sharedProductStock.findMany({ orderBy: { productId: "asc" } });
      const targetMovements = await tx.sharedProductStockMovement.findMany({ orderBy: { id: "asc" } });
      const targetInventory = { ingredients: withoutWorkspace(targetIngredients), recipes: withoutWorkspace(targetRecipes), lines: withoutWorkspace(targetLines), stocks: withoutWorkspace(targetStocks), movements: withoutWorkspace(targetMovements) };
      const previous = await tx.sharedInventoryImport.findUnique({ where: { workspaceId } });
      if (previous) {
        if (previous.sourceHash !== sourceHash || hash(inventory) !== hash(targetInventory)) throw new InventoryCopyError("El inventario cambió después de la copia; requiere revisión.");
        return { copied: false, ingredients: ingredients.length, recipes: recipes.length, stocks: stocks.length, movements: movements.length };
      }
      if (verifyOnly) throw new InventoryCopyError("El inventario todavía no fue copiado.");
      if (targetIngredients.length || targetRecipes.length || targetLines.length || targetStocks.length || targetMovements.length) throw new InventoryCopyError("El inventario de destino no está vacío; no se sobrescribieron datos.");

      await tx.sharedInventoryIngredient.createMany({ data: ingredients.map((row) => ({ ...row, workspaceId, quantity: row.quantity.toString(), minimum: row.minimum.toString() })) });
      await tx.sharedInventoryRecipe.createMany({ data: recipes.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedInventoryRecipeLine.createMany({ data: lines.map((row) => ({ ...row, workspaceId, quantity: row.quantity.toString() })) });
      await tx.sharedProductStock.createMany({ data: stocks.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedProductStockMovement.createMany({ data: movements.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedInventoryImport.create({ data: { workspaceId, sourceHash } });
      return { copied: true, ingredients: ingredients.length, recipes: recipes.length, stocks: stocks.length, movements: movements.length };
    });
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}
