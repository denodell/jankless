// Screenshots go to the browser a few MB at a time and are decoded a few at a time: a long
// scroll's screenshots all at once took the renderer to several GB, and Chrome drops the connection
// to the browser when one message reaches 100MB.
import { test, expect, type Page } from '@playwright/test';
import {
  encodeReplay,
  measureScroll,
  preparePage,
  resolveOptions,
  resolveScroll,
  takeReplaySource,
  type JanklessOptions,
  type PageDriver,
} from '../../packages/jankless/src/index.js';
import { analyzeFrames } from '../../packages/jankless/src/list/analyze.js';
import type { ReplayInput } from '../../packages/jankless/src/replay/encode.js';
import { locatorTarget, playwrightDriver } from '../../packages/playwright-jankless/src/driver.js';

test.setTimeout(120_000);
test.use({ viewport: { width: 400, height: 300 } });

const VIEWPORT = { width: 400, height: 300 };
const WHOLE = { x: 0, y: 0, ...VIEWPORT };

/** A driver that records the size of each message to its scratch pages, and how many it opened. */
function watched(page: Page) {
  const real = playwrightDriver(page);
  const seen = { opened: 0, sent: [] as number[], received: [] as number[] };
  const driver: PageDriver = {
    ...real,
    openScratchPage: (o) => {
      seen.opened++;
      return (
        real.openScratchPage(o)?.then((scratch) => ({
          close: () => scratch.close(),
          evaluate: async (fn, arg) => {
            seen.sent.push(JSON.stringify(arg ?? null).length);
            const result = await scratch.evaluate(fn, arg);
            seen.received.push(JSON.stringify(result ?? null).length);
            return result;
          },
        })) ?? null
      );
    },
  };
  return { driver, seen };
}

/** JPEGs of the viewport with the top `share` of it black, and padding to reach `chars` of base64. */
async function jpegsOf(page: Page, shares: number[], chars = 0): Promise<string[]> {
  const jpegs = [];
  for (const share of shares) {
    await page.setContent(
      `<body style="margin:0;background:#fff"><div style="height:${300 * share}px;background:#000">`,
    );
    const jpeg = await page.screenshot({ type: 'jpeg' });
    // Decoders ignore what comes after the end of the image.
    jpegs.push(
      Buffer.concat([jpeg, Buffer.alloc(Math.max(0, (chars * 3) / 4 - jpeg.length))]).toString('base64'),
    );
  }
  return jpegs;
}

function replayOf(jpegs: string[], over: Partial<ReplayInput> = {}): ReplayInput {
  return {
    jpegs,
    timesMs: jpegs.map((_, i) => i * 16),
    drawn: null,
    blankShare: 0.5,
    frames: jpegs.map((_, i) => ({ tMs: i * 16, dropped: false })),
    markers: { inputs: [], longFrames: [] },
    virtualized: false,
    rect: null,
    viewport: VIEWPORT,
    title: 'replay',
    ...over,
  };
}

const analysisOf = async (page: Page, jpegs: string[]) => ({
  jpegs,
  referencePng: await page.screenshot({ type: 'png' }),
  geometry: {
    rect: WHOLE,
    viewport: VIEWPORT,
    scroll: { top: 0, left: 0, maxTop: 0, maxLeft: 0 },
    document: true,
  },
  direction: 'vertical' as const,
  blank: [[255, 255, 255]] as [number, number, number][],
});

test('blank-frame analysis keeps frames in order across batches, and counts the ones it cannot decode', async ({
  page,
}) => {
  const shares = [1, 0.5, 0, 0.25, 0.75, 1, 0];
  // Two to a batch.
  const jpegs = await jpegsOf(page, shares, 1_900_000);
  await page.setContent('<body style="margin:0;background:#000">');
  const { driver, seen } = watched(page);
  const input = await analysisOf(page, jpegs);
  const all = await analyzeFrames(driver, input);
  expect(all.reference).toBe(1);
  expect(all.failed).toBe(0);
  expect(all.frames).toHaveLength(shares.length);
  all.frames.forEach((f, i) => expect(f).toBeCloseTo(shares[i]!, 1));
  expect(seen.sent.length).toBeGreaterThan(3);
  expect(Math.max(...seen.sent)).toBeLessThan(5_000_000);

  const broken = await analyzeFrames(driver, {
    ...input,
    jpegs: ['AAAA', ...jpegs.slice(0, 3), 'not base64!', jpegs[3]!],
  });
  expect(broken).toEqual({ frames: all.frames.slice(0, 4), reference: 1, failed: 2 });
});

test('blank-frame analysis with a reference it cannot decode fails', async ({ page }) => {
  const input = await analysisOf(page, await jpegsOf(page, [1]));
  const bad = analyzeFrames(playwrightDriver(page), { ...input, referencePng: Buffer.from('nope') });
  await expect(bad).rejects.toThrow(/could not be decoded/);
});

test('blank-frame analysis holds a few decoded frames at a time', async ({ page }) => {
  const jpegs = await jpegsOf(page, [1]);
  const real = playwrightDriver(page);
  let most = 0;
  const counting: PageDriver = {
    ...real,
    openScratchPage: (o) =>
      real.openScratchPage(o)?.then(async (scratch) => {
        await scratch.evaluate(() => {
          const counts = Object.assign(window, { open: 0, most: 0 });
          const decode = createImageBitmap;
          window.createImageBitmap = async (source: ImageBitmapSource) => {
            counts.most = Math.max(counts.most, ++counts.open);
            const bitmap = await decode(source);
            const close = bitmap.close.bind(bitmap);
            bitmap.close = () => (counts.open--, close());
            return bitmap;
          };
        });
        return {
          evaluate: scratch.evaluate,
          close: async () => {
            most = await scratch.evaluate(() => (window as unknown as { most: number }).most);
            await scratch.close();
          },
        };
      }) ?? null,
  };
  const input = await analysisOf(
    page,
    Array.from({ length: 40 }, () => jpegs[0]!),
  );
  expect((await analyzeFrames(counting, input)).frames).toHaveLength(40);
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThanOrEqual(4);
});

test('a replay of a recording over 100MB is made, in small messages', async ({ page }) => {
  const [jpeg] = await jpegsOf(page, [0.5], 3_600_000);
  const { driver, seen } = watched(page);
  const video = await encodeReplay(driver, replayOf(Array.from({ length: 31 }, () => jpeg!)));
  expect(video).toBeInstanceOf(Uint8Array);
  expect(seen.sent.reduce((a, b) => a + b)).toBeGreaterThan(110_000_000);
  expect(Math.max(...seen.sent)).toBeLessThan(5_000_000);
  expect(Math.max(...seen.received)).toBeLessThan(5_000_000);
});

test('rendering a replay waits for the encoder', async ({ page }) => {
  const jpegs = await jpegsOf(page, [0.5]);
  const real = playwrightDriver(page);
  let queued: number[] = [];
  const counting: PageDriver = {
    ...real,
    openScratchPage: (o) =>
      real.openScratchPage(o)?.then(async (scratch) => {
        await scratch.evaluate(() => {
          const queue: number[] = [];
          Object.assign(window, { queue });
          const encode = VideoEncoder.prototype.encode;
          VideoEncoder.prototype.encode = function (...args) {
            encode.apply(this, args);
            queue.push(this.encodeQueueSize);
          };
        });
        return {
          evaluate: scratch.evaluate,
          close: async () => {
            queued = await scratch.evaluate(() => (window as unknown as { queue: number[] }).queue);
            await scratch.close();
          },
        };
      }) ?? null,
  };
  const video = await encodeReplay(counting, replayOf(Array.from({ length: 60 }, () => jpegs[0]!)));
  expect(video).toBeInstanceOf(Uint8Array);
  expect(queued).toHaveLength(61); // and the held last frame
  expect(Math.max(...queued)).toBeLessThanOrEqual(5);
});

test.describe('the replay run of a list', () => {
  const scroll = async (page: Page, driver: PageDriver, options: JanklessOptions = {}) => {
    await preparePage(driver);
    await page.goto('/list.html?cost=15&overscan=0');
    return measureScroll(
      {
        page: driver,
        label: 'list',
        options: resolveOptions([{ mode: 'full', runs: 1, cpuThrottling: 1, ...options }]),
        environment: await driver.environment(),
      },
      locatorTarget(page.locator('#list')),
      resolveScroll({ distance: 4000, speed: 'fast' }),
    );
  };

  test('is analyzed for blank frames only once a replay is made', async ({ page }) => {
    const { driver, seen } = watched(page);
    const r = await scroll(page, driver);
    expect(seen.opened).toBe(1); // the measured run's analysis
    const source = takeReplaySource(r)!;
    expect(source.virtualized).toBe(true);
    expect(await encodeReplay(driver, source)).toBeInstanceOf(Uint8Array);
    expect(seen.opened).toBe(3); // the encoder's page and the analysis
  });

  test('is not analyzed for a list whose blank frames are not marked', async ({ page }) => {
    const { driver, seen } = watched(page);
    const r = await scroll(page, driver, { list: { virtualized: false } });
    expect(await encodeReplay(driver, takeReplaySource(r)!)).toBeInstanceOf(Uint8Array);
    expect(seen.opened).toBe(2);
  });

  test("still marks blank frames when the measured page's browser has closed", async ({
    page,
    playwright,
    baseURL,
  }) => {
    const other = await playwright.chromium.launch({ channel: 'chromium' });
    let source: ReplayInput;
    try {
      const measured = await other.newPage({ viewport: { width: 600, height: 600 }, baseURL });
      source = takeReplaySource(await scroll(measured, playwrightDriver(measured)))!;
    } finally {
      await other.close();
    }
    const driver = playwrightDriver(page);
    const shares = await source.drawn!(driver);
    expect(shares).toHaveLength(source.jpegs.length);
    expect(shares.some((s) => s < source.blankShare)).toBe(true);
    expect(await encodeReplay(driver, source)).toBeInstanceOf(Uint8Array);
  });

  test('says why there is no replay when its frames cannot be analyzed', async ({ page }) => {
    const real = playwrightDriver(page);
    const source = takeReplaySource(await scroll(page, real))!;
    const noAnalysis: PageDriver = {
      ...real,
      openScratchPage: (o) => (o.secure ? real.openScratchPage(o) : Promise.reject(new Error('blocked'))),
    };
    expect(await encodeReplay(noAnalysis, source)).toEqual({
      unavailable: "the replay couldn't be made: Error: blocked",
    });
  });
});
