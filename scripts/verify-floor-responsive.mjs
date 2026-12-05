import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: Number(process.env.FLOOR_TEST_WIDTH || 1500), height: 900 }, serviceWorkers: process.env.FLOOR_PWA ? 'allow' : 'block' });
  const page = await context.newPage();
  const sectors = [
    { id: 'salon', label: 'Salón', description: '', limit: 60, columns: 9, start: 1, minHeight: 186, autoFit: false, layout: { x: 0, y: 0, width: .77, height: 428 } },
    { id: 'counter', label: 'Mostrador', description: '', limit: 50, columns: 3, start: 10, minHeight: 186, autoFit: false, layout: { x: .7798870056497175, y: 0, width: .22011299435028253, height: 846 } },
    { id: 'patio', label: 'Patio', description: '', limit: 60, columns: 9, start: 1, minHeight: 186, autoFit: false, layout: { x: 0, y: 442, width: .77, height: 402 } },
  ];
  if (process.env.FLOOR_AUTO_FIT) sectors.forEach(sector => { sector.autoFit = true; });
  if (process.env.FLOOR_OVERSIZED) { sectors[0].layout.height = 3000; sectors[2].layout.y = 3014; }
  const tables = ['salon', 'patio'].flatMap(area => Array.from({ length: area === 'patio' && process.env.FLOOR_EMPTY_PATIO ? 0 : 60 }, (_, i) => ({ id: `${area}-${i+1}`, area, name: `Mesa ${i+1}`, x: 0, y: 0, slot: i, hasAccount: false })));
  const accounts = tables.map((table, i) => ({ id: `550e8400-e29b-41d4-a716-${String(i+1).padStart(12,'0')}`, clientKey: table.id, version: 0, guests: 0, discount: 0, billRequested: false, operator: null, items: [] }));
  let floor = { initialized: true, version: 1, sectors, tables }, saves = 0, loads = 0;
  await page.route('**/api/auth/get-session', r => r.fulfill({ json: { user: { id: 'u', name: 'Usuario', email: 'u@test.com', role: 'user' }, session: { id: 's', userId: 'u', expiresAt: '2099-01-01T00:00:00.000Z' } } }));
  await page.route('**/api/workspaces', r => r.fulfill({ json: [{ id: 'cafe', name: 'Café', status: 'active', storageMode: 'shared' }] }));
  await page.route('**/api/workspaces/cafe/pos/floor', r => { if (r.request().method() === 'GET') { loads++; return r.fulfill({json:floor}); } saves++; const body = r.request().postDataJSON(); floor = { initialized:true, version:floor.version+1, sectors:body.sectors, tables:body.tables.map(t=>({...t,hasAccount:false})) }; return r.fulfill({json:{version:floor.version,replayed:false}}); });
  await page.route('**/api/workspaces/cafe/pos/accounts', r => r.fulfill({json:accounts}));
  await page.route('**/api/workspaces/cafe/team/attendance/status', r => r.fulfill({json:[]}));
  await page.route('**/api/workspaces/cafe/catalog/products**', r => r.fulfill({json:{items:[],nextOffset:null}}));
  await page.route('**/api/workspaces/cafe/pos/offline-snapshot', r => r.fulfill({json:{cash:null,productStock:[],ingredients:[],recipes:[]}}));
  await page.goto('http://127.0.0.1:5187/');
  if (process.env.FLOOR_PWA) { await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); }
  await page.getByRole('button',{name:'Punto de venta',exact:true}).click();
  await page.getByRole('button',{name:'Abrir Mesa 1, libre'}).first().waitFor();
  const sector = page.locator('[data-sector-id="salon"]');
  await page.waitForTimeout(400);
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Editar plano',exact:true}).click();
  const table = sector.getByRole('button',{name:'Mover Mesa 52, libre'});
  await table.focus();
  await page.keyboard.press('ArrowDown');
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Terminar edición'}).click();
  await page.waitForFunction(() => !document.querySelector('.floor-board.editing'));
  assert.equal(saves, 1);
  const columns = floor.sectors.find(s => s.id === 'salon').tableGridColumns;
  assert.ok(columns > 1, 'debe guardar la cantidad de columnas');
  const before = await sector.getByRole('button',{name:'Abrir Mesa 52, libre'}).evaluate(e => ({column:e.style.gridColumn,row:e.style.gridRow}));
  await page.reload();
  await page.getByRole('button',{name:'Punto de venta',exact:true}).click();
  const reloaded = sector.getByRole('button',{name:'Abrir Mesa 52, libre'});
  await reloaded.waitFor();
  await page.waitForTimeout(400);
  assert.deepEqual(await reloaded.evaluate(e => ({column:e.style.gridColumn,row:e.style.gridRow})), before, 'la posición cambió al recargar');
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Editar plano',exact:true}).click();
  const handle = page.getByRole('button',{name:'Cambiar tamaño de Salón',exact:true});
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 90, box.y + box.height / 2, {steps: 8});
  await page.mouse.up();
  await page.waitForTimeout(300);
  const editingTable = sector.getByRole('button',{name:'Mover Mesa 52, libre'});
  assert.deepEqual(await editingTable.evaluate(e => ({column:e.style.gridColumn,row:e.style.gridRow})), before, 'redimensionar cambió la posición de las mesas');
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Terminar edición'}).click();
  await page.waitForFunction(() => !document.querySelector('.floor-board.editing'));
  assert.equal(floor.sectors.find(s => s.id === 'salon').tableGridColumns, columns);
  await page.reload();
  await page.getByRole('button',{name:'Punto de venta',exact:true}).click();
  await reloaded.waitFor();
  assert.deepEqual(await reloaded.evaluate(e => ({column:e.style.gridColumn,row:e.style.gridRow})), before, 'la posición cambió tras guardar el nuevo tamaño');
  await page.setViewportSize({width: 390,height: 844});
  await page.waitForTimeout(400);
  const mobile = await sector.locator('.floor-table').evaluateAll(elements => elements.slice(0, 5).map(e => {const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,right:r.right};}));
  assert.ok(mobile[1].x > mobile[0].x && mobile[1].y === mobile[0].y, 'las mesas móviles deben ocupar columnas');
  assert.ok(mobile.every(r => r.right <= 390), 'las mesas se salen de la pantalla');
  const patio = page.locator('[data-sector-id="patio"]');
  assert.ok((await patio.boundingBox()).y >= (await sector.boundingBox()).y + (await sector.boundingBox()).height - 1, 'los sectores móviles deben apilarse');
  await page.setViewportSize({width:1500,height:900});
  await page.waitForTimeout(400);
  assert.deepEqual(await reloaded.evaluate(e => ({column:e.style.gridColumn,row:e.style.gridRow})), before, 'el móvil alteró el plano de escritorio');
  console.log('Plano: guardado, recarga y vista móvil correctos');
} finally { await browser.close(); }
