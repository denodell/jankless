// The Playwright adapter: a PageDriver for a Playwright Page and an ElementTarget for a Locator.
import type { Browser, BrowserContext, ElementHandle, Locator, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  detectHeadlessMode,
  type BrowserEnvironment,
  type CdpSession,
  type ElementTarget,
  type Evaluate,
  type PageDriver,
  type ScratchPage,
  type FetchText,
} from 'jankless';

/** How long one script or source map fetch may take. */
const FETCH_TIMEOUT_MS = 10_000;

/** The origin a secure scratch page is served from. Playwright answers it itself (page.route). */
const SCRATCH_URL = 'http://localhost/__playwright-jankless-scratch';

const environments = new WeakMap<Browser, Promise<BrowserEnvironment>>();

/** The browser's name, version and headless mode, read once per browser. */
export function browserEnvironment(browser: Browser | null): Promise<BrowserEnvironment> {
  if (!browser) {
    return Promise.resolve({ browserName: 'unknown', browserVersion: 'unknown', headlessMode: 'unknown' });
  }
  let env = environments.get(browser);
  if (!env) {
    env = readEnvironment(browser);
    environments.set(browser, env);
  }
  return env;
}

async function readEnvironment(browser: Browser): Promise<BrowserEnvironment> {
  const browserName = browser.browserType().name();
  const browserVersion = browser.version();
  if (browserName !== 'chromium') return { browserName, browserVersion, headlessMode: 'unknown' };
  try {
    const cdp = await browser.newBrowserCDPSession();
    try {
      const version = await cdp.send('Browser.getVersion');
      return { browserName, browserVersion, headlessMode: detectHeadlessMode(version) };
    } finally {
      await cdp.detach().catch(() => undefined);
    }
  } catch {
    return { browserName, browserVersion, headlessMode: 'unknown' };
  }
}

// Playwright's evaluate types are richer than the engine needs; the engine only passes
// serializable arguments.
const evaluateOn =
  (page: Page): Evaluate =>
  (fn, arg) =>
    page.evaluate(fn as never, arg as never);

/**
 * Fetches scripts and source maps the way the page would: through the browser context's request
 * API, so cookies and HTTP credentials apply. `file:` URLs are read from disk.
 */
export function contextFetcher(context: BrowserContext): FetchText {
  return async (url, etag) => {
    if (url.startsWith('file:')) return { text: await readFile(fileURLToPath(url), 'utf8') };
    const response = await context.request.get(url, {
      timeout: FETCH_TIMEOUT_MS,
      ...(etag ? { headers: { 'if-none-match': etag } } : {}),
    });
    const notModified = !!etag && response.status() === 304;
    if (!response.ok() && !notModified) throw new Error(`HTTP ${response.status()} for ${url}`);
    const headers = response.headers();
    const header = headers['sourcemap'] ?? headers['x-sourcemap'];
    return {
      text: await response.text(), // empty when it's not modified
      notModified,
      ...(headers['etag'] ? { etag: headers['etag'] } : {}),
      ...(header ? { sourceMapHeader: header } : {}),
    };
  };
}

export function playwrightDriver(page: Page): PageDriver {
  const browser = () => page.context().browser();
  return {
    native: page,
    environment: () => browserEnvironment(browser()),
    evaluate: evaluateOn(page),
    addInitScript: async (fn, arg) => {
      await page.addInitScript(fn as never, arg as never);
    },
    reload: async () => {
      await page.reload({ waitUntil: 'load' });
    },
    viewport: () => page.viewportSize(),
    screenshot: (clip) => page.screenshot({ clip, type: 'png', scale: 'css' }),
    click: (x, y) => page.mouse.click(x, y),
    press: (key) => page.keyboard.press(key),
    cdp: async (): Promise<CdpSession> => {
      const session = await page.context().newCDPSession(page);
      return {
        send: (method, params) => session.send(method as never, params as never),
        on: (event, handler) => session.on(event as never, handler),
        off: (event, handler) => session.off(event as never, handler),
        detach: () => session.detach(),
      };
    },
    fetchText: contextFetcher(page.context()),
    // A persistent context has no Browser, and Browser.startTracing is Playwright's only tracer.
    tracer: () => {
      const b = browser();
      if (!b) return null;
      return {
        start: (categories, { screenshots }) => b.startTracing(page, { categories, screenshots }),
        stop: () => b.stopTracing(),
      };
    },
    openScratchPage: ({ secure }) => {
      const b = browser();
      return b ? openScratch(b, secure) : null;
    },
  };
}

async function openScratch(browser: Browser, secure: boolean): Promise<ScratchPage> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    if (secure) {
      await page.route(SCRATCH_URL, (r) =>
        r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>scratch</title>' }),
      );
      await page.goto(SCRATCH_URL);
    }
    return { evaluate: evaluateOn(page), close: () => context.close() };
  } catch (err) {
    await context.close().catch(() => undefined);
    throw err;
  }
}

/**
 * An element by its locator. Resolving a locator runs Playwright's selector engine in the page,
 * and a role or text locator walks the whole DOM. `scroll()` reads the scroller every 32ms while
 * the page is still moving, so that work would land in the frames being measured. The element is
 * found once and kept until it leaves the document, such as when a run reloads the page.
 */
export function locatorTarget(locator: Locator): ElementTarget {
  let handle: ElementHandle | null = null;
  const element = async (): Promise<ElementHandle> => {
    if (handle && (await handle.evaluate((el) => el.isConnected).catch(() => false))) return handle;
    await handle?.dispose().catch(() => undefined);
    handle = await locator.elementHandle();
    if (!handle) throw new Error(`${String(locator)} isn't in the page`);
    return handle;
  };
  return {
    description: String(locator),
    evaluate: async (fn, arg) => (await element()).evaluate(fn as never, arg as never),
    scrollIntoView: () => locator.scrollIntoViewIfNeeded(),
    focus: () => locator.focus(),
  };
}
