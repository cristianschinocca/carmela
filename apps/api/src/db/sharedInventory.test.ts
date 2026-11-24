import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "./sharedWorkspace.js";

after(() => centralDb.$disconnect());

test("stock y recetas mantienen aislamiento y precisión entre cafeterías", { skip: process.env.SHARED_INVENTORY_TEST !== "1" }, async () => {
  const category = randomUUID(), product = randomUUID(), ingredient = randomUUID(), recipe = randomUUID();
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "import-user-a", "import-cafe-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "import-user-b", "import-cafe-b", ["owner"], work);
  await a(async (tx) => {
    await tx.sharedCatalogCategory.create({ data: { id: category, workspaceId: "import-cafe-a", name: category } });
    await tx.sharedCatalogProduct.create({ data: { id: product, workspaceId: "import-cafe-a", legacyId: Date.now(), categoryId: category, name: "Producto", price: 100 } });
    await tx.sharedInventoryIngredient.create({ data: { id: ingredient, workspaceId: "import-cafe-a", name: ingredient, unit: "kg", quantity: "0.600001", minimum: "0.200000" } });
    await tx.sharedInventoryRecipe.create({ data: { id: recipe, workspaceId: "import-cafe-a", name: "Receta", productId: product } });
    await tx.sharedInventoryRecipeLine.create({ data: { workspaceId: "import-cafe-a", recipeId: recipe, ingredientId: ingredient, quantity: "200", unit: "g" } });
    await tx.sharedProductStock.create({ data: { workspaceId: "import-cafe-a", productId: product, quantity: 3 } });
  });
  assert.equal((await a((tx) => tx.sharedInventoryIngredient.findUniqueOrThrow({ where: { id: ingredient } }))).quantity.toString(), "0.600001");
  assert.equal(await b((tx) => tx.sharedInventoryIngredient.count({ where: { id: ingredient } })), 0);
  assert.equal(await centralDb.sharedProductStock.count({ where: { productId: product } }), 0);
  await assert.rejects(b((tx) => tx.sharedProductStock.create({ data: { workspaceId: "import-cafe-b", productId: product, quantity: 1 } })));
  await assert.rejects(b((tx) => tx.sharedInventoryRecipeLine.create({ data: { workspaceId: "import-cafe-b", recipeId: recipe, ingredientId: ingredient, quantity: 1, unit: "g" } })));
  const categoryB = randomUUID(), productB = randomUUID(), recipeB = randomUUID();
  await b(async (tx) => {
    await tx.sharedCatalogCategory.create({ data: { id: categoryB, workspaceId: "import-cafe-b", name: categoryB } });
    await tx.sharedCatalogProduct.create({ data: { id: productB, workspaceId: "import-cafe-b", categoryId: categoryB, legacyId: Date.now(), name: "Producto", price: 100 } });
    await tx.sharedInventoryRecipe.create({ data: { id: recipeB, workspaceId: "import-cafe-b", name: "Receta", productId: productB } });
  });
  await assert.rejects(b((tx) => tx.sharedInventoryRecipeLine.create({ data: { workspaceId: "import-cafe-b", recipeId: recipeB, ingredientId: ingredient, quantity: 1, unit: "g" } })));
  await assert.rejects(a((tx) => tx.sharedInventoryIngredient.update({ where: { id: ingredient }, data: { quantity: -1 } })));
  assert.equal((await a((tx) => tx.sharedInventoryIngredient.findUniqueOrThrow({ where: { id: ingredient } }))).quantity.toString(), "0.600001");
});

test("rechaza el acceso si falta aislamiento en una tabla de inventario", { skip: process.env.SHARED_INVENTORY_EXPECT_MISCONFIG !== "1" }, async () => {
  await assert.rejects(withSharedWorkspace(centralDb, "import-user-a", "import-cafe-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
});
