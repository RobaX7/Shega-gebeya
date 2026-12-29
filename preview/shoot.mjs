import { chromium } from 'playwright-core';

const base = 'http://127.0.0.1:3000/preview/deal-states.html';
const pages = [
  ['?view=compact', 'mobile-compact-light', 400],
  ['?view=compact&theme=dark', 'mobile-compact-dark', 400],
  ['?view=details', 'mobile-details-light', 844],
  ['?view=details&theme=dark', 'mobile-details-dark', 844],
  ['?state=seller-done', 'mobile-card-done-light', 844],
  ['?state=seller-done&theme=dark', 'mobile-card-done-dark', 844],
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

for (const [query, name, height] of pages) {
  await page.setViewportSize({ width: 390, height });
  await page.goto(base + query, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const text = (await page.locator('body').innerText()).slice(0, 120).replace(/\n/g, ' | ');
  await page.screenshot({ path: `preview/${name}.png`, fullPage: true });
  console.log(name, '::', text);
}
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
