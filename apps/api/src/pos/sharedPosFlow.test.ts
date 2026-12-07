import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import express from "express";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { createSharedWorkspaceRoutes } from "../db/sharedWorkspaceRoutes.js";
import { workspaceStorageSelector } from "../db/workspaceStorage.js";

after(() => centralDb.$disconnect());

test("flujo compartido integra equipo, catálogo, inventario, mesas y caja", { skip: process.env.SHARED_POS_FLOW_TEST !== "1" }, async () => {
  const warnings: string[] = [];
  const onWarning = (warning: Error) => { if (warning.message.includes("Calling client.query() when the client is already executing")) warnings.push(warning.message); };
  process.on("warning", onWarning);
  const actor = "flow-user-a", workspaceId = "flow-a";
  await withSharedWorkspace(centralDb, actor, workspaceId, ["owner"], async (tx) => {
    await tx.sharedCatalogImport.create({ data: { workspaceId, sourceHash: "x".repeat(64), categoryCount: 0, productCount: 0, nextLegacyId: 1 } });
    await tx.sharedInventoryImport.create({ data: { workspaceId, sourceHash: "x".repeat(64) } });
    await tx.sharedFloorImport.create({ data: { workspaceId, sourceHash: "x".repeat(64), nextEmployeeLegacyId: 1 } });
    await tx.sharedOperationsImport.create({ data: { workspaceId, sourceHash: "x".repeat(64) } });
  });
  const deps = { getSession: async (cookie: string | undefined) => cookie === "a" ? { user: { id: actor } } : cookie === "b" ? { user: { id: "flow-user-b" } } : null, allowedOrigin: (origin: string | undefined) => origin === "http://localhost:5174" };
  const app = express(); app.use(express.json());
  const shared = createSharedWorkspaceRoutes(deps);
  app.use("/api/workspaces/:workspaceId", workspaceStorageSelector(deps));
  app.use("/api/workspaces", (req, res, next) => res.locals.workspaceStorage === "shared" ? shared(req, res, (error?: unknown) => error ? next(error) : res.sendStatus(404)) : next());
  app.use("/api/workspaces", (_req, res) => res.json({ source: "legacy" }));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin servidor de pruebas");
  const base = `http://127.0.0.1:${address.port}/api/workspaces/${workspaceId}`;
  const request = (method: string, path: string, body?: unknown, cookie = "a") => fetch(`${base}${path}`, { method, headers: { cookie, origin: "http://localhost:5174", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const expect = async <T>(response: Response, status: number): Promise<T> => { assert.equal(response.status, status, await response.clone().text()); return response.json() as Promise<T>; };
  try {
    assert.equal((await request("GET", "/pos/accounts", undefined, "b")).status, 404);
    assert.equal((await request("GET", "/check", undefined, "b")).status, 404);
    assert.deepEqual(await expect(await request("GET", "/check"), 200), { id: workspaceId, available: true });
    const legacy = await fetch(`http://127.0.0.1:${address.port}/api/workspaces/flow-b/check`, { headers: { cookie: "b" } });
    assert.deepEqual(await legacy.json(), { source: "legacy" });
    assert.equal((await request("GET", "/pos/nonexistent")).status, 404);
    const floorChange = { id: randomUUID(), expectedVersion: 0, sectors: [{ id: "salon", label: "Salón", description: "Mesas interiores", limit: 60, columns: 9, start: 1, minHeight: 186 }], tables: [{ id: "mesa-1", area: "salon", name: "Mesa 1", x: 0, y: 0, slot: 0 }, { id: "mesa-2", area: "salon", name: "Mesa 2", x: 1, y: 0, slot: 1 }] };
    assert.equal((await expect<{ version: number }>(await request("PUT", "/pos/floor", floorChange), 200)).version, 1);
    const floor = await expect<{ initialized: boolean; tables: Array<{ id: string }> }>(await request("GET", "/pos/floor"), 200);
    assert.equal(floor.initialized, true);
    assert.deepEqual(floor.tables.map((table) => table.id), ["mesa-1", "mesa-2"]);
    const initialAccounts = await expect<Array<{ id: string; clientKey: string }>>(await request("GET", "/pos/accounts"), 200);
    const tableId = initialAccounts.find((entry) => entry.clientKey === "mesa-1")?.id;
    const offlineTable = initialAccounts.find((entry) => entry.clientKey === "mesa-2")?.id;
    assert.ok(tableId && offlineTable);
    const employee = await expect<{ id: string; legacyId: number }>(await request("POST", "/team/employees", { name: "Ana", role: "Mozo", active: true, pay: null, pin: "1937" }), 201);
    const category = await expect<{ id: string }>(await request("POST", "/catalog/categories", { name: "Comidas", position: 0 }), 201);
    const product = await expect<{ id: string }>(await request("POST", "/catalog/products", { name: "Tostado", categoryId: category.id, description: "", image: "", price: 1000, available: true, onlineVisible: true, position: 0 }), 201);
    const ingredient = await expect<{ id: string }>(await request("POST", "/inventory/ingredients", { name: "Jamón", unit: "kg", quantity: 1, minimum: 0.2 }), 201);
    const recipe = await expect<{ id: string; version: number }>(await request("POST", "/inventory/recipes", { name: "Tostado", productId: product.id, ingredients: [{ ingredientId: ingredient.id, quantity: 200, unit: "g" }] }), 201);
    const shift = await expect<{ shiftId: string }>(await request("POST", "/cash/operations", { id: randomUUID(), action: "open", openingAmount: 500 }), 201);
    assert.equal((await request("POST", "/team/employees/verify-code", { employeeId: employee.legacyId, pin: "1937" })).status, 204);
    const account = { id: randomUUID(), tableId, expectedVersion: 0, guests: 2, billRequested: false, discount: 100, operatorId: employee.id, items: [{ id: randomUUID(), productId: product.id, quantity: 2, unitPrice: 1000, unitDiscount: 0, note: "" }], employeePin: "1937" };
    await expect(await request("PUT", "/pos/accounts", account), 201);
    const openAccounts = await expect<Array<{ id: string; operator: { id: string; name: string } | null; items: Array<{ productId: string; quantity: number }> }>>(await request("GET", "/pos/accounts"), 200);
    const openAccount = openAccounts.find((entry) => entry.id === tableId);
    assert.equal(openAccount?.operator?.id, employee.id);
    assert.equal(openAccount?.operator?.name, "Ana");
    assert.equal(openAccount?.items[0]?.productId, product.id);
    assert.equal(openAccount?.items[0]?.quantity, 2);
    const sale = { id: randomUUID(), tableId, expectedVersion: 1, payment: "Efectivo", expectedShiftId: shift.shiftId, operatorId: employee.id, employeePin: "1937" };
    const settled = await expect<{ total: string; replayed: boolean }>(await request("POST", "/pos/settlements", sale), 201);
    assert.equal(settled.total, "1900");
    const storedSale = await withSharedWorkspace(centralDb, actor, workspaceId, ["owner"], (tx) => tx.sharedSale.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id: sale.id } }, select: { tableName: true, operatorName: true, items: true } }));
    assert.equal(storedSale.tableName, "Salón · Mesa 1"); assert.equal(storedSale.operatorName, "Ana");
    assert.deepEqual(storedSale.items, [{ productId: product.id, name: "Tostado", category: "Comidas", quantity: 2, unitPrice: 1000, unitDiscount: 0, note: "" }]);
    await withSharedWorkspace(centralDb, "flow-user-b", "flow-b", ["owner"], (tx) => tx.sharedSale.create({ data: { workspaceId: "flow-b", id: randomUUID(), tableId: randomUUID(), tableName: "Otra cafetería", payloadHash: "z".repeat(64), guests: 8, subtotal: 999999, discount: 0, total: 999999, payment: "Efectivo", items: [] } }));
    const start = new Date(Date.now() - 60_000).toISOString(), end = new Date(Date.now() + 60_000).toISOString();
    const summaryPath = `/pos/sales/summary?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`;
    assert.deepEqual(await expect<{ total: string; count: string; covers: string }>(await request("GET", summaryPath), 200), { total: "1900", count: "1", covers: "2" });
    assert.equal((await request("GET", summaryPath, undefined, "b")).status, 404);
    assert.equal((await request("GET", "/pos/sales/summary?from=2026-01-01&to=2026-01-05")).status, 400);
    const salesPath = `/pos/sales?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`;
    const sales = await expect<{ items: Array<{ id: string; total: string }> }>(await request("GET", salesPath), 200);
    assert.equal(sales.items.find((item) => item.id === sale.id)?.total, "1900");
    assert.equal((await request("GET", salesPath, undefined, "b")).status, 404);
    assert.equal((await request("GET", "/pos/sales?from=invalid&to=invalid")).status, 400);
    const reportPath = `/pos/sales/report?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}&timeZone=America%2FArgentina%2FBuenos_Aires`;
    type Report = { total: string; count: string; covers: string; units: string; daily: Array<{ total: string; count: string }>; products: Array<{ name: string; revenue: string }>; recent: Array<{ id: string }> };
    const report = await expect<Report>(await request("GET", reportPath), 200);
    assert.equal(report.total, "1900"); assert.equal(report.count, "1"); assert.equal(report.covers, "2"); assert.equal(report.units, "2");
    assert.equal(report.daily[0].total, "1900"); assert.equal(report.products[0].name, "Tostado"); assert.equal(Number(report.products[0].revenue), 1900);
    assert.equal(report.recent[0].id, sale.id);
    assert.equal((await request("GET", reportPath, undefined, "b")).status, 404);
    assert.equal((await request("GET", "/pos/sales/report?from=2026-01-01&to=2026-03-01")).status, 400);
    await withSharedWorkspace(centralDb, actor, workspaceId, ["owner"], async (tx) => {
      await tx.$executeRaw`INSERT INTO shared_sales (workspace_id, id, table_id, table_name, payload_hash, guests, subtotal, discount, total, payment, cash_shift_id, operator_id, operator_name, items, created_at)
        SELECT workspace_id, gen_random_uuid(), table_id, table_name, payload_hash, guests, subtotal, discount, total, payment, NULL, operator_id, operator_name, items, created_at FROM shared_sales CROSS JOIN generate_series(1, 5000) WHERE workspace_id = ${workspaceId} AND id = ${sale.id}::uuid`;
    });
    const largeReport = await expect<Report>(await request("GET", reportPath), 200);
    assert.equal(largeReport.count, "5001"); assert.equal(largeReport.total, "9501900"); assert.equal(largeReport.recent.length, 6);
    assert.ok(JSON.stringify(largeReport).length < 10000, "El reporte no debe devolver cada venta al navegador");
    assert.equal((await expect<{ replayed: boolean }>(await request("POST", "/pos/settlements", sale), 200)).replayed, true);
    const cash = await expect<{ expectedAmount: string }>(await request("GET", "/cash/current"), 200); assert.equal(cash.expectedAmount, "2400");
    const ingredients = await expect<Array<{ id: string; quantity: string }>>(await request("GET", "/inventory/ingredients"), 200);
    assert.equal(ingredients.find((entry) => entry.id === ingredient.id)?.quantity, "0.6");
    const accounts = await expect<Array<{ id: string; items: unknown[] }>>(await request("GET", "/pos/accounts"), 200);
    assert.equal(accounts.find((entry) => entry.id === tableId)?.items.length, 0);
    const terminal = { deviceId: randomUUID(), token: "a".repeat(64) };
    await expect(await request("POST", "/offline-terminal", terminal), 200);
    const offline = {
      account: { ...account, id: randomUUID(), tableId: offlineTable, expectedVersion: 0, discount: 0, items: [{ ...account.items[0], id: randomUUID(), quantity: 1 }] },
      settlement: { id: randomUUID(), tableId: offlineTable, expectedVersion: 1, payment: "Efectivo", expectedShiftId: shift.shiftId },
      recipeVersions: [{ productId: product.id, recipeId: recipe.id, version: recipe.version }], occurredAt: new Date().toISOString(), employeePin: "1937",
    };
    const sync = (identity: typeof terminal) => fetch(`${base}/pos/offline-settlements`, { method: "POST", headers: { cookie: "a", origin: "http://localhost:5174", "content-type": "application/json", "x-terminal-id": identity.deviceId, "x-terminal-token": identity.token }, body: JSON.stringify(offline) });
    assert.equal((await sync({ ...terminal, token: "b".repeat(64) })).status, 403);
    const synchronized = await expect<{ total: string; replayed: boolean }>(await sync(terminal), 201);
    assert.equal(synchronized.total, "1000");
    assert.equal((await expect<{ replayed: boolean }>(await sync(terminal), 200)).replayed, true);
    assert.equal((await expect<{ expectedAmount: string }>(await request("GET", "/cash/current"), 200)).expectedAmount, "3400");
    assert.equal((await expect<Array<{ id: string; quantity: string }>>(await request("GET", "/inventory/ingredients"), 200)).find((entry) => entry.id === ingredient.id)?.quantity, "0.4");
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(warnings, [], "Las operaciones del POS no deben compartir consultas simultáneas en una transacción.");
  } finally { process.off("warning", onWarning); await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});
