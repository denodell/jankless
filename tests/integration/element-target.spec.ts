// The scroll target keeps its element between calls, and finds it again when it leaves the document.
import { test, expect, type Locator } from '@playwright/test';
import { locatorTarget } from '../../packages/playwright-jankless/src/driver.js';

const page_ = `<!doctype html><ul aria-label="Trending" style="height:100px;overflow:auto">${'<li>row</li>'.repeat(50)}</ul>`;

function counting(locator: Locator) {
  const calls = { elementHandle: 0 };
  const proxy = new Proxy(locator, {
    get(target, prop, receiver) {
      if (prop === 'elementHandle') calls.elementHandle++;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { locator: proxy, calls };
}

test('finds the element once for repeated reads', async ({ page }) => {
  await page.setContent(page_);
  const { locator, calls } = counting(page.getByRole('list', { name: 'Trending' }));
  const target = locatorTarget(locator);
  for (let i = 0; i < 5; i++) await target.evaluate((el) => el.scrollTop);
  expect(calls.elementHandle).toBe(1);
});

test('finds the element again after a reload', async ({ page }) => {
  await page.setContent(page_);
  const target = locatorTarget(page.getByRole('list', { name: 'Trending' }));
  await target.evaluate((el) => (el.scrollTop = 50));
  await page.setContent(page_);
  expect(await target.evaluate((el) => el.scrollTop)).toBe(0);
});

test('follows the element when the page replaces it', async ({ page }) => {
  await page.setContent(page_);
  const target = locatorTarget(page.getByRole('list', { name: 'Trending' }));
  await target.evaluate((el) => el.setAttribute('data-first', ''));
  await page.evaluate(() =>
    document.querySelector('ul')!.replaceWith(document.querySelector('ul')!.cloneNode(true)),
  );
  await page.evaluate(() => document.querySelector('ul')!.removeAttribute('data-first'));
  expect(await target.evaluate((el) => el.hasAttribute('data-first'))).toBe(false);
  expect(await target.evaluate((el) => el.isConnected)).toBe(true);
});
