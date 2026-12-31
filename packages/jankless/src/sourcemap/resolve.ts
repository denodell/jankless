// Turns minified function names from the CPU profile back into the names in your source,
// using the page's source maps. A profile gives each function's position in the bundle (V8
// points at the "(" of its parameter list), so the minified name is the identifier just before
// it, and the source map says what that identifier was called originally.
import type { TopScript } from '../types.js';
import { FileCache, type ReadFile } from './files.js';
import { SourceMap } from './sourcemap.js';

/** A function as the profile saw it. Line and column are 1-based. */
export interface GeneratedFrame {
  fn: string;
  url: string;
  line: number;
  column: number;
}

/** Where the function is in your source. Line and column are 1-based. */
export interface ResolvedFrame {
  name?: string;
  source: string;
  line: number;
  column: number;
}

export interface FetchedText {
  text: string;
  /** The SourceMap (or X-SourceMap) response header, if any. */
  sourceMapHeader?: string;
  /** The ETag response header, if any, exactly as sent. Without one, the file is fetched in full each time. */
  etag?: string;
  /** The server answered 304 to the ETag it was sent: the copy with that ETag is current. `text` is ignored. */
  notModified?: boolean;
}

/**
 * Fetches a script or source map. With `etag`, from an earlier fetch of the same URL, it can ask
 * the server with `If-None-Match` and return `notModified` on a 304. A fetcher may ignore `etag`
 * and always return the text. It should reject on any other failure, and with an error named
 * `TimeoutError` when it gave up waiting.
 */
export type FetchText = (url: string, etag?: string) => Promise<FetchedText>;

/** Scripts and maps longer than this (in characters) aren't mapped; a large app's map is a few MB. */
const MAX_SCRIPT_BYTES = 30 * 1024 * 1024;
const MAX_MAP_BYTES = 60 * 1024 * 1024;

interface Script {
  lines: string[];
  /** Its map, or where to fetch it. */
  map: SourceMap | { url: string };
}

type MappedScript = Script & { map: SourceMap };

/** Shared by every resolver, so that each test doesn't download and decode the same files. */
const sharedFiles = new FileCache();

/** A lookup that's taken this long, on a link that has been quick, is waiting for a server that has hung. */
const STUCK_MS = 3000;
/** Characters per millisecond: a link this fast can carry several scripts and maps at once. */
const QUICK_LINK = 1000;

const RESERVED = new Set([
  'function',
  'async',
  'return',
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'new',
  'typeof',
  'await',
]);

/** The minified name at a V8 function position, or null for an anonymous function. */
export function generatedName(lineText: string, column0: number): { name: string; column: number } | null {
  let i = column0 - 1;
  while (i >= 0 && /\s/.test(lineText[i]!)) i--;
  let end = i + 1;
  while (i >= 0 && /[\w$]/.test(lineText[i]!)) i--;
  let start = i + 1;
  let name = lineText.slice(start, end);
  if (name && !RESERVED.has(name) && !/^\d/.test(name)) return { name, column: start };
  // `x = function(`, `x = async (`, `x: (`: an anonymous function assigned to a name.
  const before = lineText.slice(Math.max(0, start - 120), start);
  const m = /([\w$]+)\s*[:=]\s*(?:async\s*)?$/.exec(before);
  if (!m) return null;
  end = Math.max(0, start - 120) + m.index + m[1]!.length;
  start = end - m[1]!.length;
  name = m[1]!;
  return RESERVED.has(name) ? null : { name, column: start };
}

function sourceMappingUrl(text: string): string | null {
  const tail = text.slice(-2000);
  const all = [...tail.matchAll(/\/[/*][#@]\s*sourceMappingURL=([^\s*'"]+)/g)];
  return all.length ? all[all.length - 1]![1]! : null;
}

function decodeDataUrl(url: string): string | null {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url);
  if (!m) return null;
  try {
    return m[1] ? Buffer.from(m[2]!, 'base64').toString('utf8') : decodeURIComponent(m[2]!);
  } catch {
    return null;
  }
}

/** A script's lines and its map, or why it can't be mapped. */
function readScript(url: string, script: FetchedText): ReadFile<Script | string> {
  const unusable = (why: string) => ({ value: why, size: 0, keep: true });
  if (script.text.length > MAX_SCRIPT_BYTES) return unusable('the script is too large to map');
  const ref = script.sourceMapHeader ?? sourceMappingUrl(script.text);
  if (!ref) return unusable('it has no sourceMappingURL');
  const size = script.text.length;
  const lines = script.text.split('\n');
  if (!ref.startsWith('data:'))
    return { value: { lines, map: { url: new URL(ref, url).href } }, size, keep: true };
  const json = decodeDataUrl(ref);
  if (json === null) return unusable('its inline source map could not be decoded');
  const map = readMap(json, url);
  if (typeof map === 'string') return unusable(map);
  return { value: { lines, map }, size: size + json.length, keep: true };
}

function readMap(json: string, url: string): SourceMap | string {
  if (json.length > MAX_MAP_BYTES) return 'its source map is too large';
  return SourceMap.parse(json, url);
}

/**
 * The top scripts with original names and files where the page's source maps have them. A
 * resolved script keeps its minified name and bundle in `generated`.
 */
export async function resolveScripts(scripts: TopScript[], resolver: NameResolver): Promise<TopScript[]> {
  return Promise.all(
    scripts.map(async (s) => {
      const r = await resolver.resolveAt(s.source, s.charPosition ?? -1).catch(() => null);
      if (!r) return s;
      return {
        ...s,
        fn: r.name ?? s.fn,
        source: r.source,
        line: r.line,
        generated: { fn: s.fn, source: s.source },
      };
    }),
  );
}

export class NameResolver {
  private readonly scripts = new Map<string, Promise<MappedScript | string>>();
  private readonly fetchText: FetchText;
  /** The fastest download so far, in characters per millisecond. 0 before the first. */
  private linkSpeed = 0;
  private stuck = false;

  constructor(
    fetchText: FetchText,
    private readonly files = sharedFiles,
  ) {
    this.fetchText = async (url, etag) => {
      const start = performance.now();
      const file = await fetchText(url, etag);
      if (!file.notModified) {
        const ms = Math.max(1, performance.now() - start);
        this.linkSpeed = Math.max(this.linkSpeed, file.text.length / ms);
      }
      return file;
    };
  }

  /**
   * Waits for a lookup, before the next one starts. Lookups take turns because each download has
   * a time limit, and several sharing a slow link could all miss it. When a server has hung, though,
   * taking turns would wait out that limit for every script, so from then on nothing waits.
   */
  async inTurn(lookup: Promise<unknown>): Promise<void> {
    if (this.stuck) return;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<true>((r) => (timer = setTimeout(r, STUCK_MS, true)));
    const isLate = await Promise.race([lookup.then(() => false), late]);
    clearTimeout(timer);
    if (!isLate) return;
    // A slow link looks the same, until something has been downloaded to tell how fast it is.
    if (this.linkSpeed < QUICK_LINK) await lookup;
    this.stuck = this.linkSpeed === 0 || this.linkSpeed >= QUICK_LINK;
  }

  /** Why each script's map couldn't be used, for the result's notes. */
  async failures(): Promise<string[]> {
    const out: string[] = [];
    for (const [url, p] of this.scripts) {
      const s = await p;
      if (typeof s === 'string') out.push(`${url}: ${s}`);
    }
    return out;
  }

  private load(url: string): Promise<MappedScript | string> {
    let p = this.scripts.get(url);
    if (!p) {
      p = this.loadScript(url).catch(
        (err: unknown) => `could not load its source map (${String(err).slice(0, 120)})`,
      );
      this.scripts.set(url, p);
    }
    return p;
  }

  private async loadScript(url: string): Promise<MappedScript | string> {
    const script = await this.files.load(url, this.fetchText, (file) => readScript(url, file));
    if (typeof script === 'string') return script;
    if (!('url' in script.map)) return { lines: script.lines, map: script.map };
    const map = await this.loadMap(script.map.url);
    return typeof map === 'string' ? map : { lines: script.lines, map };
  }

  private loadMap(url: string): Promise<SourceMap | string> {
    return this.files.load(url, this.fetchText, ({ text }) => {
      const value = readMap(text, url);
      // One that can't be read may have been cut short, so it's fetched again next time.
      return { value, size: text.length, keep: typeof value !== 'string' };
    });
  }

  /**
   * Resolves a function given as a character offset into its script (as Long Animation Frames
   * reports it) to its original name and position, or null if it can't be.
   */
  async resolveAt(url: string, charPosition: number): Promise<ResolvedFrame | null> {
    if (charPosition < 0 || !/^(https?|file|data):/.test(url)) return null;
    const script = await this.load(url);
    if (typeof script === 'string') return null;
    let offset = charPosition;
    for (let i = 0; i < script.lines.length; i++) {
      const length = script.lines[i]!.length + 1; // the newline that split() removed
      if (offset < length) return this.resolve({ url, fn: '', line: i + 1, column: offset + 1 });
      offset -= length;
    }
    return null;
  }

  /** Resolves a profiled function to its original name and position, or null if it can't be. */
  async resolve(frame: GeneratedFrame): Promise<ResolvedFrame | null> {
    if (!frame.url || !/^(https?|file|data):/.test(frame.url) || frame.line < 1) return null;
    const script = await this.load(frame.url);
    if (typeof script === 'string') return null;
    const line0 = frame.line - 1;
    const column0 = Math.max(0, frame.column - 1);
    const text = script.lines[line0] ?? '';
    const ident = generatedName(text, column0);
    const at = ident ? ident.column : column0;
    const original = script.map.originalPositionFor(line0, at);
    if (!original) return null;

    // The original name: from the map's names at the identifier, else read it from the source.
    let name: string | undefined;
    if (ident) {
      const seg = script.map
        .segmentsNear(line0, ident.column)
        .find((s) => s.column === ident.column && s.name !== undefined);
      if (seg) name = script.map.names[seg.name!];
      if (!name) {
        const sourceIndex = script.map.sources.indexOf(original.source);
        const content = sourceIndex >= 0 ? script.map.sourcesContent[sourceIndex] : null;
        const originalLine = content?.split('\n')[original.line];
        const m = originalLine ? /^[\w$]+/.exec(originalLine.slice(original.column)) : null;
        if (m && !RESERVED.has(m[0])) name = m[0];
      }
    }
    return {
      ...(name ? { name } : {}),
      source: original.source,
      line: original.line + 1,
      column: original.column + 1,
    };
  }
}
