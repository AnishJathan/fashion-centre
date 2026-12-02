import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

// Browse the Worker-backed site in isolated browser contexts.
const captures = 'test-results/public-smoke';
const origin = 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'chromium', headless: true });

try {
  await mkdir(captures, { recursive: true });
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 950 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(origin);
    const directory = page.getByRole('region', { name: 'Shop by stores' });
    await directory.getByRole('link', { name: /Mock Shop/ }).waitFor();
    await directory.getByRole('link', { name: /Elysian Thread/ }).waitFor();
    const products = page.locator('.product');
    const count = await products.count();
    await page.getByRole('region', { name: 'Style lookbook' }).locator('img').evaluate(img => img.decode());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

    // Scroll through the cards to trigger their lazy images before capturing the page.
    await products.evaluateAll(async cards => {
      for (const card of cards) {
        card.scrollIntoView();
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      await Promise.all(Array.from(document.images, img => img.decode().catch(() => {})));
      window.scrollTo(0, 0);
    });
    const failedPhotos = await page.locator('.image-fallback').count();
    await page.screenshot({ path: `${captures}/public-home-${width}.png`, fullPage: true });

    await page.locator('.product-title').first().click();
    await page.getByRole('link', { name: 'View catalogue photos full screen' }).click();
    await page.getByRole('dialog').waitFor();
    await page.screenshot({ path: `${captures}/public-photo-viewer-${width}.png` });
    await page.getByRole('button', { name: 'Close photo viewer' }).click();

    await page.goto(origin + '/#/brand/mock');
    await page.getByRole('button', { name: 'Follow store', exact: true }).waitFor();
    await products.first().waitFor();
    const storeCount = await products.count();
    assert.ok(storeCount < count, 'The store should show only its own products.');
    await page.getByRole('link', { name: 'Back to Fashion Centre', exact: true }).click();
    await page.waitForFunction(expected => document.querySelectorAll('.product').length === expected, count);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ width, products: count, mockStoreProducts: storeCount, failedPhotos }));
    await context.close();
  }
} finally {
  await browser.close();
}
