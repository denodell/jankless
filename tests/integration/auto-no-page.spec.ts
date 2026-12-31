// Automatic mode waits 100ms after a test for the page's last records. A test that never opened a
// page skips that wait. A test that did open one, however it did it, must keep it and be measured.
import { chromium, expect, mergeTests, test as base } from '@playwright/test';
import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withJankless } from '../../packages/playwright-jankless/src/index.js';
import type { JanklessResult } from '../../packages/jankless/src/types.js';

base.describe.configure({ mode: 'serial' });

const CLICK = '/click.html?ms=80';
const history = mkdtempSync(join(tmpdir(), 'jankless-auto-no-page-'));
base.afterAll(() => rmSync(history, { recursive: true, force: true }));

function resultOf(label: string): JanklessResult | undefined {
  const dir = join(base.info().project.outputDir, 'jankless');
  const paths = existsSync(dir) ? readdirSync(dir).map((d) => join(dir, d, 'auto.json')) : [];
  return paths
    .filter((p) => existsSync(p))
    .map((p) => JSON.parse(readFileSync(p, 'utf8')) as JanklessResult)
    .find((r) => r.label === label);
}

const interactionsOf = (label: string) =>
  resultOf(label)?.auto?.interactions.map((i) => `${i.event} on ${i.target}`);

// Counts the waits themselves, not how long the test took: a busy machine can be slow without one.
const waits = new Map<string, number>();
const counted = base.extend<{ context: BrowserContext }>({
  // Automatic mode uses the context, so this is set up before it and torn down after it.
  context: async ({ context }, use, testInfo) => {
    const original = globalThis.setTimeout;
    let n = 0;
    globalThis.setTimeout = ((fn: () => void, ms?: number, ...args: []) => {
      if (ms === 100) n++;
      return original(fn, ms, ...args);
    }) as typeof setTimeout;
    await use(context);
    globalThis.setTimeout = original;
    waits.set(testInfo.title, n);
  },
});
const options = { auto: true, record: false, historyDir: history } as const;
const auto = withJankless(counted, options);

auto('no page: logic', () => {
  expect(1 + 1).toBe(2);
});
auto('no page: request', async ({ request }) => {
  expect((await request.get('/')).ok()).toBe(true);
});
auto('no page: the context fixture', async ({ context }) => {
  expect((await context.request.get('/')).ok()).toBe(true);
});
auto('no page: a context of its own', async ({ browser }) => {
  const context = await browser.newContext();
  await context.close();
});

auto('page: left open', async ({ page }) => {
  await page.goto(CLICK);
  await page.click('#heavy'); // the last thing the test does: only measured because of the wait
});
auto('page: closed by the test', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(CLICK);
  await page.click('#heavy');
  await page.close();
});
auto('page: in a context of its own', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(CLICK);
  await page.click('#heavy');
  await context.close();
});
auto.describe('page: only in a hook', () => {
  auto.afterEach(async ({ page }) => {
    await page.goto(CLICK);
    await page.click('#heavy');
  });
  auto('no page in the body', () => undefined);
});

// Fixtures added after withJankless() replace the ones it extends, without calling them. It has to
// measure whatever `context` ends up being.
type UseContext = (c: BrowserContext) => Promise<void>;
// Older Playwright versions, 1.49 among them, give a persistent context no Browser. Automatic mode
// can't tell which browser it is then, so it says it skipped the test instead of measuring it.
const persistentRun = { hasBrowser: true, annotations: [] as string[] };
const persistent = {
  context: async ({ baseURL }: { baseURL?: string }, use: UseContext, testInfo: TestInfo) => {
    const context = await chromium.launchPersistentContext('', { channel: 'chromium', baseURL });
    persistentRun.hasBrowser = context.browser() !== null;
    await use(context);
    persistentRun.annotations = testInfo.annotations.map((a) => a.type);
    await context.close();
  },
};
const otherBrowser = {
  context: async ({ baseURL }: { baseURL?: string }, use: UseContext) => {
    const browser = await chromium.launch({ channel: 'chromium' });
    await use(await browser.newContext({ baseURL }));
    await browser.close();
  },
};
const click = async ({ page }: { page: Page }) => {
  await page.goto(CLICK);
  await page.click('#heavy');
};
const plainAuto = withJankless(base, options);
plainAuto.extend<{ context: BrowserContext }>(persistent)('replaced after: a persistent context', click);
plainAuto.extend<{ context: BrowserContext }>(otherBrowser)(
  'replaced after: a context from another browser',
  click,
);
mergeTests(plainAuto, base.extend<{ context: BrowserContext }>(otherBrowser))(
  'merged in: a context from another browser',
  click,
);

base('only the tests that opened no page skipped the wait', () => {
  for (const [title, n] of waits) {
    if (title.startsWith('no page: ')) expect(n, title).toBe(0);
    else expect(n, title).toBeGreaterThan(0);
  }
  expect(waits.size).toBe(8);
});

for (const label of [
  'page: left open',
  'page: closed by the test',
  'page: in a context of its own',
  'page: only in a hook › no page in the body',
  'replaced after: a context from another browser',
  'merged in: a context from another browser',
]) {
  base(`measured the last click: ${label}`, () => {
    expect(interactionsOf(label)).toEqual(['click on button#heavy']);
  });
}

base('measured the last click in a persistent context, or said it was skipped', () => {
  const measured = interactionsOf('replaced after: a persistent context');
  if (persistentRun.hasBrowser) {
    expect(measured).toEqual(['click on button#heavy']);
  } else {
    expect(measured).toBeUndefined();
    expect(persistentRun.annotations).toContain('jankless-skipped');
  }
});
