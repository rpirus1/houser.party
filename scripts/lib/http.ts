/**
 * Polite HTTP for the data-pipeline scripts: a sliding-window throttle, 429/quota backoff and a
 * disk cache. Everything with a side effect (clock, sleep, fetch, filesystem) is injectable so the
 * tests run instantly against mocks.
 *
 * CLAUDE.md: Deezer allows <= 50 req / 5 s. We default to 40 / 5 s to leave headroom.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_USER_AGENT, type FetchLike } from '../../src/lib/preview-provider.ts';

export type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------------ throttle

export interface Throttle {
  /** Resolves when one more request may be sent. Callers are served in order. */
  acquire(): Promise<void>;
}

export interface ThrottleOptions {
  /** Max requests per window. Default 40 (Deezer's limit is 50 / 5 s). */
  max?: number;
  /** Window length in ms. Default 5000. */
  windowMs?: number;
  now?: () => number;
  sleep?: Sleep;
}

/** Sliding window: never more than `max` acquisitions in any `windowMs` span. */
export function createThrottle(opts: ThrottleOptions = {}): Throttle {
  const max = opts.max ?? 40;
  const windowMs = opts.windowMs ?? 5000;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? realSleep;
  if (max < 1) throw new Error('throttle max must be >= 1');
  const stamps: number[] = [];
  let chain: Promise<unknown> = Promise.resolve();

  async function take(): Promise<void> {
    for (;;) {
      const t = now();
      while (stamps.length > 0 && (stamps[0] as number) <= t - windowMs) stamps.shift();
      if (stamps.length < max) {
        stamps.push(t);
        return;
      }
      await sleep((stamps[0] as number) + windowMs - t);
    }
  }

  return {
    acquire() {
      const next = chain.then(take);
      chain = next.catch(() => undefined);
      return next;
    },
  };
}

// ---------------------------------------------------------------- disk cache

export interface JsonCache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

/** One JSON file per key under `dir` (`.cache/deezer/`). Entries older than `ttlMs` are ignored. */
export function createDiskCache(
  dir: string,
  opts: { ttlMs?: number; now?: () => number } = {},
): JsonCache {
  const ttlMs = opts.ttlMs ?? 7 * 24 * 60 * 60 * 1000;
  const now = opts.now ?? Date.now;
  const file = (key: string) =>
    path.join(dir, `${createHash('sha1').update(key).digest('hex')}.json`);
  return {
    async get(key) {
      const f = file(key);
      try {
        const { mtimeMs } = await stat(f);
        if (now() - mtimeMs > ttlMs) return undefined;
        return JSON.parse(await readFile(f, 'utf8')) as unknown;
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      await mkdir(dir, { recursive: true });
      await writeFile(file(key), JSON.stringify(value));
    },
  };
}

// ------------------------------------------------------------- Deezer client

const API = 'https://api.deezer.com';

export interface DeezerClientOptions {
  fetch?: FetchLike;
  userAgent?: string;
  throttle?: Throttle;
  cache?: JsonCache;
  sleep?: Sleep;
  /** Retries after a 429 / 5xx / quota error. Default 5. */
  maxRetries?: number;
  /** First backoff in ms; doubles each retry (a `Retry-After` header wins). Default 1000. */
  baseDelayMs?: number;
  /** Called on every real (non-cached) network attempt; used for the run summary. */
  onRequest?: () => void;
}

export interface DeezerClient {
  /**
   * GET `path` (e.g. `/artist/1/top?limit=50`) and return the parsed JSON, or `null` when Deezer
   * says there is no such object (error code 800). Other API errors throw.
   */
  get(path: string): Promise<unknown>;
}

interface ErrorBody {
  error?: { code?: number; message?: string };
}

/** Deezer signals quota exhaustion with HTTP 200 and `{"error":{"code":4}}`. */
const QUOTA_CODE = 4;
const NOT_FOUND_CODE = 800;

export function createDeezerClient(opts: DeezerClientOptions = {}): DeezerClient {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const throttle = opts.throttle ?? createThrottle();
  const sleep = opts.sleep ?? realSleep;
  const maxRetries = opts.maxRetries ?? 5;
  const baseDelayMs = opts.baseDelayMs ?? 1000;
  const headers = {
    'User-Agent': opts.userAgent ?? DEFAULT_USER_AGENT,
    Accept: 'application/json',
  };

  async function backoff(attempt: number, retryAfter: string | null): Promise<void> {
    const seconds = retryAfter !== null ? Number(retryAfter) : NaN;
    const wait =
      Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : baseDelayMs * 2 ** attempt;
    await sleep(wait);
  }

  return {
    async get(pathAndQuery) {
      const cached = await opts.cache?.get(pathAndQuery);
      if (cached !== undefined) return cached;

      for (let attempt = 0; ; attempt++) {
        await throttle.acquire();
        opts.onRequest?.();
        const res = await doFetch(API + pathAndQuery, { headers });
        const retryable = res.status === 429 || res.status >= 500;
        if (retryable) {
          if (attempt >= maxRetries) throw new Error(`Deezer ${res.status} for ${pathAndQuery}`);
          await backoff(attempt, res.headers.get('Retry-After'));
          continue;
        }
        if (!res.ok) throw new Error(`Deezer ${res.status} for ${pathAndQuery}`);

        const body = (await res.json()) as unknown;
        const err = (body as ErrorBody | null)?.error;
        if (err) {
          if (err.code === NOT_FOUND_CODE) return null;
          if (err.code === QUOTA_CODE && attempt < maxRetries) {
            await backoff(attempt, null);
            continue;
          }
          throw new Error(
            `Deezer error ${err.code ?? '?'} for ${pathAndQuery}: ${err.message ?? ''}`,
          );
        }
        await opts.cache?.set(pathAndQuery, body);
        return body;
      }
    },
  };
}
