import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import express from "express";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { createSharedInventoryRoutes } from "./sharedRoutes.js";

after(() => centralDb.$disconnect());

test("stock y recetas no aceptan datos de otra cafetería", { skip: process.env.SHARED_INVENTORY_ISOLATION_TEST !== "1" }, async () => {
  const productA = randomUUID(), productB = randomUUID(), ingredientA = randomUUID(), ingredientB = randomUUID();
  for (const [user, workspaceId, product, ingredient] of [["inventory-user-a", "inventory-a", productA, ingredientA], ["inventory-user-b", "inventory-b", productB, ingredientB]] as const) {
    await withSharedWorkspace(centralDb, user, workspaceId, ["owner"], async (tx) => {
      const category = randomUUID();
      await tx.sharedInventoryImport.create({ data: { workspaceId, sourceHash: "x".repeat(64) } });
      await tx.sharedCatalogCategory.create({ data: { id: category, workspaceId, name: "Bebidas" } });
      await tx.sharedCatalogProduct.create({ data: { id: product, workspaceId, categoryId: category, legacyId: 1, name: "Café", price: 1000 } });
      await tx.sharedInventoryIngredient.create({ data: { id: ingredient, workspaceId, name: "Leche", unit: "l", quantity: 10 } });
    });
  }
  assert.equal(await centralDb.sharedInventoryIngredient.count({ where: { id: ingredientA } }), 0);
  await withSharedWorkspace(centralDb, "inventory-user-b", "inventory-b", ["owner"], async (tx) => {
    assert.equal(await tx.sharedInventoryIngredient.findUnique({ where: { id: ingredientA } }), null);
    assert.equal((await tx.sharedInventoryIngredient.updateMany({ where: { id: ingredientA }, data: { quantity: 0 } })).count, 0);
  });
  const app = express(); app.use(express.json());
  app.use("/:workspaceId/inventory", createSharedInventoryRoutes({ getSession: async (cookie) => cookie === "a" ? { user: { id: "inventory-user-a" } } : cookie === "b" ? { user: { id: "inventory-user-b" } } : null, allowedOrigin: (origin) => origin === "http://localhost:5174" }));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin servidor de pruebas");
  const send = (workspace: string, cookie: string, method: string, path: string, body?: unknown) => fetch(`http://127.0.0.1:${address.port}/${workspace}/inventory${path}`, { method, headers: { cookie, origin: "http://localhost:5174", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const movement = { id: randomUUID(), productId: productA, kind: "ajuste", amount: 10, minimum: 2, enabled: true, expectedVersion: 0, note: "Conteo" };
  try {
    assert.equal((await send("inventory-a", "a", "POST", "/movements", movement)).status, 201);
    const created = await send("inventory-a", "a", "POST", "/recipes", { name: "Café", productId: productA, ingredients: [{ ingredientId: ingredientA, unit: "ml", quantity: 200 }] });
    assert.equal(created.status, 201);
    const recipeA = await created.json() as { id: string };
    assert.equal((await send("inventory-a", "b", "GET", "/products")).status, 404);
    assert.equal((await send("inventory-a", "b", "POST", "/movements", { ...movement, id: randomUUID() })).status, 404);
    assert.equal((await send("inventory-b", "b", "GET", `/products/${productA}`)).status, 404);
    assert.equal((await send("inventory-b", "b", "POST", "/movements", { ...movement, id: randomUUID(), expectedVersion: 1 })).status, 404);
    assert.equal((await send("inventory-b", "b", "PUT", `/ingredients/${ingredientA}`, { name: "Alterado", unit: "l", quantity: 0, minimum: 0, version: 0 })).status, 404);
    assert.equal((await send("inventory-b", "b", "DELETE", `/ingredients/${ingredientA}`, { version: 0 })).status, 409);
    const recipe = { name: "Café", productId: productB, ingredients: [{ ingredientId: ingredientA, unit: "ml", quantity: 200 }] };
    assert.equal((await send("inventory-b", "b", "POST", "/recipes", recipe)).status, 400);
    assert.equal((await send("inventory-b", "b", "POST", "/recipes", { ...recipe, productId: productA, ingredients: [{ ingredientId: ingredientB, unit: "ml", quantity: 200 }] })).status, 400);
    assert.equal((await send("inventory-b", "b", "PUT", `/recipes/${recipeA.id}`, { ...recipe, ingredients: [{ ingredientId: ingredientB, unit: "ml", quantity: 200 }], version: 0 })).status, 404);
    assert.equal((await send("inventory-b", "b", "DELETE", `/recipes/${recipeA.id}`, { version: 0 })).status, 409);
    assert.equal((await withSharedWorkspace(centralDb, "inventory-user-a", "inventory-a", ["owner"], (tx) => tx.sharedInventoryRecipe.count({ where: { id: recipeA.id } }))), 1);
    const stock = await (await send("inventory-a", "a", "GET", `/products/${productA}`)).json() as { quantity: number; version: number };
    assert.equal(stock.quantity, 10); assert.equal(stock.version, 1);
    const a = await withSharedWorkspace(centralDb, "inventory-user-a", "inventory-a", ["owner"], (tx) => tx.sharedInventoryIngredient.findUniqueOrThrow({ where: { id: ingredientA } }));
    assert.equal(a.quantity.toString(), "10"); assert.equal(a.version, 0);
    const bRecipes = await (await send("inventory-b", "b", "GET", "/recipes")).json() as unknown[];
    assert.equal(bRecipes.length, 0);
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});
