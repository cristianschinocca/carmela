import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const tableId = '550e8400-e29b-41d4-a716-446655440000', employeeId = '550e8400-e29b-41d4-a716-446655440001', productId = '550e8400-e29b-41d4-a716-446655440002', lineId = '550e8400-e29b-41d4-a716-446655440003', shiftId = '550e8400-e29b-41d4-a716-446655440005', recipeId = '550e8400-e29b-41d4-a716-446655440006';
  let online = true, attempts = 0, acceptedId = '';
  let account = { id: tableId, clientKey: 'mesa-1', version: 0, guests: 2, discount: 0, billRequested: false, operator: { id: employeeId, legacyId: 1, name: 'Ana', active: true }, items: [{ id: lineId, productId, productLegacyId: 1, quantity: 1, unitPrice: 2000, unitDiscount: 0, note: '' }] };
  await page.route('**/api/auth/get-session', r => r.fulfill({ json: { user: { id: 'u', name: 'Usuario', email: 'u@test.com', role: 'user' }, session: { id: 's', userId: 'u', expiresAt: '2099-01-01T00:00:00.000Z' } } }));
  await page.route('**/api/workspaces', r => online ? r.fulfill({ json: [{ id: 'cafe', name: 'Café', status: 'active' }] }) : r.abort('failed'));
  await page.route('**/api/workspaces/cafe/pos/floor', r => online ? r.fulfill({ json: { version: 1, initialized: true, sectors: [{ id: 'salon', label: 'Salón', description: 'Mesas interiores', limit: 60, columns: 8, start: 1, minHeight: 186 }], tables: [{ id: 'mesa-1', area: 'salon', name: 'Mesa 1', x: 0, y: 0, hasAccount: !!account.items.length }] } }) : r.abort('failed'));
  await page.route('**/api/workspaces/cafe/pos/offline-snapshot', r => r.fulfill({ json: { cash: { id: shiftId, version: 1, expectedAmount: '6800' }, productStock: [{ productId, quantity: 3, enabled: true, version: 0 }], ingredients: [{ id: 'ham', name: 'Jamón', unit: 'kg', quantity: '0.6', version: 0 }], recipes: [{ id: recipeId, productId, version: 0, ingredients: [{ ingredientId: 'ham', quantity: '200', unit: 'g' }] }] } }));
  await page.route('**/api/workspaces/cafe/team/attendance/status', r => r.fulfill({ json: [{ id: employeeId, legacyId: 1, name: 'Ana', role: 'Mozo' }] }));
  await page.route('**/api/workspaces/cafe/team/employees/verify-code', r => r.fulfill({ status: 204 }));
  await page.route('**/api/workspaces/cafe/catalog/products**', r => r.fulfill({ json: { items: [{ id: productId, name: 'Café', legacyId: 1, available: true, price: 2000 }], nextOffset: null } }));
  await page.route('**/api/workspaces/cafe/pos/accounts', r => r.fulfill({ json: [account] }));
  await page.route('**/api/workspaces/cafe/pos/offline-settlements', r => {
    const body = r.request().postDataJSON(); assert.equal(body.employeePin, '1937'); assert.equal(body.settlement.expectedShiftId, shiftId); assert.equal(body.recipeVersions[0].recipeId, recipeId);
    attempts++;
    if (attempts === 1) { acceptedId = body.settlement.id; account = { ...account, version: 2, guests: 0, operator: null, items: [] }; return r.abort('failed'); }
    if (attempts === 2) { assert.equal(body.settlement.id, acceptedId); return r.fulfill({ json: { saleId: acceptedId, total: '2000', replayed: true } }); }
    throw new Error('Se envió el cobro más veces de lo esperado.');
  });
  await page.goto(process.env.TEST_BASE_URL ?? 'http://127.0.0.1:5174/');
  await page.getByRole('button', { name: 'Punto de venta', exact: true }).click();
  await page.getByRole('button', { name: 'Abrir Mesa 1, ocupada' }).waitFor();
  online = false;
  await context.setOffline(true);
  await page.getByText(/Sin conexión\. Los cambios/).waitFor();
  await page.getByRole('button', { name: 'Abrir Mesa 1, ocupada' }).click();
  const dialog = page.getByRole('dialog', { name: 'Salón · Mesa 1' });
  const pinDialog = page.getByRole('dialog', { name: 'Código de Ana' });
  await pinDialog.getByLabel('Código de Ana').fill('1937');
  await pinDialog.getByRole('button', { name: 'Continuar sin conexión' }).click();
  await dialog.getByRole('button', { name: /Cobrar y cerrar/ }).click();
  await dialog.getByRole('button', { name: /Confirmar cobro/ }).click();
  await page.getByRole('button', { name: 'Abrir Mesa 1, libre' }).waitFor();
  const saved = await page.evaluate(async () => { const { posSnapshot } = await import('/src/pos/offline/snapshot.ts'); const { saleJournal } = await import('/src/pos/offline/saleJournal.ts'); return { snapshot: await posSnapshot.load('u', 'cafe'), sales: await saleJournal.list('u', 'cafe') }; });
  assert.equal(saved.snapshot.inventory.cash.expectedAmount, '8800');
  assert.equal(saved.snapshot.inventory.productStock[0].quantity, 2);
  assert.equal(saved.snapshot.inventory.ingredients[0].quantity, '0.4');
  assert.equal(saved.sales.length, 1);
  const minimized = await page.evaluate(async (snapshot) => {
    const { posSnapshot } = await import('/src/pos/offline/snapshot.ts');
    const copy = structuredClone(snapshot);
    copy.unexpectedSecret = 'secret';
    copy.employees[0].pin = '1937';
    copy.accounts[0].operator = { id: 'employee', legacyId: 1, name: 'Ana', active: true, pin: '1937' };
    copy.accounts[0].items = [{ id: 'line', productId: 'product', productLegacyId: 1, quantity: 1, unitPrice: 1, unitDiscount: 0, note: '', employeePin: '1937' }];
    await posSnapshot.save('privacy-user', 'privacy-workspace', copy);
    return posSnapshot.load('privacy-user', 'privacy-workspace');
  }, saved.snapshot);
  assert.equal('unexpectedSecret' in minimized, false);
  assert.equal('pin' in minimized.employees[0], false);
  assert.equal('pin' in minimized.accounts[0].operator, false);
  assert.equal('employeePin' in minimized.accounts[0].items[0], false);
  assert.equal(JSON.stringify(saved.sales).includes('1937'), false);
  const shared = await page.evaluate(async ({ inventory, sale }) => {
    const { projectSale } = await import('/src/pos/offline/saleJournal.ts');
    const second = '550e8400-e29b-41d4-a716-446655440007';
    inventory.recipes.push({ id: '550e8400-e29b-41d4-a716-446655440008', productId: second, version: 0, ingredients: [{ ingredientId: 'ham', quantity: '300', unit: 'g' }] });
    sale.account.items.push({ ...sale.account.items[0], productId: second });
    try { projectSale(inventory, sale.account, 'Efectivo'); return ''; } catch (error) { return error.message; }
  }, { inventory: saved.snapshot.inventory, sale: saved.sales[0] });
  assert.match(shared, /Stock insuficiente: Jamón/);
  online = true; await context.setOffline(false); await page.reload();
  await page.getByRole('button', { name: 'Punto de venta', exact: true }).click();
  await page.getByRole('heading', { name: 'Sincronizar cobros pendientes' }).waitFor();
  await page.getByLabel('Código de Ana').fill('1937');
  await page.getByRole('button', { name: 'Sincronizar cobro' }).click();
  await page.getByRole('alert').getByText(/permanece guardado/).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Punto de venta', exact: true }).click();
  await page.getByLabel('Código de Ana').fill('1937');
  await page.getByRole('button', { name: 'Sincronizar cobro' }).click();
  await page.getByText('Los cobros pendientes se sincronizaron.').waitFor();
  assert.equal(attempts, 2);
  const race = await page.evaluate(async ({ snapshot, template }) => {
    const { posSnapshot } = await import('/src/pos/offline/snapshot.ts');
    const { saleJournal } = await import('/src/pos/offline/saleJournal.ts');
    const scope = { userId: 'race', workspace: 'race-cafe', tableId: template.account.tableId };
    await posSnapshot.save(scope.userId, scope.workspace, snapshot);
    const account = { ...template.account, id: crypto.randomUUID(), expectedVersion: 2 };
    const results = await Promise.allSettled([saleJournal.queue(scope, 'Mesa 1', account, 'Efectivo', null), saleJournal.queue(scope, 'Mesa 1', { ...account, id: crypto.randomUUID() }, 'Efectivo', null)]);
    let overwriteBlocked = false;
    try { await posSnapshot.save(scope.userId, scope.workspace, snapshot); } catch { overwriteBlocked = true; }
    const pending = await saleJournal.list(scope.userId, scope.workspace);
    await saleJournal.updateRecipes(pending[0], pending[0].recipeVersions);
    let staleBlocked = false, offlineBlocked = false;
    try { await saleJournal.updateRecipes(pending[0], pending[0].recipeVersions); } catch { staleBlocked = true; }
    try { await saleJournal.queue(scope, 'Mesa 1', { ...account, id: crypto.randomUUID(), expectedVersion: 4 }, 'Efectivo', null); } catch { offlineBlocked = true; }
    return { accepted: results.filter((result) => result.status === 'fulfilled').length, pending: pending.length, overwriteBlocked, staleBlocked, offlineBlocked };
  }, { snapshot: saved.snapshot, template: saved.sales[0] });
  assert.deepEqual(race, { accepted: 1, pending: 1, overwriteBlocked: true, staleBlocked: true, offlineBlocked: true });
  await context.close();
  console.log('Cobro offline: persistencia, stock, caja y reintento idempotente OK');
} finally { await browser.close(); }
