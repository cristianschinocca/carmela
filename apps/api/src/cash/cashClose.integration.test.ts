import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import express from 'express';
process.env.CONTROL_DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test';
const { centralDb } = await import('@mistro/db/central');
const { withSharedWorkspace } = await import('../db/sharedWorkspace.js');
const { createSharedCashRoutes } = await import('./sharedRoutes.js');
const { parseCashOperation } = await import('./service.js');
const baseClose = () => ({ id: randomUUID(), action: 'close', shiftId: randomUUID(), expectedVersion: 0, countedAmount: 2000, differenceReason: '' });
test('el desglose de billetes coincide con el total y rechaza valores inválidos', () => {
  assert.ok(parseCashOperation({ ...baseClose(), denominations: { 1000: 2 } }));
  for (const denominations of [{ 500: 4 }, { 1000: -2 }, { 1000: 2.5 }, { 1000: '2' }, { 1000: 1 }, [], null]) assert.equal(parseCashOperation({ ...baseClose(), denominations }), null);
});
test('cierre real: permisos, diferencia, versiones, reintento y auditoría', { skip: process.env.SHARED_CASH_CLOSE_TEST !== '1' }, async () => {
  const a = `cashclose-${randomUUID()}`, b = `cashclose-${randomUUID()}`, owner = randomUUID(), staff = randomUUID();
  const scope = <T,>(workspace: string, work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, workspace === a ? owner : staff, workspace, ['owner'], work);
  const app = express(); app.use(express.json());
  app.use('/:workspaceId/cash', createSharedCashRoutes({ getSession: async cookie => cookie === 'owner' ? { user: { id: owner } } : cookie === 'staff' ? { user: { id: staff } } : null, allowedOrigin: origin => origin === 'http://test.local' }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('Sin puerto');
  const send = (workspace: string, body: unknown, cookie = 'owner', origin = 'http://test.local') => fetch(`http://127.0.0.1:${address.port}/${workspace}/cash/operations`, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    await centralDb.user.createMany({ data: [owner, staff].map(id => ({ id, name: 'Test', email: `${id}@test.local`, emailVerified: false })) });
    for (const [workspace, user] of [[a, owner], [b, staff]]) {
      await centralDb.workspace.create({ data: { id: workspace, name: 'Test cierre', databaseKey: workspace.replaceAll('-', '_'), storageMode: 'shared', memberships: { create: { userId: user, role: 'owner' } } } });
      await scope(workspace, tx => tx.sharedOperationsImport.create({ data: { workspaceId: workspace, sourceHash: 't'.repeat(64) } }));
    }
    await centralDb.workspaceMembership.create({ data: { userId: staff, workspaceId: a, role: 'staff' } });
    const open = { id: randomUUID(), action: 'open', openingAmount: 5000 };
    assert.equal((await send(a, open)).status, 201);
    const record = { id: randomUUID(), action: 'record', shiftId: open.id, expectedVersion: 0, movementId: randomUUID(), movement: { kind: 'gasto', direction: 'out', amount: 1000, payment: 'Efectivo', concept: 'Compra', party: '', receipt: '' } };
    assert.equal((await send(a, record)).status, 201);
    const close = { ...baseClose(), shiftId: open.id, countedAmount: 3900, denominations: { 1000: 3, 100: 9 } };
    assert.equal((await send(a, close, '')).status, 401);
    assert.equal((await send(b, close)).status, 404);
    assert.equal((await send(a, close, 'staff')).status, 404);
    assert.equal((await send(a, close, 'owner', 'http://evil.local')).status, 403);
    assert.equal((await send(a, close)).status, 409);
    close.expectedVersion = 1;
    assert.equal((await send(a, close)).status, 409, 'La diferencia requiere motivo.');
    assert.equal((await send(a, { ...close, countedAmount: 4000 })).status, 400, 'No se puede falsificar el total del conteo.');
    close.differenceReason = 'Faltante revisado';
    const result = await Promise.all([send(a, close), send(a, close)]);
    assert.deepEqual(result.map(response => response.status).sort(), [200, 201]);
    const saved = await scope(a, tx => tx.sharedCashShift.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId: a, id: open.id } } }));
    assert.ok(saved.closedAt); assert.equal(saved.expectedAmount, 4000n); assert.equal(saved.countedAmount, 3900n); assert.equal(saved.differenceReason, close.differenceReason);
    const operations = await scope(a, tx => tx.sharedCashOperation.findMany({ where: { workspaceId: a, id: close.id } }));
    assert.equal(operations.length, 1); assert.deepEqual((operations[0].payload as { denominations: unknown }).denominations, close.denominations);
    assert.equal((await send(a, { ...close, denominations: { 100: 39 } })).status, 409, 'El mismo identificador no admite otro desglose.');
    assert.equal(await scope(b, tx => tx.sharedCashShift.count({ where: { workspaceId: b } })), 0);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    for (const workspace of [a, b]) if (await centralDb.workspace.findUnique({ where: { id: workspace } })) {
      await scope(workspace, async tx => { await tx.sharedCashOperation.deleteMany({ where: { workspaceId: workspace } }); await tx.sharedCashMovement.deleteMany({ where: { workspaceId: workspace } }); await tx.sharedCashShift.deleteMany({ where: { workspaceId: workspace } }); await tx.sharedOperationsImport.deleteMany({ where: { workspaceId: workspace } }); });
      await centralDb.workspaceMembership.deleteMany({ where: { workspaceId: workspace } }); await centralDb.workspace.delete({ where: { id: workspace } });
    }
    await centralDb.user.deleteMany({ where: { id: { in: [owner, staff] } } }); await centralDb.$disconnect();
  }
});
