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
  await page.waitForTimeout(500);
  const before = await sector.boundingBox();
  const boardBefore = await page.locator('.floor-board').boundingBox();
  const counterBefore = await page.locator('[data-sector-id="counter"]').boundingBox();
  const patioBefore = await page.locator('[data-sector-id="patio"]').boundingBox();
  console.log('altura inicial', before.height, 'esperada', sectors[0].layout.height);
  assert.ok(process.env.FLOOR_OVERSIZED || before.height < 700, 'el sector creció inesperadamente al cargar');
  assert.ok(Math.abs(counterBefore.y - boardBefore.y) < 3, 'el mostrador se desplazó al cargar');
  assert.ok(process.env.FLOOR_OVERSIZED || patioBefore.y - before.y < 750, 'el patio se desplazó al cargar');
  const loadsBefore = loads;
  await sector.evaluate(element => { element.dataset.testIdentity = 'unchanged'; });
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Editar plano',exact:true}).click();
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Terminar edición'}).click();
  await page.waitForTimeout(700);
  console.log('sin cambios', { saves, before: before.height, after: (await sector.boundingBox()).height });
  assert.equal(saves, 0, 'no se debe guardar un plano sin modificaciones');
  assert.equal(loads, loadsBefore, 'no se debe volver a cargar el plano sin modificaciones');
  assert.equal(await sector.getAttribute('data-test-identity'), 'unchanged', 'el POS no debe desmontarse al salir sin cambios');
  assert.ok(Math.abs((await sector.boundingBox()).height - before.height) < 3, 'el sector cambió de tamaño al salir sin cambios');
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Editar plano',exact:true}).click();
  const handle = page.getByRole('button',{name:'Cambiar tamaño de Salón',exact:true});
  if (process.env.FLOOR_OVERSIZED) {
    await handle.scrollIntoViewIfNeeded();
    const start = await handle.boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, 40, { steps: 10 });
    await page.waitForTimeout(2500);
    await page.mouse.up();
    await page.waitForTimeout(500);
    const smaller = await sector.boundingBox();
    console.log('achicado', { before: before.height, after: smaller.height });
    assert.ok(smaller.height < before.height - 500, 'el sector no se achicó al arrastrar hacia arriba');
    await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
    await page.getByRole('button',{name:'Terminar edición'}).click();
    await page.waitForTimeout(500);
    await page.waitForFunction(async () => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('mistro-pos-journal'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const value = await new Promise((resolve, reject) => { const r = db.transaction('snapshots').objectStore('snapshots').get(JSON.stringify(['u', 'cafe'])); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      db.close();
      return value?.floor.version === 2;
    });
    const cachedHeight = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const r = indexedDB.open('mistro-pos-journal'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const value = await new Promise((resolve, reject) => { const r = db.transaction('snapshots').objectStore('snapshots').get(JSON.stringify(['u', 'cafe'])); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      db.close(); return value.floor.sectors.find((item) => item.id === 'salon').layout.height;
    });
    assert.ok(Math.abs(cachedHeight - smaller.height) < 3, 'la copia sin conexión conserva el tamaño anterior');
    assert.equal(await sector.getAttribute('data-test-identity'), 'unchanged', 'el POS se desmontó al guardar el tamaño');
    assert.ok(Math.abs((await sector.boundingBox()).height - smaller.height) < 3, 'el sector cambió de tamaño al guardar');
    await page.reload();
    await page.getByRole('button',{name:'Punto de venta',exact:true}).click();
    await page.getByRole('button',{name:'Abrir Mesa 1, libre'}).first().waitFor();
    assert.ok(Math.abs((await sector.boundingBox()).height - smaller.height) < 3, 'el tamaño reducido no se conservó al recargar');
    console.log('Plano sobredimensionado: achique y guardado correctos');
  } else {
  const box = await handle.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2+80,{steps:10});
  await page.mouse.up();
  await page.waitForTimeout(700);
  const resized = await sector.boundingBox();
  console.log('altura al soltar', resized.height);
  assert.ok(resized.height < 800,'el sector creció inesperadamente al redimensionar');
  assert.ok(Math.abs(resized.height - before.height - 80) < 3, 'el tamaño no siguió el movimiento del cursor');
  await page.getByRole('button',{name:'Configurar plano de mesas'}).click();
  await page.getByRole('button',{name:'Terminar edición'}).click();
  await page.waitForTimeout(700);
  console.log('guardado', floor.sectors.map(s=>[s.id,s.layout.height,s.layout.y]));
  assert.equal(await sector.getAttribute('data-test-identity'), 'unchanged', 'el POS se desmontó al guardar el tamaño');
  const after = await sector.boundingBox();
  assert.ok(Math.abs(after.height - floor.sectors[0].layout.height)<3,'el tamaño visible difiere del guardado');
  await page.reload();
  await page.getByRole('button',{name:'Punto de venta',exact:true}).click();
  await page.getByRole('button',{name:'Abrir Mesa 1, libre'}).first().waitFor();
  await page.waitForTimeout(500);
  const restored = await sector.boundingBox();
  assert.ok(Math.abs(restored.height - floor.sectors[0].layout.height)<3,'el tamaño no se restauró al recargar');
  console.log('Plano: tamaño guardado y restaurado correctamente');
  }
} finally { await browser.close(); }
