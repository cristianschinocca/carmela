import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
const browser = await chromium.launch();
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    let registered = null;
    let settings = { name: 'Café', address: '', hours: '', instagram: '', version: 0 };
    await page.route('**/api/workspaces/cafe/settings', r => {
      if (r.request().method() === 'PUT') { const body = r.request().postDataJSON(); if (body.version !== settings.version) return r.fulfill({ status: 409, json: { error: 'Los datos cambiaron en otra terminal. Actualizá antes de guardar.' } }); settings = { ...body, version: body.version + 1 }; }
      return r.fulfill({ json: settings });
    });
    await page.route('**/api/auth/get-session', r => r.fulfill({ json: { user: { id: 'u', name: 'Usuario', email: 'u@test.com', role: 'user' }, session: { id: 's', userId: 'u', expiresAt: '2099-01-01T00:00:00.000Z' } } }));
    await page.route('**/api/workspaces', r => r.fulfill({ json: [{ id: 'cafe', name: 'Café', status: 'active' }] }));
    await page.route('**/api/workspaces/cafe/offline-terminal', r => {
      if (r.request().method() === 'POST') {
        registered = r.request().postDataJSON(); assert.match(registered.token, /^[a-f0-9]{64}$/);
        return r.fulfill({ json: { registered: true, isCurrent: true, registeredAt: '2026-01-01T00:00:00Z' } });
      }
      const headers = r.request().headers();
      const isCurrent = !!registered && headers['x-terminal-id'] === registered.deviceId && headers['x-terminal-token'] === registered.token;
      return r.fulfill({ json: { registered: !!registered, isCurrent, registeredAt: registered ? '2026-01-01T00:00:00Z' : null } });
    });
    await page.goto(process.env.POS_TEST_BASE ?? 'http://127.0.0.1:5174/');
    if (width < 760) await page.getByRole('button', { name: 'Abrir navegación' }).click();
    await page.evaluate(() => { document.body.style.minHeight = '2000px'; });
    await page.locator('.dashboard-frame').evaluate(async el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const beforeLeft = await page.locator('.dashboard-frame').evaluate(el => el.getBoundingClientRect().left);
    await page.locator('.profile-workspace').click();
    await page.getByRole('menuitem', { name: 'Configuración', exact: true }).click();
    await page.getByRole('dialog', { name: 'Configuración' }).waitFor();
    const afterLeft = await page.locator('.dashboard-frame').evaluate(el => el.getBoundingClientRect().left);
    assert.ok(Math.abs(beforeLeft - afterLeft) < 1, `La página se desplazó: ${beforeLeft} → ${afterLeft}`);
    await page.getByLabel('Nombre del local').fill('Café nuevo');
    await page.getByLabel('Dirección').fill('Calle 123');
    await page.getByLabel('Horario de atención').fill('Lunes 8 a 20');
    await page.getByLabel('Instagram').fill('cafe');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await page.getByText('Cambios guardados.').waitFor();
    const section = page.getByRole('region', { name: 'Terminal sin conexión' });
    await section.getByText('Sin PC registrada').waitFor();
    await section.getByRole('button', { name: 'Registrar esta PC' }).click();
    await section.getByText('Esta PC está registrada').waitFor();
    assert.equal(await section.getByText(/cobros sin internet.*todavía no están disponibles/i).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (process.env.TERMINAL_SCREENSHOT && width === 390) await page.getByRole('dialog', { name: 'Configuración' }).screenshot({ path: process.env.TERMINAL_SCREENSHOT });
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog', { name: 'Configuración' }).count(), 0);
    await page.reload();
    if (width < 760) await page.getByRole('button', { name: 'Abrir navegación' }).click();
    await page.locator('.profile-workspace').click();
    await page.getByRole('menuitem', { name: 'Configuración', exact: true }).click();
    await page.getByRole('dialog', { name: 'Configuración' }).waitFor();
    await section.getByText('Esta PC está registrada').waitFor();
    assert.equal(await page.getByLabel('Nombre del local').inputValue(), 'Café nuevo');
    assert.equal(await page.getByLabel('Dirección').inputValue(), 'Calle 123');
    await context.close();
  }
  console.log('Configuración: registro, recarga y responsive OK');
} finally { await browser.close(); }
