import { decodeSegment } from './vlq.js';

/** One mapping: a generated column mapped to an original position (all 0-based). */
export interface Segment {
  column: number;
  source?: number;
  line?: number;
  originalColumn?: number;
  name?: number;
}

export interface OriginalPosition {
  source: string;
  /** 0-based. */
  line: number;
  /** 0-based. */
  column: number;
  name?: string;
}

interface RawMap {
  version?: unknown;
  sources?: unknown;
  sourcesContent?: unknown;
  names?: unknown;
  mappings?: unknown;
  sourceRoot?: unknown;
  sections?: unknown;
}

/**
 * A place in `mappings`, with the totals up to there. Every number in a segment is a change from
 * the one before it, so decoding can only start where the totals are known.
 */
interface Cursor {
  at: number;
  /** The generated line and column. */
  line: number;
  column: number;
  source: number;
  originalLine: number;
  originalColumn: number;
  name: number;
}

/** How many segments apart the saved cursors are: a lookup decodes at most about two of these. */
const MARK_EVERY = 1024;

const COMMA = 44;
const SEMICOLON = 59;

/**
 * A parsed source map v3 (not index maps with `sections`). A large bundle's map has millions of
 * segments, and only a handful are ever looked up, so they're never all kept as objects. The
 * mappings are read once, as far as a lookup needs, to save a cursor every so often, and a lookup
 * decodes the few segments after the nearest one.
 */
export class SourceMap {
  readonly sources: string[];
  readonly sourcesContent: (string | null)[];
  readonly names: string[];
  /** Saved cursors, in order. The first is the start of the mappings. */
  private readonly marks: Cursor[] = [];
  /** How far the mappings have been read. */
  private readonly next: Cursor = {
    at: 0,
    line: 0,
    column: 0,
    source: 0,
    originalLine: 0,
    originalColumn: 0,
    name: 0,
  };
  private reads = 0;
  /** The last segment's numbers. */
  private readonly fields: number[] = [];
  /** Lines whose segments aren't in column order, which the format allows. */
  private readonly unsorted = new Set<number>();

  private constructor(
    private readonly mappings: string,
    sources: string[],
    sourcesContent: (string | null)[],
    names: string[],
  ) {
    this.sources = sources;
    this.sourcesContent = sourcesContent;
    this.names = names;
  }

  /** Parses map JSON, or returns a reason it can't be used. */
  static parse(json: string, mapUrl?: string): SourceMap | string {
    let raw: RawMap;
    try {
      raw = JSON.parse(json.replace(/^\)\]\}'[^\n]*\n/, '')) as RawMap; // optional XSSI prefix
    } catch (err) {
      return `the source map isn't valid JSON (${String(err).slice(0, 80)})`;
    }
    if (raw.sections) return 'index source maps (with sections) are not supported';
    if (raw.version !== 3) return `source map version ${String(raw.version)} is not supported`;
    if (typeof raw.mappings !== 'string' || !Array.isArray(raw.sources))
      return 'the source map has no mappings or sources';
    const root = typeof raw.sourceRoot === 'string' ? raw.sourceRoot : '';
    const sources = (raw.sources as unknown[]).map((s) => resolveSource(String(s ?? ''), root, mapUrl));
    const content = Array.isArray(raw.sourcesContent)
      ? (raw.sourcesContent as unknown[]).map((c) => (typeof c === 'string' ? c : null))
      : [];
    const names = Array.isArray(raw.names) ? (raw.names as unknown[]).map((n) => String(n)) : [];
    return new SourceMap(raw.mappings, sources, content, names);
  }

  /**
   * Reads the segment at the cursor and moves the cursor to the separator after it. Returns how
   * many numbers it had: 0 for an empty or malformed one, which changes nothing.
   */
  private read(c: Cursor): number {
    let end = c.at;
    for (; end < this.mappings.length; end++) {
      const code = this.mappings.charCodeAt(end);
      if (code === COMMA || code === SEMICOLON) break;
    }
    const v = decodeSegment(this.mappings, c.at, end, this.fields);
    c.at = end;
    if (!v || v.length === 0) return 0;
    c.column += v[0]!;
    if (v.length >= 4) {
      c.source += v[1]!;
      c.originalLine += v[2]!;
      c.originalColumn += v[3]!;
      if (v.length >= 5) c.name += v[4]!;
    }
    return v.length;
  }

  /** Moves the cursor past a separator. Columns start again on each generated line. */
  private skipSeparator(c: Cursor): void {
    if (this.mappings.charCodeAt(c.at) === SEMICOLON) {
      c.line++;
      c.column = 0;
    }
    c.at++;
  }

  /** Reads to the end of a generated line, saving cursors on the way. */
  private readThrough(line: number): void {
    const c = this.next;
    while (c.line <= line && c.at < this.mappings.length) {
      if (this.reads++ % MARK_EVERY === 0) this.marks.push({ ...c });
      const before = c.column;
      if (this.read(c) && c.column < before) this.unsorted.add(c.line);
      this.skipSeparator(c);
    }
  }

  /**
   * The segments on a generated line (0-based) that decide what's at `column`: every one at that
   * column and the one before it, and usually some earlier ones. In column order.
   */
  segmentsNear(line: number, column: number): Segment[] {
    this.readThrough(line);
    const sorted = !this.unsorted.has(line);
    // The last saved cursor before the column, or before the line when it's out of order.
    let i = this.marks.length - 1;
    for (; i > 0; i--) {
      const m = this.marks[i]!;
      if (m.line < line || (sorted && m.line === line && m.column < column)) break;
    }
    // The segment just before a cursor can be the one that covers the column, so start one earlier.
    const from = this.marks[Math.max(0, i - 1)];
    if (!from) return [];
    const c = { ...from };
    const out: Segment[] = [];
    while (c.line <= line && c.at < this.mappings.length) {
      const fields = this.read(c);
      if (fields && c.line === line) {
        if (sorted && c.column > column) break;
        out.push({
          column: c.column,
          ...(fields >= 4
            ? { source: c.source, line: c.originalLine, originalColumn: c.originalColumn }
            : {}),
          ...(fields >= 5 ? { name: c.name } : {}),
        });
      }
      this.skipSeparator(c);
    }
    return sorted ? out : out.sort((a, b) => a.column - b.column);
  }

  /** The segment covering a generated position (the last one at or before the column). */
  private segmentAt(line: number, column: number): Segment | undefined {
    return this.segmentsNear(line, column)
      .filter((s) => s.column <= column)
      .pop();
  }

  /** The original position of a generated one, or undefined when it isn't mapped. */
  originalPositionFor(line: number, column: number): OriginalPosition | undefined {
    const seg = this.segmentAt(line, column);
    if (!seg || seg.source === undefined) return undefined;
    return {
      source: this.sources[seg.source] ?? '',
      line: seg.line!,
      column: seg.originalColumn!,
      ...(seg.name !== undefined && this.names[seg.name] !== undefined ? { name: this.names[seg.name] } : {}),
    };
  }
}

function resolveSource(source: string, root: string, mapUrl?: string): string {
  const joined = root ? root.replace(/\/?$/, '/') + source : source;
  if (!mapUrl) return joined;
  try {
    return new URL(joined, mapUrl).href;
  } catch {
    return joined;
  }
}
