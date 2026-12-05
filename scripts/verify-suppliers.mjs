import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const user = { id: 'supplier-user', name: 'Usuario', email: 'supplier@test.local', role: 'user' };
  let signedIn = false, suppliers = [], writes = 0;
  await page.route('**/api/auth/get-session', r => r.fulfill({ json: signedIn ? { user, session: { id: 's', userId: user.id, expiresAt: '2099-01-01T00:00:00Z' } } : null }));
  await page.route('**/api/auth/sign-in/email', r => { signedIn = true; return r.fulfill({ json: { user, token: 'test' } }); });
  await page.route('**/api/workspaces', r => r.fulfill({ json: [{ id: 'supplier-cafe', name: 'Café', status: 'active', storageMode: 'shared' }] }));
  for (const path of ['inventory/ingredients', 'inventory/recipes', 'catalog/categories']) await page.route(`**/${path}`, r => r.fulfill({ json: [] }));
  for (const path of ['inventory/products', 'catalog/products']) await page.route(`**/${path}?**`, r => r.fulfill({ json: { items: [], nextOffset: null } }));
  await page.route('**/inventory/suppliers', async r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: suppliers });
    assert.ok(r.request().url().includes('/workspaces/supplier-cafe/'));
    const input = r.request().postDataJSON(); writes++;
    suppliers.push({ ...input, version: 0 }); return r.fulfill({ status: 201, json: suppliers[0] });
  });
  await page.route('**/inventory/suppliers/*', async r => {
    const input = r.request().postDataJSON(); assert.equal(input.version, suppliers[0].version); writes++;
    suppliers = r.request().method() === 'DELETE' ? [] : [{ ...input, version: input.version + 1 }];
    return r.fulfill({ status: 204 });
  });
  await page.goto(process.env.POS_TEST_BASE ?? 'http://127.0.0.1:5187');
  await page.getByLabel('Correo electrónico').fill(user.email); await page.getByLabel('Contraseña', { exact: true }).fill('test-password-1234');
  await page.getByRole('button', { name: 'Ingresar al panel' }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByRole('button', { name: 'Proveedores', exact: true }).click();
  await page.getByRole('button', { name: 'Nuevo proveedor', exact: true }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Distribuidora real');
  await page.getByRole('button', { name: 'Guardar proveedor', exact: true }).click();
  await page.getByText('Distribuidora real', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Editar Distribuidora real', exact: true }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Distribuidora actualizada');
  await page.getByRole('button', { name: 'Guardar proveedor', exact: true }).click();
  await page.getByText('Distribuidora actualizada', { exact: true }).waitFor();
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar Distribuidora actualizada', exact: true }).click();
  await page.getByText('Todavía no agregaste proveedores.', { exact: true }).waitFor();
  assert.equal(writes, 3);
  console.log('Proveedores: alta, edición versionada y eliminación desde la interfaz OK');
} finally { await browser.close(); }
