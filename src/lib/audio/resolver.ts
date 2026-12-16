import { FRESH_MARGIN_MS, MAX_BATCH, PREFETCH_DELAY_MS, RETRY_DELAY_MS } from './config';
import type { FetchLike, Preview } from '../preview-provider';

export type { Preview };

export class PreviewError extends Error {
  constructor(
    message: string,
    readonly kind: 'missing' | 'network',
  ) {
    super(message);
    this.name = 'PreviewError';
  }
}

/** Shown when a preview could not be fetched (twice): the track may well have one. */
const RETRY_MESSAGE = 'Could not load this preview. Try again.';

export interface ResolverOptions {
  fetch?: FetchLike;
  now?: () => number;
  endpoint?: string;
  prefetchDelayMs?: number;
  freshMarginMs?: number;
  /** Wait before the one retry of a failed lookup in `get` (default 600 ms; 0 = at once). */
  retryDelayMs?: number;
}

interface Waiter {
  resolve: (p: Preview | null) => void;
  reject: (e: unknown) => void;
}

/**
 * The public `/api/previews` plays only tracks in the content. The admin panel also plays Deezer
 * search hits, so its pages ask `/api/admin/previews`, which sits behind the Access check.
 */
export function defaultEndpoint(
  pathname: string | undefined = globalThis.location?.pathname,
): string {
  return pathname === '/admin' || pathname?.startsWith('/admin/')
    ? '/api/admin/previews'
    : '/api/previews';
}

/**
 * Client side of `/api/previews`: a cache of resolved URLs plus request batching.
 *
 *  - `get(id)` resolves one entry now (joining any queued ids into the same request).
 *  - `prefetch(ids)` queues ids; everything queued within `prefetchDelayMs` goes out as one request
 *    (max 10 ids, the API's limit), so several islands mounting together cost a single call.
 *  - Entries with less than `freshMarginMs` left are treated as expired and re-resolved.
 */
export function createResolver(opts: ResolverOptions = {}) {
  const doFetch: FetchLike = opts.fetch ?? ((i, init) => fetch(i, init));
  const now = opts.now ?? Date.now;
  const endpoint = opts.endpoint ?? defaultEndpoint();
  const delay = opts.prefetchDelayMs ?? PREFETCH_DELAY_MS;
  const margin = opts.freshMarginMs ?? FRESH_MARGIN_MS;
  const retryDelay = opts.retryDelayMs ?? RETRY_DELAY_MS;

  const cache = new Map<string, Preview>();
  const inflight = new Map<string, Promise<Preview | null>>();
  const waiters = new Map<string, Waiter>();
  /** Ids queued but not yet sent. */
  const unsent = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const fresh = (p: Preview | undefined): p is Preview => !!p && p.expiresAt - now() > margin;

  async function send(ids: string[]) {
    try {
      const res = await doFetch(`${endpoint}?ids=${encodeURIComponent(ids.join(','))}`);
      if (!res.ok) throw new PreviewError(`Preview lookup failed (HTTP ${res.status})`, 'network');
      const body = (await res.json()) as { previews?: Record<string, Preview> };
      for (const id of ids) {
        const p = body.previews?.[id];
        if (p) cache.set(id, p);
        const w = waiters.get(id);
        waiters.delete(id);
        w?.resolve(p ?? null);
      }
    } catch (e) {
      const err =
        e instanceof PreviewError ? e : new PreviewError('Preview lookup failed', 'network');
      for (const id of ids) {
        const w = waiters.get(id);
        waiters.delete(id);
        w?.reject(err);
      }
    }
  }

  function flush() {
    timer = undefined;
    // Only ids not sent yet: `waiters` keeps an id until its response arrives, so a second flush
    // in the same tick (or while a request is in flight) must not send it again.
    const ids = [...unsent];
    unsent.clear();
    for (let i = 0; i < ids.length; i += MAX_BATCH) void send(ids.slice(i, i + MAX_BATCH));
  }

  function schedule(ms: number) {
    if (ms <= 0) {
      if (timer) clearTimeout(timer);
      timer = undefined;
      queueMicrotask(flush);
    } else if (!timer) {
      timer = setTimeout(flush, ms);
    }
  }

  function enqueue(id: string, ms: number): Promise<Preview | null> {
    const existing = inflight.get(id);
    if (existing) {
      if (ms <= 0) schedule(0); // someone now wants it right away
      return existing;
    }
    const p = new Promise<Preview | null>((resolve, reject) =>
      waiters.set(id, { resolve, reject }),
    );
    unsent.add(id);
    const clear = () => inflight.delete(id);
    p.then(clear, clear);
    inflight.set(id, p);
    schedule(ms);
    return p;
  }

  return {
    /** Fresh preview for `id`. Throws {@link PreviewError} if the API has none or is unreachable. */
    async get(id: string, o: { force?: boolean } = {}): Promise<Preview> {
      const hit = cache.get(id);
      if (!o.force && fresh(hit)) return hit;
      cache.delete(id);
      // The API reports a provider hiccup (Deezer rate limit, a 5xx, a timeout) as "no preview",
      // and a flaky connection as a failed lookup. Neither says the track has none, so ask once
      // more after a short wait before giving up.
      let failure: PreviewError | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0 && retryDelay > 0) await new Promise((r) => setTimeout(r, retryDelay));
        try {
          const p = await enqueue(id, 0);
          if (p) return p;
          failure = new PreviewError(RETRY_MESSAGE, 'missing');
        } catch (e) {
          failure = e instanceof PreviewError ? e : new PreviewError(RETRY_MESSAGE, 'network');
        }
      }
      throw failure;
    },
    /** Warm the cache for tracks that are about to be playable. Never throws. */
    prefetch(ids: string[]): void {
      for (const id of ids) {
        if (fresh(cache.get(id))) continue;
        enqueue(id, delay).catch(() => undefined);
      }
    },
    peek(id: string): Preview | undefined {
      const p = cache.get(id);
      return fresh(p) ? p : undefined;
    },
    isFresh: (p: Preview) => fresh(p),
  };
}

export type Resolver = ReturnType<typeof createResolver>;
