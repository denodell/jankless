// The scripts and source maps already downloaded and read, kept for the life of the process. A
// test run measures the same app over and over, and a new NameResolver is made each time.
//
// A kept file is never used on trust. Its URL can serve a new build at any moment, and a script
// can stay the same when its map changes (adding a comment moves every line), so the server is
// asked about each file every time, with the ETag it gave (If-None-Match), and with the cookies
// of the page being measured. Only its "not modified" answer lets the kept copy be used. That
// answer is taken at its word, for a weak ETag too, as a browser's cache would take it. A file that
// came without an ETag is downloaded in full each time.
import type { FetchedText, FetchText } from './resolve.js';

/**
 * How much text is kept, in characters: enough for the largest script and map that are mapped.
 * What's made from a file takes about as much memory as its text (twice that for a script with
 * characters outside Latin-1).
 */
const MAX_KEPT = 100 * 1024 * 1024;

/**
 * How long a URL that timed out is left alone. Each timeout holds up a test for ten seconds, and
 * a server that has just hung will probably hang again for the next test.
 */
const TIMEOUT_MEMORY_MS = 60_000;

/** What each kept file counts for on top of its text, so that small ones can't pile up unseen. */
const ENTRY_SIZE = 1024;

/** What was made from a file, and how many characters of text that holds on to. */
export interface ReadFile<T> {
  value: T;
  size: number;
  /** False for something that should be downloaded again next time. */
  keep: boolean;
}

interface KeptFile {
  value: unknown;
  size: number;
  etag: string;
  sourceMapHeader: string | undefined;
}

export class FileCache {
  /** Least recently used first. */
  private readonly kept = new Map<string, KeptFile>();
  private readonly timedOut = new Map<string, { until: number; err: unknown }>();
  private size = 0;

  constructor(
    private readonly limit = MAX_KEPT,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * What `read` made of the file, from the kept copy if the server says it's still current.
   * Rejects as `fetchText` does, and at once for a URL that timed out in the last minute.
   */
  async load<T>(url: string, fetchText: FetchText, read: (file: FetchedText) => ReadFile<T>): Promise<T> {
    const failed = this.timedOut.get(url);
    if (failed && this.now() < failed.until) throw failed.err;
    this.timedOut.delete(url);

    const old = this.kept.get(url);
    let file: FetchedText;
    try {
      file = await fetchText(url, old?.etag);
      // The script is the same, but its header names another map: a header isn't part of the ETag.
      const moved = file.sourceMapHeader !== undefined && file.sourceMapHeader !== old?.sourceMapHeader;
      if (file.notModified && moved) file = await fetchText(url);
    } catch (err) {
      // Only a timeout: any other failure is quick, and may be gone by the next test.
      if ((err as Error | undefined)?.name === 'TimeoutError')
        this.timedOut.set(url, { until: this.now() + TIMEOUT_MEMORY_MS, err });
      throw err;
    }
    if (file.notModified) {
      if (!old) throw new Error(`not modified, but no copy of ${url} was kept`);
      this.keep(url, old);
      return old.value as T;
    }
    this.drop(url);
    const { value, size, keep } = read(file);
    if (file.etag && keep)
      this.keep(url, {
        value,
        size: size + ENTRY_SIZE,
        etag: file.etag,
        sourceMapHeader: file.sourceMapHeader,
      });
    return value;
  }

  /** Keeps a file as the most recently used, and drops the least recently used ones past the limit. */
  private keep(url: string, file: KeptFile): void {
    this.drop(url);
    this.kept.set(url, file);
    this.size += file.size;
    for (const oldest of this.kept.keys()) {
      if (this.size <= this.limit) break;
      this.drop(oldest);
    }
  }

  private drop(url: string): void {
    this.size -= this.kept.get(url)?.size ?? 0;
    this.kept.delete(url);
  }
}
