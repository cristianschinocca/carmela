import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import express from "express";
process.env.CONTROL_DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
const { parseSupplier, parseSupplierIds } = await import("./suppliers.js");
const { centralDb } = await import("@mistro/db/central");
const { withSharedWorkspace } = await import("../db/sharedWorkspace.js");
const { createSharedInventoryRoutes } = await import("./sharedRoutes.js");
const input = { name: "Proveedor", contact: "Ana", phone: "1123456789", email: "ana@example.com", notes: "Entrega semanal" };
test("valida proveedor y asociaciones antes de escribir", () => {
  assert.equal(parseSupplier(null), null);
  assert.equal(parseSupplier({ ...input, name: " " }), null);
  assert.equal(parseSupplier({ ...input, notes: "a".repeat(161) }), null);
  assert.equal(parseSupplier({ ...input, email: "invalido" }), null);
  assert.equal(parseSupplier({ ...input, name: "a\u0000b" }), null);
  assert.equal(parseSupplierIds(["otro-tenant"]), null);
  const id = randomUUID(); assert.equal(parseSupplierIds([id, id]), null);
  assert.deepEqual(parseSupplierIds([]), []);
  assert.deepEqual(parseSupplier(input), input);
});
test("proveedores reales: permisos, RLS, versiones y relaciones por cafetería", { skip: process.env.SHARED_SUPPLIER_TEST !== "1" }, async () => {
  const a = `suppliers-a-${randomUUID()}`, b = `suppliers-b-${randomUUID()}`, owner = randomUUID(), staff = randomUUID();
  const supplier = randomUUID(), foreign = randomUUID();
  const app = express(); app.use(express.json());
  app.use('/:workspaceId/inventory', createSharedInventoryRoutes({ getSession: async cookie => cookie === 'owner' ? { user: { id: owner } } : cookie === 'staff' ? { user: { id: staff } } : null, allowedOrigin: origin => origin === 'http://test.local' }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('Sin puerto');
  const send = (workspace: string, path: string, method = 'GET', body?: unknown, cookie = 'owner', origin = 'http://test.local') => fetch(`http://127.0.0.1:${address.port}/${workspace}/inventory${path}`, { method, headers: { cookie, origin, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    await centralDb.user.createMany({ data: [{ id: owner, name: 'Test A', email: `${owner}@test.local`, emailVerified: false }, { id: staff, name: 'Test B', email: `${staff}@test.local`, emailVerified: false }] });
    await centralDb.workspace.create({ data: { id: a, name: 'Test A', databaseKey: `test_${a.replaceAll("-", "")}`, storageMode: 'shared', memberships: { create: [{ userId: owner, role: 'owner' }, { userId: staff, role: 'staff' }] } } });
    await centralDb.workspace.create({ data: { id: b, name: 'Test B', databaseKey: `test_${b.replaceAll("-", "")}`, storageMode: 'shared', memberships: { create: { userId: staff, role: 'owner' } } } });
    for (const [user, workspace] of [[owner, a], [staff, b]]) await withSharedWorkspace(centralDb, user, workspace, ['owner'], tx => tx.sharedInventoryImport.create({ data: { workspaceId: workspace, sourceHash: 't'.repeat(64) } }));
    assert.equal((await send(a, '/suppliers', 'GET', undefined, '')).status, 401);
    assert.equal((await send(b, '/suppliers')).status, 404);
    assert.equal((await send(a, '/suppliers', 'POST', { ...input, id: supplier }, 'staff')).status, 404);
    assert.equal((await send(a, '/suppliers', 'POST', { ...input, id: supplier }, 'owner', 'http://evil.local')).status, 403);
    assert.equal((await send(a, '/suppliers', 'POST', { ...input, id: supplier })).status, 201);
    assert.equal((await send(b, '/suppliers', 'POST', { ...input, id: foreign }, 'staff')).status, 201);
    assert.equal((await send(a, `/suppliers/${foreign}`, 'PUT', { ...input, version: 0 })).status, 409);
    const updates = await Promise.all([1, 2].map(n => send(a, `/suppliers/${supplier}`, 'PUT', { ...input, notes: `Cambio ${n}`, version: 0 })));
    assert.deepEqual(updates.map(result => result.status).sort(), [204, 409]);
    assert.equal((await withSharedWorkspace(centralDb, owner, a, ['owner'], tx => tx.sharedSupplier.findMany({ where: { workspaceId: b } }))).length, 0);
    const created = await send(a, '/ingredients', 'POST', { name: 'Harina', quantity: 1, minimum: 0, unit: 'kg', supplierIds: [supplier] });
    assert.equal(created.status, 201); const ingredient = await created.json() as { id: string };
    assert.equal((await send(a, '/ingredients', 'POST', { name: 'No debe guardarse', quantity: 1, minimum: 0, unit: 'kg', supplierIds: [foreign] })).status, 409);
    const ingredients = await (await send(a, '/ingredients')).json() as Array<{ id: string; supplierIds: string[] }>;
    assert.equal(ingredients.length, 1); assert.deepEqual(ingredients[0].supplierIds, [supplier]);
    assert.equal((await send(a, `/suppliers/${supplier}`, 'DELETE', { version: 1 })).status, 409);
    assert.equal((await send(a, `/ingredients/${ingredient.id}`, 'PUT', { name: 'Harina', quantity: 1, minimum: 0, unit: 'kg', version: 0, supplierIds: [] })).status, 204);
    assert.equal((await send(a, `/suppliers/${supplier}`, 'DELETE', { version: 1 })).status, 204);
    assert.equal((await send(b, '/suppliers', 'GET', undefined, 'staff')).status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    for (const [user, workspace] of [[owner, a], [staff, b]]) {
      const exists = await centralDb.workspace.findUnique({ where: { id: workspace } });
      if (!exists) continue;
      await withSharedWorkspace(centralDb, user, workspace, ['owner'], async tx => { await tx.sharedIngredientSupplier.deleteMany({ where: { workspaceId: workspace } }); await tx.sharedSupplier.deleteMany({ where: { workspaceId: workspace } }); await tx.sharedInventoryIngredient.deleteMany({ where: { workspaceId: workspace } }); await tx.sharedInventoryImport.deleteMany({ where: { workspaceId: workspace } }); });
      await centralDb.workspaceMembership.deleteMany({ where: { workspaceId: workspace } }); await centralDb.workspace.delete({ where: { id: workspace } });
    }
    await centralDb.user.deleteMany({ where: { id: { in: [owner, staff] } } });
    await centralDb.$disconnect();
  }
});
