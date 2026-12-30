// Scripts and source maps are kept between measurements. These check that a kept file is only used
// when the server says it's current, and that a failure is never remembered for long.
import { test, expect, request } from '@playwright/test';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { GenMapping, addMapping, toEncodedMap } from '@jridgewell/gen-mapping';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { FileCache } from '../../packages/jankless/src/sourcemap/files.js';
import { NameResolver, type FetchText } from '../../packages/jankless/src/sourcemap/resolve.js';
import { SourceMap } from '../../packages/jankless/src/sourcemap/sourcemap.js';
import { contextFetcher } from '../../packages/playwright-jankless/src/driver.js';
import { pageFetcher } from '../../packages/chrome-jankless/src/driver.js';

interface Build {
  js: string;
  map: string;
}

async function bundle(source: string): Promise<Build> {
  const out = await build({
    stdin: { contents: source, sourcefile: 'app.js', loader: 'js' },
    bundle: true,
    minify: true,
    format: 'iife',
    sourcemap: 'linked',
    outfile: '/dist/app.js',
    write: false,
  });
  const text = (end: string) => out.outputFiles.find((f) => f.path.endsWith(end))!.text;
  return { js: text('.js'), map: text('.map') };
}

const onBuy = () => bundle('export function onBuy(){console.log(1)}\nglobalThis.x=onBuy');
const onCheckout = () => bundle('export function onCheckout(){console.log(2)}\nglobalThis.x=onCheckout');
/** The same script as onCheckout(), byte for byte, with the function three lines further down. */
const movedDown = () =>
  bundle('// a\n// b\n// c\nexport function onCheckout(){console.log(2)}\nglobalThis.x=onCheckout');

const etagOf = (text: string) => `"${createHash('sha1').update(text).digest('hex')}"`;

interface Site {
  /** The build at http://x/app.js. It can be changed at any time. */
  serve: Build;
  etags: boolean;
  fail: Error | null;
  /** Each request's file and answer. */
  log: string[];
  fetchText: FetchText;
}

/** A server in memory. */
function site(first: Build): Site {
  const s: Site = {
    serve: first,
    etags: true,
    fail: null,
    log: [],
    fetchText: async (url, etag) => {
      const name = url.endsWith('.map') ? 'map' : 'js';
      if (s.fail) {
        s.log.push(`${name} failed`);
        throw s.fail;
      }
      const text = s.serve[name];
      const current = s.etags ? etagOf(text) : undefined;
      if (etag && etag === current) {
        s.log.push(`${name} 304`);
        return { text: '', notModified: true, etag };
      }
      s.log.push(`${name} 200`);
      return { text, ...(current ? { etag: current } : {}) };
    },
  };
  return s;
}

/** Names the build's own function with a new resolver, as each measurement does. */
async function lookUp(js: string, fetchText: FetchText, files: FileCache, url = 'http://x/app.js') {
  const column = js.indexOf('(', js.indexOf('function') + 'function'.length) + 1;
  const resolver = new NameResolver(fetchText, files);
  const r = await resolver.resolve({ fn: 'x', url, line: 1, column });
  return r ? `${r.name}:${r.line}` : (await resolver.failures()).join();
}

test('a second measurement asks about both files and downloads neither', async () => {
  const s = site(await onBuy());
  const files = new FileCache();
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');
  expect(s.log).toEqual(['js 200', 'map 200', 'js 304', 'map 304']);
});

test('a rebuild at the same URL is never named from the old map', async () => {
  const s = site(await onBuy());
  const files = new FileCache();
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');

  s.serve = await onCheckout();
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onCheckout:1');

  // Only the map changes: the script's own ETag can't tell.
  const before = s.serve.js;
  s.serve = await movedDown();
  expect(s.serve.js).toBe(before);
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onCheckout:4');
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onCheckout:4');
});

test('without an ETag both files are downloaded every time', async () => {
  const s = site(await onBuy());
  s.etags = false;
  const files = new FileCache();
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');
  s.serve = await onCheckout();
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onCheckout:1');
  expect(s.log).toEqual(['js 200', 'map 200', 'js 200', 'map 200']);
});

test('a fetcher that ignores the ETag it is given still works', async () => {
  const s = site(await onBuy());
  const old: FetchText = (url) => s.fetchText(url);
  const files = new FileCache();
  expect(await lookUp(s.serve.js, old, files)).toBe('onBuy:1');
  s.serve = await onCheckout();
  expect(await lookUp(s.serve.js, old, files)).toBe('onCheckout:1');
});

test('a SourceMap header that names a new map, on a script that has not changed', async () => {
  const [a, b] = [await onCheckout(), await movedDown()];
  const js = a.js.replace(/\/\/# sourceMappingURL=.*/, '');
  let map = 'a.map';
  const fetchText: FetchText = async (url, etag) => {
    if (url.endsWith('.map')) return { text: url.endsWith('a.map') ? a.map : b.map, etag: `"${url}"` };
    const same = { etag: '"js"', sourceMapHeader: map };
    return etag === '"js"' ? { text: '', notModified: true, ...same } : { text: js, ...same };
  };
  const files = new FileCache();
  expect(await lookUp(js, fetchText, files)).toBe('onCheckout:1');
  map = 'b.map';
  expect(await lookUp(js, fetchText, files)).toBe('onCheckout:4');
});

test('a timeout is remembered for a minute, with its note, and then tried again', async () => {
  const s = site(await onBuy());
  let now = 0;
  const files = new FileCache(undefined, () => now);
  s.fail = Object.assign(new Error('Timeout 10000ms exceeded'), { name: 'TimeoutError' });
  const note = /^http:\/\/x\/app\.js: could not load its source map \(TimeoutError: Timeout 10000ms/;
  expect(await lookUp(s.serve.js, s.fetchText, files)).toMatch(note);
  s.fail = null;
  now = 59_999;
  expect(await lookUp(s.serve.js, s.fetchText, files)).toMatch(note);
  expect(s.log).toEqual(['js failed']); // not asked again
  // Another file on the same server isn't held back.
  expect(await lookUp(s.serve.js, s.fetchText, files, 'http://x/other.js')).toBe('onBuy:1');
  now = 60_000;
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');
});

test('any other failure is tried again at once, and what was kept is still checked', async () => {
  const s = site(await onBuy());
  const files = new FileCache();
  s.fail = new Error('aborted');
  expect(await lookUp(s.serve.js, s.fetchText, files)).toContain('Error: aborted');
  s.fail = null;
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');
  s.fail = new Error('aborted'); // the names could be out of date, so they aren't used
  expect(await lookUp(s.serve.js, s.fetchText, files)).toContain('Error: aborted');
  s.fail = null;
  s.log.length = 0;
  expect(await lookUp(s.serve.js, s.fetchText, files)).toBe('onBuy:1');
  expect(s.log).toEqual(['js 304', 'map 304']);
});

test('a map that cannot be read is not kept', async () => {
  const good = await onBuy();
  const s = site({ ...good, map: good.map.slice(0, 40) });
  const files = new FileCache();
  // A server can cut a map short and still send the whole one's ETag.
  const fetchText: FetchText = async (url, etag) =>
    etag ? { text: '', notModified: true } : { ...(await s.fetchText(url)), etag: '"same"' };
  expect(await lookUp(good.js, fetchText, files)).toContain("isn't valid JSON");
  s.serve = good;
  expect(await lookUp(good.js, fetchText, files)).toBe('onBuy:1');
});

test('the least recently used files go when the limit is reached', async () => {
  const s = site(await onBuy());
  const one = s.serve.js.length + s.serve.map.length + 2 * 1024;
  const files = new FileCache(2 * one);
  const use = async (name: string) => {
    s.log.length = 0;
    expect(await lookUp(s.serve.js, s.fetchText, files, `http://x/${name}.js`)).toBe('onBuy:1');
    return s.log.every((l) => l.endsWith('304'));
  };
  // Each name has a script of its own and shares app.js.map.
  const scripts = Math.floor((2 * one - s.serve.map.length - 1024) / (s.serve.js.length + 1024));
  for (let i = 0; i < scripts; i++) expect(await use(`s${i}`)).toBe(false);
  expect(await use('s0')).toBe(true); // now the most recently used
  expect(await use('extra')).toBe(false); // pushes out s1
  expect(await use('s0')).toBe(true);
  expect(await use('s1')).toBe(false);

  // One file over the limit on its own is used, and not kept.
  const tiny = new FileCache(1);
  expect(await lookUp(s.serve.js, s.fetchText, tiny)).toBe('onBuy:1');
  s.log.length = 0;
  expect(await lookUp(s.serve.js, s.fetchText, tiny)).toBe('onBuy:1');
  expect(s.log).toEqual(['js 200', 'map 200']);
});

test('lookups take turns, until one is stuck on a link that is quick', async () => {
  const never = new Promise<never>(() => undefined);
  const script = 'a'.repeat(200_000) + '\n//# sourceMappingURL=a.map';
  const lookUpOn = async (msPerScript: number) => {
    const resolver = new NameResolver(async (url) => {
      if (url.endsWith('.map')) return never;
      await new Promise((r) => setTimeout(r, msPerScript));
      return { text: script };
    }, new FileCache());
    const start = performance.now();
    const turn = resolver.inTurn(resolver.resolve({ fn: 'x', url: 'http://x/a.js', line: 1, column: 1 }));
    const waited = await Promise.race([
      turn.then(() => true),
      new Promise<false>((r) => setTimeout(r, 4500, false)),
    ]);
    if (waited) await resolver.inTurn(never); // from now on nothing waits
    return { waited, ms: performance.now() - start };
  };
  const [quick, slow] = await Promise.all([lookUpOn(5), lookUpOn(1000)]);
  expect(quick.waited).toBe(true);
  expect(quick.ms).toBeGreaterThan(2900);
  expect(slow.waited).toBe(false);
});

test.describe('over HTTP', () => {
  let server: Server;
  let origin: string;
  let log: string[];
  /** The build each cookie is served. */
  let builds: Record<string, Build>;
  let drop = false;

  test.beforeEach(async () => {
    log = [];
    drop = false;
    builds = { '': await onBuy() };
    server = createServer((req, res) => {
      const cookie = req.headers.cookie ?? '';
      const text = builds[cookie]?.[req.url!.endsWith('.map') ? 'map' : 'js'];
      const answer = (status: number, body = '') => {
        log.push(`${req.url} ${cookie} ${status}`.replace(/ +/g, ' '));
        res.writeHead(status, text ? { etag: `W/${etagOf(text)}` } : {});
        res.end(body);
      };
      if (text === undefined) return answer(401);
      if (drop) {
        res.writeHead(200, { etag: `W/${etagOf(text)}`, 'content-length': text.length });
        res.write(text.slice(0, text.length / 2));
        setTimeout(() => res.destroy(), 20);
        return;
      }
      if (req.headers['if-none-match'] === `W/${etagOf(text)}`) return answer(304);
      answer(200, text);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  test.afterEach(() => void server.close());

  /** Each adapter's fetcher, for a browser signed in with `cookie`. */
  const adapters: Record<string, (cookie: string) => Promise<FetchText>> = {
    playwright: async (cookie) => {
      const context = await request.newContext(cookie ? { extraHTTPHeaders: { cookie } } : {});
      return contextFetcher({ request: context } as unknown as Parameters<typeof contextFetcher>[0]);
    },
    chrome: async (cookie) => {
      const [name, value] = cookie.split('=');
      const cookies = async () => (cookie ? [{ name, value, domain: '127.0.0.1' }] : []);
      const page = { browserContext: () => ({ cookies }) };
      return pageFetcher(page as unknown as Parameters<typeof pageFetcher>[0]);
    },
  };

  for (const [name, fetcher] of Object.entries(adapters)) {
    test(`${name}: revalidates, and recovers from a dropped connection`, async () => {
      const files = new FileCache();
      const js = builds['']!.js;
      const look = async () => lookUp(js, await fetcher(''), files, `${origin}/app.js`);
      drop = true;
      expect(await look()).toContain('could not load its source map');
      drop = false;
      expect(await look()).toBe('onBuy:1');
      log.length = 0;
      expect(await look()).toBe('onBuy:1');
      expect(log.sort()).toEqual(['/app.js 304', '/app.js.map 304']);
      builds[''] = await onCheckout();
      expect(await lookUp(builds['']!.js, await fetcher(''), files, `${origin}/app.js`)).toBe('onCheckout:1');
    });

    test(`${name}: another sign-in never gets a copy its server didn't agree to`, async () => {
      const files = new FileCache();
      builds = { 'user=a': await onBuy(), 'user=b': await onCheckout() };
      const as = async (cookie: string) =>
        lookUp(builds[cookie]?.js ?? 'function a(', await fetcher(cookie), files, `${origin}/app.js`);
      expect(await as('user=a')).toBe('onBuy:1');
      expect(await as('user=b')).toBe('onCheckout:1');
      expect(await as('user=a')).toBe('onBuy:1');
      expect(await as('')).toContain('HTTP 401');
    });
  }
});

test('lookups agree with trace-mapping, in and out of column order', () => {
  // Enough segments to need several saved cursors, over lines of very different lengths.
  let seed = 1;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const gen = new GenMapping();
  const lengths = [3000, 0, 0, 1, 5000, 2, ...Array.from({ length: 1500 }, () => random(4))];
  for (const [line, n] of lengths.entries()) {
    for (let i = 0; i < n; i++) {
      const generated = { line: line + 1, column: i * 3 + random(3) };
      const original = { line: 1 + random(500), column: random(80) };
      addMapping(gen, { generated, source: `s${random(4)}.js`, original, name: `n${random(9)}` });
    }
  }
  const encoded = toEncodedMap(gen);
  const ours = SourceMap.parse(JSON.stringify(encoded)) as SourceMap;
  const theirs = new TraceMap(encoded as ConstructorParameters<typeof TraceMap>[0]);
  for (let i = 0; i < 5000; i++) {
    const line = i % 2 ? [0, 4][random(2)]! : random(lengths.length);
    const column = random(lengths[line]! * 3 + 2);
    const { source, line: l, column: c, name } = originalPositionFor(theirs, { line: line + 1, column });
    const expected = source === null ? undefined : { source, line: l - 1, column: c, name };
    expect(ours.originalPositionFor(line, column)).toEqual(expected);
  }

  // One line whose columns go 10, 4, 20: lookups are by column, whatever the order.
  const jumbled = SourceMap.parse(
    JSON.stringify({ version: 3, sources: ['a'], names: [], mappings: 'UAAA,NACA,gBACA' }),
  ) as SourceMap;
  expect([3, 4, 10, 20].map((c) => jumbled.originalPositionFor(0, c)?.line)).toEqual([undefined, 1, 0, 2]);
});
