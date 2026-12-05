import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
const browser = await chromium.launch();
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
    await page.route('**/api/public/menu/cafe-a', route => route.fulfill({ json: {
      business: { name: 'Café A', address: 'Calle 123', hours: 'Lunes 8 a 20', instagram: 'cafe.a' },
      categories: [{ id: '1', name: 'Bebidas' }], products: [{ id: 'p1', categoryId: '1', name: 'Café', description: '', price: 1000, image: '' }],
    } }));
    await page.goto('http://127.0.0.1:5187/#menu/cafe-a');
    await page.getByRole('button', { name: /Café A/ }).waitFor();
    assert.equal(await page.getByText('Lunes 8 a 20').count(), 1);
    assert.ok((await page.getByRole('link', { name: 'Instagram de Café A' }).getAttribute('href')).includes('instagram.com/cafe.a'));
    assert.equal(await page.getByText('Carmela').count(), 0);
    assert.ok(await page.getByRole('button', { name: /Café/ }).count() > 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `desborde a ${width}px`);
    await page.close();
  }
  console.log('Menú público: datos y diseño responsive verificados');
} finally { await browser.close(); }
