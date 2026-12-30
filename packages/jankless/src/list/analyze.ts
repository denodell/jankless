import { batches } from '../batches.js';
import type { PageDriver } from '../driver.js';
import { lineCoverage, type CoverageOptions } from './coverage.js';
import type { ListGeometry } from './probe.js';

/** Largest per-channel difference that still matches a blank colour (trace JPEGs are lossy). */
const COLOR_TOLERANCE = 24;
/** A line has content when at least 1% of its pixels (and at least 2) aren't blank. */
const MIN_CONTENT_SHARE = 0.01;
/** Frames decoded at once. Each is several MB until it's measured, and a long scroll has hundreds. */
const DECODES_AT_ONCE = 4;

export interface ListAnalysis {
  /** Drawn share of each frame, 0..1. */
  frames: number[];
  /** Drawn share of the list at rest. */
  reference: number;
  /** Frames that couldn't be decoded. */
  failed: number;
}

/**
 * Decodes and measures frames in a throwaway page of the same Chromium, after the measurement,
 * so it can't affect the numbers. Chosen over a JPEG decoder in Node because it adds no
 * dependency and uses the browser's own (fast, native) decoder; see docs/list-detection.md.
 */
export async function analyzeFrames(
  page: PageDriver,
  input: {
    jpegs: string[];
    referencePng: Buffer;
    geometry: ListGeometry;
    direction: CoverageOptions['direction'];
    blank: [number, number, number][];
  },
): Promise<ListAnalysis> {
  const opened = page.openScratchPage({ secure: false });
  if (!opened) throw new Error("the browser can't open a scratch page to analyze screenshots in");
  const scratch = await opened;
  const measure = (images: string[], kind: 'reference' | 'frame') =>
    scratch.evaluate(measureInPage, {
      images,
      kind,
      rect: input.geometry.rect,
      viewport: input.geometry.viewport,
      options: {
        direction: input.direction,
        blank: input.blank,
        tolerance: COLOR_TOLERANCE,
        minContentShare: MIN_CONTENT_SHARE,
      },
      coverageSource: lineCoverage.toString(),
      atOnce: DECODES_AT_ONCE,
    });
  try {
    const [reference] = await measure([input.referencePng.toString('base64')], 'reference');
    const frames: (number | null)[] = [];
    for (const batch of batches(input.jpegs)) frames.push(...(await measure(batch.images, 'frame')));
    const decoded = frames.filter((f): f is number => f !== null);
    return { frames: decoded, reference: reference!, failed: frames.length - decoded.length };
  } finally {
    await scratch.close();
  }
}

/**
 * The drawn share of each image, or null for a frame that can't be decoded. The reference is a PNG
 * of the list alone; a frame is a JPEG of the viewport. Self-contained: it's serialized into the
 * browser.
 */
async function measureInPage(args: {
  images: string[];
  kind: 'reference' | 'frame';
  rect: ListGeometry['rect'];
  viewport: ListGeometry['viewport'];
  options: CoverageOptions;
  coverageSource: string;
  atOnce: number;
}): Promise<(number | null)[]> {
  const { images, rect, viewport, options } = args;
  const crop = args.kind === 'frame';
  const coverage = new Function(`return (${args.coverageSource})`)() as typeof lineCoverage;
  const bytes = (b64: string) => {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  };
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const measure = async (b64: string) => {
    const bmp = await createImageBitmap(new Blob([bytes(b64)], { type: crop ? 'image/jpeg' : 'image/png' }));
    const sx = crop ? bmp.width / viewport.width : 1;
    const sy = crop ? bmp.height / viewport.height : 1;
    const x = crop ? Math.max(0, Math.round(rect.x * sx)) : 0;
    const y = crop ? Math.max(0, Math.round(rect.y * sy)) : 0;
    const w = crop ? Math.min(bmp.width - x, Math.round(rect.width * sx)) : bmp.width;
    const h = crop ? Math.min(bmp.height - y, Math.round(rect.height * sy)) : bmp.height;
    if (w <= 0 || h <= 0) return 0;
    // Setting a canvas's size clears it.
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    else ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bmp, x, y, w, h, 0, 0, w, h);
    bmp.close();
    return coverage(ctx.getImageData(0, 0, w, h).data, w, h, options);
  };
  const shares: (number | null)[] = [];
  for (let i = 0; i < images.length; i += args.atOnce) {
    const group = images.slice(i, i + args.atOnce);
    shares.push(
      ...(await Promise.all(group.map((b64) => (crop ? measure(b64).catch(() => null) : measure(b64))))),
    );
  }
  return shares;
}
