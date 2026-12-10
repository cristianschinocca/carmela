import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { hashPin } from "../team/employee.js";
import { SettlementError } from "./settlement.js";
import { reconcileSharedSettlement, settleSharedTableWithPin } from "./sharedSettlement.js";
import { parseCashOperation } from "../cash/service.js";
import { readSharedCash, sharedCashOperation } from "../cash/sharedService.js";
import { readSharedOfflineInventory } from "./sharedOfflineSnapshot.js";
import express from "express";
import { createSharedPosRoutes } from "./sharedRoutes.js";
import { createSharedCashRoutes } from "../cash/sharedRoutes.js";

after(() => centralDb.$disconnect());

test("cobra una sola vez y descuenta insumos y caja sin cruzar cafeterías", { skip: process.env.SHARED_POS_SETTLEMENT_TEST !== "1" }, async () => {
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "sale-user-a", "sale-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "sale-user-b", "sale-b", ["owner"], work);
  const employee = randomUUID(), other = randomUUID(), foreignEmployee = randomUUID(), sector = randomUUID(), foreignSector = randomUUID(), foreignTable = randomUUID(), category = randomUUID(), product = randomUUID(), ingredient = randomUUID(), recipe = randomUUID(), table = randomUUID(), shift = randomUUID();
  const pinHash = await hashPin("1937");
  await a(async (tx) => {
    await tx.sharedFloorImport.create({ data: { workspaceId: "sale-a", sourceHash: "x".repeat(64) } });
    await tx.sharedInventoryImport.create({ data: { workspaceId: "sale-a", sourceHash: "x".repeat(64) } });
    await tx.sharedOperationsImport.create({ data: { workspaceId: "sale-a", sourceHash: "x".repeat(64) } });
    await tx.sharedEmployee.createMany({ data: [{ id: employee, workspaceId: "sale-a", legacyId: 1, name: "Ana", role: "Mozo", pinHash }, { id: other, workspaceId: "sale-a", legacyId: 2, name: "Beto", role: "Mozo", pinHash }] });
    await tx.sharedFloorSector.create({ data: { id: sector, workspaceId: "sale-a", name: "Salón" } });
    await tx.sharedCatalogCategory.create({ data: { id: category, workspaceId: "sale-a", name: "Café" } });
    await tx.sharedCatalogProduct.create({ data: { id: product, workspaceId: "sale-a", categoryId: category, legacyId: 1, name: "Café", price: 1000 } });
    await tx.sharedInventoryIngredient.create({ data: { id: ingredient, workspaceId: "sale-a", name: "Jamón", unit: "kg", quantity: 1 } });
    await tx.sharedInventoryRecipe.create({ data: { id: recipe, workspaceId: "sale-a", productId: product, name: "Receta" } });
    await tx.sharedInventoryRecipeLine.create({ data: { workspaceId: "sale-a", recipeId: recipe, ingredientId: ingredient, quantity: 200, unit: "g" } });
    await tx.sharedProductStock.create({ data: { workspaceId: "sale-a", productId: product, quantity: 4 } });
    await tx.sharedDiningTable.create({ data: { id: table, workspaceId: "sale-a", sectorId: sector, number: 1, guests: 2, discount: 100, operatorId: employee } });
    await tx.sharedDiningTableItem.create({ data: { workspaceId: "sale-a", tableId: table, productId: product, quantity: 2, unitPrice: 1000 } });
    await tx.sharedCashShift.create({ data: { id: shift, workspaceId: "sale-a", openingAmount: 0, openedBy: "test" } });
  });
  await b(async (tx) => {
    await tx.sharedFloorImport.create({ data: { workspaceId: "sale-b", sourceHash: "x".repeat(64) } });
    await tx.sharedInventoryImport.create({ data: { workspaceId: "sale-b", sourceHash: "x".repeat(64) } });
    await tx.sharedOperationsImport.create({ data: { workspaceId: "sale-b", sourceHash: "x".repeat(64) } });
    await tx.sharedEmployee.create({ data: { id: foreignEmployee, workspaceId: "sale-b", legacyId: 1, name: "Otro", role: "Mozo", pinHash } });
    await tx.sharedFloorSector.create({ data: { id: foreignSector, workspaceId: "sale-b", name: "Salón" } });
    await tx.sharedDiningTable.create({ data: { id: foreignTable, workspaceId: "sale-b", sectorId: foreignSector, number: 1, clientKey: "mesa-1" } });
    await tx.sharedCashShift.create({ data: { id: randomUUID(), workspaceId: "sale-b", openingAmount: 0, openedBy: "test" } });
  });
  assert.equal(await centralDb.sharedDiningTable.count({ where: { id: table } }), 0, "Sin contexto no se deben exponer mesas compartidas.");
  await b(async (tx) => {
    assert.equal(await tx.sharedDiningTable.findUnique({ where: { id: table } }), null);
    assert.equal((await tx.sharedDiningTable.updateMany({ where: { id: table }, data: { guests: 99 } })).count, 0);
    assert.equal(await tx.sharedCatalogProduct.findUnique({ where: { id: product } }), null);
  });
  assert.equal((await a((tx) => tx.sharedDiningTable.findUniqueOrThrow({ where: { id: table } }))).guests, 2);
  const input = { id: randomUUID(), tableId: table, expectedVersion: 0, payment: "Efectivo" as const, expectedShiftId: shift };
  await assert.rejects(settleSharedTableWithPin(centralDb, "sale-user-b", "sale-a", input, employee, "1937"), SharedWorkspaceAccessError);
  await assert.rejects(settleSharedTableWithPin(centralDb, "sale-user-b", "sale-b", { ...input, expectedShiftId: undefined }, foreignEmployee, "1937"), (error) => error instanceof SettlementError && error.reason === "missing");
  assert.equal((await settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", input, employee, "0000")).status, "invalid");
  await assert.rejects(settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", { ...input, expectedShiftId: randomUUID() }, employee, "1937"), (error) => error instanceof SettlementError && error.reason === "cash");
  assert.equal((await a((tx) => tx.sharedInventoryIngredient.findUniqueOrThrow({ where: { id: ingredient } }))).quantity.toString(), "1");
  const results = await Promise.all([1, 2].map(() => settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", input, employee, "1937")));
  assert.deepEqual(results.map((row) => row.status === "completed" && row.replayed).sort(), [false, true]);
  assert.equal((await a((tx) => tx.sharedInventoryIngredient.findUniqueOrThrow({ where: { id: ingredient } }))).quantity.toString(), "0.6");
  assert.equal((await a((tx) => tx.sharedProductStock.findUniqueOrThrow({ where: { workspaceId_productId: { workspaceId: "sale-a", productId: product } } }))).quantity, 2);
  assert.equal((await a((tx) => tx.sharedCashShift.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId: "sale-a", id: shift } } }))).version, 1);
  assert.equal(await a((tx) => tx.sharedSale.count()), 1);
  assert.equal(await a((tx) => tx.sharedDiningTableItem.count({ where: { tableId: table } })), 0);
  assert.equal(await b((tx) => tx.sharedSale.count()), 0);
  const snapshot = await readSharedOfflineInventory(centralDb, "sale-user-a", "sale-a");
  assert.equal(snapshot.cash?.expectedAmount, "1900");
  assert.equal(snapshot.productStock[0].quantity, 2);
  assert.equal(snapshot.ingredients[0].quantity, "0.6");
  assert.equal(snapshot.recipes[0].ingredients[0].quantity, "200");
  assert.equal((await readSharedOfflineInventory(centralDb, "sale-user-b", "sale-b")).ingredients.length, 0);
  await assert.rejects(readSharedOfflineInventory(centralDb, "sale-user-b", "sale-a"), SharedWorkspaceAccessError);
  const app = express(); app.use(express.json());
  const deps = {
    getSession: async (cookie) => cookie === "a" ? { user: { id: "sale-user-a" } } : cookie === "b" ? { user: { id: "sale-user-b" } } : null,
    allowedOrigin: (origin) => origin === "http://localhost:5174",
  } satisfies Parameters<typeof createSharedPosRoutes>[0];
  app.use("/:workspaceId/pos", createSharedPosRoutes(deps));
  app.use("/:workspaceId/cash", createSharedCashRoutes(deps));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin servidor de pruebas");
  const url = `http://127.0.0.1:${address.port}/sale-a/pos`;
  try {
    assert.equal((await fetch(`${url}/accounts`)).status, 401);
    assert.equal((await fetch(`${url}/accounts`, { headers: { cookie: "b" } })).status, 404);
    assert.equal((await fetch(`${url}/accounts`, { headers: { cookie: "a" } })).status, 200);
    assert.equal((await fetch(`${url}/settlements/reconcile`, { method: "POST", headers: { cookie: "a", origin: "http://evil.invalid", "content-type": "application/json" }, body: JSON.stringify({ id: input.id, tableId: table }) })).status, 403);
    const reconciled = await fetch(`${url}/settlements/reconcile`, { method: "POST", headers: { cookie: "a", origin: "http://localhost:5174", "content-type": "application/json" }, body: JSON.stringify({ id: input.id, tableId: table }) });
    assert.deepEqual(await reconciled.json(), { status: "completed", total: "1900" });
    const replay = await fetch(`${url}/settlements`, { method: "POST", headers: { cookie: "a", origin: "http://localhost:5174", "content-type": "application/json" }, body: JSON.stringify({ ...input, operatorId: employee, employeePin: "1937" }) });
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), { saleId: input.id, total: "1900", replayed: true });
    const foreignUrl = `http://127.0.0.1:${address.port}/sale-b/pos`;
    const postForeign = (path: string, method: string, body: unknown) => fetch(`${foreignUrl}${path}`, { method, headers: { cookie: "b", origin: "http://localhost:5174", "content-type": "application/json" }, body: JSON.stringify(body) });
    const foreignAccounts = await fetch(`${foreignUrl}/accounts`, { headers: { cookie: "b" } });
    assert.equal(foreignAccounts.status, 200);
    assert.equal(((await foreignAccounts.json()) as Array<{ id: string }>).some((account) => account.id === table), false);
    const foreignEdit = { id: randomUUID(), tableId: table, expectedVersion: 1, guests: 2, billRequested: false, discount: 0, operatorId: foreignEmployee, employeePin: "1937", items: [{ id: randomUUID(), productId: product, quantity: 1, unitPrice: 1000, unitDiscount: 0, note: "" }] };
    assert.equal((await postForeign("/accounts", "PUT", foreignEdit)).status, 404);
    assert.equal((await postForeign("/accounts", "PUT", { ...foreignEdit, id: randomUUID(), tableId: foreignTable, expectedVersion: 0 })).status, 409);
    const ownTable = await b((tx) => tx.sharedDiningTable.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId: "sale-b", id: foreignTable } }, include: { items: true } }));
    assert.equal(ownTable.version, 0);
    assert.equal(ownTable.items.length, 0);
    assert.equal((await postForeign("/settlements", "POST", { ...input, id: randomUUID(), expectedShiftId: undefined, operatorId: foreignEmployee, employeePin: "1937" })).status, 404);
    const foreignReconcile = await postForeign("/settlements/reconcile", "POST", { id: input.id, tableId: table });
    assert.deepEqual(await foreignReconcile.json(), { status: "cancelled" });
    assert.equal(await b((tx) => tx.sharedSale.count()), 0);
    assert.equal(await a((tx) => tx.sharedSale.count()), 1);
    const shiftResponse = await fetch(`http://127.0.0.1:${address.port}/sale-a/cash/current`, { headers: { cookie: "a" } });
    assert.equal(shiftResponse.status, 200);
    assert.equal(((await shiftResponse.json()) as { expectedAmount: string }).expectedAmount, "1900");
    const offline = { account: { id: randomUUID(), tableId: table, expectedVersion: 0, guests: 2, billRequested: false, discount: 0, operatorId: employee, items: [{ id: randomUUID(), productId: product, quantity: 1, unitPrice: 1000, unitDiscount: 0, note: "" }] }, settlement: { ...input, id: randomUUID(), expectedVersion: 1 }, recipeVersions: [{ productId: product, recipeId: recipe, version: 0 }], occurredAt: new Date().toISOString(), employeePin: "1937" };
    const noTerminal = await fetch(`${url}/offline-settlements`, { method: "POST", headers: { cookie: "a", origin: "http://localhost:5174", "content-type": "application/json" }, body: JSON.stringify(offline) });
    assert.equal(noTerminal.status, 403);
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
  await assert.rejects(settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", input, other, "1937"), (error) => error instanceof SettlementError && error.reason === "operator");
  assert.equal((await reconcileSharedSettlement(centralDb, "sale-user-a", "sale-a", input.id, table)).status, "completed");
  const cancelled = { ...input, id: randomUUID() };
  assert.equal((await reconcileSharedSettlement(centralDb, "sale-user-a", "sale-a", cancelled.id, table)).status, "cancelled");
  await assert.rejects(settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", cancelled, employee, "1937"), (error) => error instanceof SettlementError && error.reason === "cancelled");
  const competingTables = [randomUUID(), randomUUID()];
  await a(async (tx) => {
    await tx.sharedProductStock.update({ where: { workspaceId_productId: { workspaceId: "sale-a", productId: product } }, data: { quantity: 6 } });
    for (const [index, id] of competingTables.entries()) {
      await tx.sharedDiningTable.create({ data: { workspaceId: "sale-a", id, sectorId: sector, number: index + 2, operatorId: employee } });
      await tx.sharedDiningTableItem.create({ data: { workspaceId: "sale-a", tableId: id, productId: product, quantity: 3, unitPrice: 1000 } });
    }
  });
  const competing = await Promise.allSettled(competingTables.map((tableId) => settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", { ...input, id: randomUUID(), tableId }, employee, "1937")));
  assert.equal(competing.filter((row) => row.status === "fulfilled" && row.value.status === "completed").length, 1);
  assert.equal((await a((tx) => tx.sharedInventoryIngredient.findUniqueOrThrow({ where: { id: ingredient } }))).quantity.toString(), "0");
  assert.equal(await a((tx) => tx.sharedDiningTableItem.count({ where: { tableId: { in: competingTables } } })), 1);
  assert.equal(await a((tx) => tx.sharedSale.count()), 2);
  const cash = await readSharedCash(centralDb, "sale-user-a", "sale-a");
  assert.equal(cash?.cashSales, "4900");
  assert.equal(cash?.expectedAmount, "4900");
  const close = parseCashOperation({ id: randomUUID(), action: "close", shiftId: shift, expectedVersion: 2, countedAmount: 4900, differenceReason: "" })!;
  const finalTable = randomUUID();
  await a(async (tx) => {
    await tx.sharedInventoryIngredient.update({ where: { id: ingredient }, data: { quantity: "0.2" } });
    await tx.sharedDiningTable.create({ data: { id: finalTable, workspaceId: "sale-a", sectorId: sector, number: 4, operatorId: employee } });
    await tx.sharedDiningTableItem.create({ data: { workspaceId: "sale-a", tableId: finalTable, productId: product, quantity: 1, unitPrice: 1000 } });
  });
  const finalSale = { ...input, id: randomUUID(), tableId: finalTable };
  const raced = await Promise.allSettled([sharedCashOperation(centralDb, "sale-user-a", "sale-a", close), settleSharedTableWithPin(centralDb, "sale-user-a", "sale-a", finalSale, employee, "1937")]);
  assert.equal(raced.filter((row) => row.status === "fulfilled").length, 1);
  const recorded = await a((tx) => tx.sharedSale.findUnique({ where: { workspaceId_id: { workspaceId: "sale-a", id: finalSale.id } } }));
  const currentShift = await a((tx) => tx.sharedCashShift.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId: "sale-a", id: shift } } }));
  if (recorded) { assert.equal(currentShift.closedAt, null); assert.equal(currentShift.version, 3); }
  else { assert.ok(currentShift.closedAt); assert.equal(currentShift.expectedAmount, 4900n); }
});
