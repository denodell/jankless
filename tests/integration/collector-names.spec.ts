// How the collector names the elements it records, and that naming them costs the page nothing.
import { test, expect } from '../../packages/playwright-jankless/src/index.js';
import type { Page } from '@playwright/test';
import { COLLECTOR_KEY, installCollector } from '../../packages/jankless/src/collector/collector.js';
import type { CollectorApi } from '../../packages/jankless/src/collector/collector.js';
import { COLLECTOR_CONFIG } from '../../packages/jankless/src/runner.js';

/** What the collector has recorded in this document so far. */
const recorded = (page: Page) =>
  page.evaluate((key) => {
    const api = (window as unknown as Record<string, CollectorApi>)[key]!;
    const { scrolls, events, errors } = api.snapshot(0, 1e12);
    return { scrolls: scrolls.map((s) => s.target), events: events.map((e) => e.target), errors };
  }, COLLECTOR_KEY);

test("a long list's text is never read to name it", async ({ page, jankless }) => {
  const rows = Array.from(
    { length: 2000 },
    (_, i) => `<div class="row">Order ${i}, shipped to Lisbon <button>Edit</button></div>`,
  ).join('');
  await page.route('**/orders.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><style>.orders { height: 500px; overflow-y: auto } .row { height: 40px }</style>
        <div class="orders">${rows}</div>
        <script>
          // Slow enough to paint late, so that Event Timing always reports the key and the click.
          for (const type of ['keydown', 'click'])
            addEventListener(type, () => { for (const t = performance.now(); performance.now() - t < 40; ); });
        </script>`,
    }),
  );
  // Counted before the collector is installed, so every read it makes is seen. Playwright's own
  // reads happen in a separate world with its own prototypes.
  await page.addInitScript(() => {
    const reads: string[] = ((window as unknown as { reads: string[] }).reads = []);
    const real = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')!;
    Object.defineProperty(Node.prototype, 'textContent', {
      ...real,
      get(this: Node) {
        reads.push(this.nodeName);
        return real.get!.call(this) as string;
      },
    });
  });
  const reads = () => page.evaluate(() => (window as unknown as { reads: string[] }).reads);
  const options = { mode: 'quick', runs: 1, cpuThrottling: 1 } as const;
  await page.goto('/orders.html');

  const scrolled = await jankless.scroll(page.locator('.orders'), { ...options, distance: 2000 });
  expect(scrolled.scroll!.scrolledPx).toBeGreaterThan(0);
  expect(new Set((await recorded(page)).scrolls)).toEqual(new Set(['div.orders']));
  expect(await reads()).toEqual([]);

  // With nothing focused, a key press goes to the body, which holds the whole list.
  const pressed = await jankless.measure('key', () => page.keyboard.press('j'), options);
  expect(pressed.input!.byTarget[0]!.target).toBe('body');
  expect(await reads()).toEqual([]);

  // A control is still named by its text, so its text is read, and nothing else's is.
  const clicked = await jankless.measure('edit', () => page.click('.row >> nth=3 >> button'), options);
  expect(clicked.input!.byTarget[0]!.target).toBe('button:has-text("Edit")');
  expect(new Set(await reads())).toEqual(new Set(['BUTTON']));
});

// Each element's data-name is the name it should get.
const NAMES = `
  <p data-name="p">text that isn't a control's</p>
  <p data-name="p"> </p>
  <ul data-name="ul.a.b" class=" a  b c "><li data-name="li">One</li></ul>
  <button data-name='button:has-text("Save all")'>
    Save
    <b data-name="b">all</b>
  </button>
  <button data-name="button"></button>
  <button data-name="button"> &#10; </button>
  <button data-name="button#save" id="save">Save</button>
  <button data-name='button:has-text("Generated")' id=":r1:">Generated</button>
  <button data-name="button[aria-label=&quot;Close 'it'&quot;]" aria-label='Close "it"'>x</button>
  <a data-name="a:has-text(&quot;A 'quoted' link that is longer&quot;)">A "quoted" link that is longer than thirty characters</a>
  <div data-name='div.tab:has-text("Tab")' class="tab" role="tab">Tab</div>
  <div data-name='div:has-text("Option")' role="option">Option</div>
  <div data-name="div" role="list">Not named by its text</div>
  <svg data-name="svg" class="icon"><a data-name='a:has-text("Map")'><text data-name="text">Map</text></a></svg>
  <form data-name="form"><input data-name="input" name="matches" /></form>
  <form data-name="form">Text <input data-name="input" name="matches" /></form>
`;

test('elements are named by id, label or text, and otherwise by tag and class', async ({ page }) => {
  await page.setContent(NAMES);
  await page.evaluate(installCollector, COLLECTOR_CONFIG);
  const expected = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-name]')].map((el) => {
      el.dispatchEvent(new Event('scroll'));
      return el.dataset.name;
    }),
  );
  const { scrolls, errors } = await recorded(page);
  expect(scrolls).toEqual(expected);
  expect(errors).toEqual([]);
});
