import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const user = { id: 'cash-count-user', name: 'Usuario', email: 'cash@test.local', role: 'user' };
  let signedIn = false, shift = { id: '550e8400-e29b-41d4-a716-446655440000', version: 2, openingAmount: '1000', expectedAmount: '1000', cashSales: '0', movements: [] };
  let closeOperation, closeRequests = 0;
  await page.route('**/api/auth/get-session', r => r.fulfill({ json: signedIn ? { user, session: { id: 's', userId: user.id, expiresAt: '2099-01-01T00:00:00Z' } } : null }));
  await page.route('**/api/auth/sign-in/email', r => { signedIn = true; return r.fulfill({ json: { user, token: 'test' } }); });
  await page.route('**/api/workspaces', r => r.fulfill({ json: [{ id: 'cash-cafe', name: 'Café', status: 'active', storageMode: 'shared' }] }));
  await page.route('**/cash/current', r => r.fulfill({ json: shift }));
  await page.route('**/team/employees', r => r.fulfill({ json: [] }));
  await page.route('**/cash/operations', async r => {
    const input = r.request().postDataJSON(); closeRequests++;
    assert.equal(input.action, 'close'); assert.equal(input.countedAmount, 900); assert.equal(input.expectedVersion, 2); assert.equal(input.denominations['100'], 9); assert.equal(input.differenceReason, 'Faltante revisado');
    if (!closeOperation) { closeOperation = input; shift = null; return r.abort('failed'); }
    assert.deepEqual(input, closeOperation, 'El reintento usa exactamente la operación confirmada.');
    return r.fulfill({ json: { shiftId: input.shiftId, version: 3, replayed: true } });
  });
  await page.goto(process.env.POS_TEST_BASE ?? 'http://127.0.0.1:5187');
  await page.getByLabel('Correo electrónico').fill(user.email); await page.getByLabel('Contraseña', { exact: true }).fill('test-password-1234');
  await page.getByRole('button', { name: 'Ingresar al panel' }).click();
  await page.getByRole('button', { name: 'Abrir arqueo', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Arqueo de caja', exact: true });
  const first = dialog.getByLabel('Cantidad de billetes de 10 pesos', { exact: true });
  await first.fill('0'); await first.press('Enter');
  assert.equal(await page.locator(':focus').getAttribute('aria-label'), 'Cantidad de billetes de 20 pesos');
  await dialog.getByLabel('Cantidad de billetes de 100 pesos', { exact: true }).fill('9');
  await dialog.getByRole('button', { name: 'Revisar cierre', exact: true }).click();
  assert.equal(closeRequests, 0, 'Revisar no envía el cierre.');
  assert.equal(await dialog.getByRole('button', { name: 'Confirmar cierre', exact: true }).isDisabled(), true);
  await dialog.getByLabel('Motivo de la diferencia', { exact: true }).fill('Faltante revisado');
  await dialog.getByLabel('Confirmo que revisé la diferencia.', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Confirmar cierre', exact: true }).click();
  await dialog.getByText('Hay una operación pendiente de confirmar.', { exact: false }).waitFor();
  assert.equal(closeRequests, 1);
  const key = 'mistro.cash.pending.cash-count-user.cash-cafe';
  assert.ok(await page.evaluate(key => localStorage.getItem(key), key));
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('mistro-pos-journal'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise((resolve, reject) => { const tx = db.transaction('snapshots', 'readwrite'); const store = tx.objectStore('snapshots');
      store.put({ inventory: { cash: { id: '550e8400-e29b-41d4-a716-446655440000' } } }, JSON.stringify(['cash-count-user', 'cash-cafe']));
      store.put({ inventory: { cash: { id: '550e8400-e29b-41d4-a716-446655440000' } } }, JSON.stringify(['other-user', 'other-cafe']));
      tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); }); db.close();
  });
  await page.reload();
  await page.getByRole('button', { name: 'Abrir arqueo', exact: true }).click();
  await page.getByRole('dialog', { name: 'Arqueo de caja', exact: true }).getByRole('button', { name: 'Reintentar', exact: true }).click();
  await page.getByText('Caja cerrada correctamente.', { exact: true }).waitFor();
  assert.equal(closeRequests, 2); assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
  const snapshots = await page.evaluate(async () => {
    const db = await new Promise(resolve => { const request = indexedDB.open('mistro-pos-journal'); request.onsuccess = () => resolve(request.result); });
    const values = await new Promise(resolve => { const tx = db.transaction('snapshots', 'readonly'); const request = tx.objectStore('snapshots').getAll(); tx.oncomplete = () => resolve(request.result); }); db.close(); return values;
  });
  assert.equal(snapshots.filter(value => value.inventory.cash === null).length, 1, 'Solo se invalida la caja de la cafetería cerrada.');
  console.log('Arqueo: teclado, doble confirmación, diferencia, recarga, reintento idempotente y copia offline OK');
} finally { await browser.close(); }
