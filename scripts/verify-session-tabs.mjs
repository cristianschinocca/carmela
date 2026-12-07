import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  const tableId = '550e8400-e29b-41d4-a716-446655440000';
  const employeeId = '550e8400-e29b-41d4-a716-446655440001';
  const productId = '550e8400-e29b-41d4-a716-446655440002';
  const lineId = '550e8400-e29b-41d4-a716-446655440003';
  const user = { id: 'u', name: 'Usuario', email: 'u@test.com', role: 'user' };
  await context.route('**/api/auth/get-session', r => r.fulfill({ json: { user, session: { id: 's', userId: 'u', expiresAt: '2099-01-01T00:00:00.000Z' } } }));
  await context.route('**/api/auth/sign-out', r => r.fulfill({ json: { success: true } }));
  await context.route('**/api/workspaces', r => r.fulfill({ json: [{ id: 'cafe', name: 'Café', status: 'active' }] }));
  await context.route('**/api/workspaces/cafe/pos/floor', r => r.fulfill({ json: { version: 1, initialized: true, sectors: [{ id: 'salon', label: 'Salón', description: '', limit: 60, columns: 8, start: 1, minHeight: 186 }], tables: [{ id: 'mesa-1', area: 'salon', name: 'Mesa 1', x: 0, y: 0, hasAccount: true }] } }));
  await context.route('**/api/workspaces/cafe/pos/offline-snapshot', r => r.fulfill({ json: { cash: null, productStock: [], ingredients: [], recipes: [] } }));
  await context.route('**/api/workspaces/cafe/team/attendance/status', r => r.fulfill({ json: [{ id: employeeId, legacyId: 1, name: 'Ana', role: 'Mozo' }] }));
  await context.route('**/api/workspaces/cafe/team/employees/verify-code', r => r.fulfill({ status: 204 }));
  await context.route('**/api/workspaces/cafe/catalog/products**', r => r.fulfill({ json: { items: [{ id: productId, name: 'Café', legacyId: 1, available: true, price: 2000 }], nextOffset: null } }));
  await context.route('**/api/workspaces/cafe/catalog/categories', r => r.fulfill({ json: [] }));
  await context.route('**/api/workspaces/cafe/pos/accounts', r => r.fulfill({ json: [{ id: tableId, clientKey: 'mesa-1', version: 0, guests: 2, discount: 0, billRequested: false, operator: { id: employeeId, legacyId: 1, name: 'Ana', active: true }, items: [{ id: lineId, productId, productLegacyId: 1, quantity: 1, unitPrice: 2000, unitDiscount: 0, note: '' }] }] }));
  const first = await context.newPage(), second = await context.newPage();
  first.setDefaultTimeout(8000); second.setDefaultTimeout(8000);
  const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:5174/';
  await first.goto(base); await second.goto(base);
  await first.getByRole('button', { name: 'Punto de venta', exact: true }).click();
  await first.getByRole('button', { name: 'Abrir Mesa 1, ocupada' }).click();
  const pin = first.getByRole('dialog', { name: 'Código de Ana' });
  await pin.getByLabel('Código de Ana').fill('1937');
  await pin.getByRole('button', { name: 'Verificar y entrar' }).click();
  await first.getByRole('button', { name: 'Sumar una unidad de Café' }).click();
  const competingDraft = await first.evaluate(async ({ tableId, employeeId }) => {
    const { accountDraft } = await import('/src/pos/offline/accountDraft.ts');
    return accountDraft.save({ userId: 'u', workspace: 'cafe', tableId }, { id: crypto.randomUUID(), tableId, expectedVersion: 0, guests: 2, discount: 0, billRequested: false, operatorId: employeeId, items: [] }, null);
  }, { tableId, employeeId });
  await second.getByRole('button', { name: /Usuario/ }).first().click();
  await second.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  const blocked = first.getByRole('dialog', { name: 'La sesión cambió en otra pestaña' });
  await blocked.getByText(/No se pudieron conservar/).waitFor();
  await first.evaluate(async ({ tableId, competingDraft }) => {
    const { accountDraft } = await import('/src/pos/offline/accountDraft.ts');
    await accountDraft.remove({ userId: 'u', workspace: 'cafe', tableId }, competingDraft);
  }, { tableId, competingDraft });
  await blocked.getByRole('button', { name: 'Reintentar' }).click();
  await first.getByRole('heading', { name: 'Iniciá sesión' }).waitFor();
  const draft = await first.evaluate(async tableId => {
    const { accountDraft } = await import('/src/pos/offline/accountDraft.ts');
    return accountDraft.read({ userId: 'u', workspace: 'cafe', tableId });
  }, tableId);
  assert.equal(JSON.parse(draft).items[0].quantity, 2);
  assert.equal(draft.includes('1937'), false);
  assert.equal(await first.evaluate(async tableId => {
    const { accountDraft } = await import('/src/pos/offline/accountDraft.ts');
    return accountDraft.read({ userId: 'otro', workspace: 'cafe', tableId });
  }, tableId), null);
  console.log('Sesión entre pestañas: cierre y conservación aislada del borrador OK');
  await context.close();
} finally { await browser.close(); }
