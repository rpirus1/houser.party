/**
 * Preview resolution (D12, PLAN C1/C15).
 *
 * All 30 s preview access goes through `PreviewProvider`. Deezer is primary, the iTunes Search API
 * is the fallback. Audio bytes are never fetched here: we only resolve URLs, and the browser plays
 * them straight from the provider's CDN.
 *
 * This module is I/O-free except for the cache helpers at the bottom; the providers take `fetch`
 * as a parameter so everything is unit-testable with a mocked fetch.
 */

export type PreviewSource = 'deezer' | 'itunes';

export interface Preview {
  /** Direct URL of the 30 s preview on the provider's CDN. */
  url: string;
  /** Epoch ms after which `url` stops working (Deezer: read from the signed URL; iTunes: nominal). */
  expiresAt: number;
  /** Preview length in seconds. Both providers serve 30 s clips. */
  duration: number;
  source: PreviewSource;
  /** Page for the track at the provider. Required next to iTunes previews (Apple Music link, D12). */
  link?: string;
}

export interface PreviewProvider {
  readonly name: PreviewSource;
  /** Resolve provider-native ids. Ids that have no preview are simply absent from the map. */
  resolve(ids: string[]): Promise<Map<string, Preview>>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Preview clip length for both providers. */
export const PREVIEW_SECONDS = 30;
/** Max entries in one `/api/previews` call (PLAN C15: 1 request per game or compare page). */
export const MAX_IDS = 10;
/** Max ids in one `a|b` fallback chain. Content keys have at most two (Deezer, then iTunes). */
export const MAX_CANDIDATES = 2;
/** Upper bound for how long we cache a resolved preview. */
export const MAX_CACHE_TTL_S = 600;
/** Never serve or cache a URL with less than this left (3 min), so a client can start a track and play its 30 s. */
export const EXPIRY_MARGIN_S = 180;

export const DEFAULT_USER_AGENT = 'Houser/0.1 (+https://houser.party)';

// ---------------------------------------------------------------- id parsing

export type ProviderPrefix = 'dz' | 'it';

export interface ParsedId {
  provider: ProviderPrefix;
  id: string;
}

/**
 * One requested entry. `key` is what the client sent and what the response is keyed by.
 * `candidates` are tried in order, so `dz:1|it:2` means "Deezer track 1, else iTunes track 2".
 */
export interface PreviewRequest {
  key: string;
  candidates: ParsedId[];
}

export type ParseResult = { ok: true; entries: PreviewRequest[] } | { ok: false; error: string };

const ID_RE = /^(dz|it):(\d{1,15})$/;

export function parseId(raw: string): ParsedId | null {
  const m = ID_RE.exec(raw.trim());
  return m ? { provider: m[1] as ProviderPrefix, id: m[2] as string } : null;
}

/** Cache key of one provider id, e.g. `dz:3135556`. */
export function cacheKey(p: ParsedId): string {
  return `${p.provider}:${p.id}`;
}

/** Parse the `ids` query value: `dz:123,it:789,dz:5|it:6`. Dedupes, caps at {@link MAX_IDS}. */
export function parsePreviewIds(raw: string | null | undefined): ParseResult {
  if (!raw || !raw.trim()) return { ok: false, error: 'Missing ids' };
  const seen = new Set<string>();
  const entries: PreviewRequest[] = [];
  for (const part of raw.split(',')) {
    const key = part.trim();
    if (!key || seen.has(key)) continue;
    const candidates: ParsedId[] = [];
    const pieces = key.split('|');
    if (pieces.length > MAX_CANDIDATES)
      return { ok: false, error: `Too many fallbacks in "${key}" (max ${MAX_CANDIDATES})` };
    for (const piece of pieces) {
      const parsed = parseId(piece);
      if (!parsed)
        return { ok: false, error: `Invalid id "${piece}" (expected dz:<number> or it:<number>)` };
      candidates.push(parsed);
    }
    seen.add(key);
    entries.push({ key, candidates });
  }
  if (entries.length === 0) return { ok: false, error: 'Missing ids' };
  if (entries.length > MAX_IDS) return { ok: false, error: `Too many ids (max ${MAX_IDS})` };
  return { ok: true, entries };
}

/** The provider ids of a set of tracks, as cache keys (`dz:1`, `it:2`). */
export function previewIdsOf(
  tracks: Iterable<{ deezer_id?: number | undefined; itunes_id?: number | undefined }>,
): Set<string> {
  const ids = new Set<string>();
  for (const t of tracks) {
    if (t.deezer_id) ids.add(`dz:${t.deezer_id}`);
    if (t.itunes_id) ids.add(`it:${t.itunes_id}`);
  }
  return ids;
}

/**
 * Splits parsed entries into those whose every candidate is a known id and the keys of the rest.
 * The public route resolves only ids of tracks in the site's content, so a script cannot use it
 * to look up arbitrary tracks (and spend the Deezer and iTunes rate limits) through the Worker.
 */
export function splitKnown(
  entries: PreviewRequest[],
  known: ReadonlySet<string>,
): { known: PreviewRequest[]; unknown: string[] } {
  const ok: PreviewRequest[] = [];
  const unknown: string[] = [];
  for (const e of entries) {
    if (e.candidates.every((c) => known.has(cacheKey(c)))) ok.push(e);
    else unknown.push(e.key);
  }
  return { known: ok, unknown };
}

// ------------------------------------------------------------------- caching

/** How long a preview may be cached: ~10 min, always below the URL's own expiry. 0 = don't cache. */
export function cacheTtlSeconds(preview: Preview, now: number): number {
  const untilExpiry = Math.floor((preview.expiresAt - now) / 1000) - EXPIRY_MARGIN_S;
  return Math.max(0, Math.min(MAX_CACHE_TTL_S, untilExpiry));
}

export interface PreviewCache {
  get(key: string): Promise<Preview | undefined>;
  put(key: string, preview: Preview, ttlSeconds: number): Promise<void>;
}

/** Per-isolate in-memory cache. */
export function createMemoryCache(now: () => number = Date.now, maxEntries = 500): PreviewCache {
  const store = new Map<string, { preview: Preview; until: number }>();
  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return Promise.resolve(undefined);
      if (hit.until <= now()) {
        store.delete(key);
        return Promise.resolve(undefined);
      }
      return Promise.resolve(hit.preview);
    },
    put(key, preview, ttlSeconds) {
      if (store.size >= maxEntries) {
        const oldest = store.keys().next();
        if (!oldest.done) store.delete(oldest.value);
      }
      store.set(key, { preview, until: now() + ttlSeconds * 1000 });
      return Promise.resolve();
    },
  };
}

/** The slice of Cloudflare's `Cache` that we use. */
export interface CacheLike {
  match(request: string): Promise<Response | undefined>;
  put(request: string, response: Response): Promise<void>;
}

const CACHE_URL_PREFIX = 'https://previews.houser.invalid/v1/';

/**
 * Cloudflare Cache API (`caches.default`), one entry per id. Failures are swallowed: the cache is
 * an optimisation. Note the Cache API is a no-op on `*.workers.dev` hostnames (see D24).
 */
export function createWorkersCache(cache: CacheLike, now: () => number = Date.now): PreviewCache {
  return {
    async get(key) {
      try {
        const res = await cache.match(CACHE_URL_PREFIX + encodeURIComponent(key));
        if (!res) return undefined;
        const preview = (await res.json()) as Preview;
        return preview.expiresAt - now() > EXPIRY_MARGIN_S * 1000 ? preview : undefined;
      } catch {
        return undefined;
      }
    },
    async put(key, preview, ttlSeconds) {
      try {
        await cache.put(
          CACHE_URL_PREFIX + encodeURIComponent(key),
          new Response(JSON.stringify(preview), {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': `public, max-age=${ttlSeconds}`,
            },
          }),
        );
      } catch {
        /* ignore */
      }
    },
  };
}

/** Try each cache in order (fast first); a hit in a later one back-fills the earlier ones. */
export function layeredCache(layers: PreviewCache[], now: () => number = Date.now): PreviewCache {
  return {
    async get(key) {
      for (let i = 0; i < layers.length; i++) {
        const hit = await layers[i]?.get(key);
        if (hit) {
          const ttl = cacheTtlSeconds(hit, now());
          if (ttl > 0) await Promise.all(layers.slice(0, i).map((l) => l.put(key, hit, ttl)));
          return hit;
        }
      }
      return undefined;
    },
    async put(key, preview, ttl) {
      await Promise.all(layers.map((l) => l.put(key, preview, ttl)));
    },
  };
}

// ---------------------------------------------------------------- resolution

export interface ResolveOptions {
  entries: PreviewRequest[];
  providers: Record<ProviderPrefix, PreviewProvider>;
  cache?: PreviewCache;
  now?: () => number;
}

export interface ResolveResult {
  /** Keyed by the requested entry key. */
  previews: Map<string, Preview>;
  /** Entry keys that were served from cache without calling a provider. */
  cached: Set<string>;
  /** Entry keys that no provider could resolve. */
  missing: string[];
}

/**
 * Resolve every entry, one provider call per provider per round. Round 0 handles each entry's first
 * candidate; entries that failed move on to their next candidate (the fallback) in round 1, etc.
 * A provider that throws counts as "no previews" so the fallback can still answer.
 */
export async function resolvePreviews(opts: ResolveOptions): Promise<ResolveResult> {
  const { entries, providers, cache } = opts;
  const now = opts.now ?? Date.now;
  const previews = new Map<string, Preview>();
  const cached = new Set<string>();
  let pending = entries;

  const rounds = Math.max(0, ...entries.map((e) => e.candidates.length));
  for (let round = 0; round < rounds && pending.length > 0; round++) {
    const toFetch = new Map<ProviderPrefix, Set<string>>();
    const waiting: { entry: PreviewRequest; candidate: ParsedId }[] = [];
    const failed: PreviewRequest[] = [];

    for (const entry of pending) {
      const candidate = entry.candidates[round];
      if (!candidate) continue;
      const hit = await cache?.get(cacheKey(candidate));
      if (hit && hit.expiresAt - now() > EXPIRY_MARGIN_S * 1000) {
        previews.set(entry.key, hit);
        cached.add(entry.key);
        continue;
      }
      waiting.push({ entry, candidate });
      let ids = toFetch.get(candidate.provider);
      if (!ids) toFetch.set(candidate.provider, (ids = new Set()));
      ids.add(candidate.id);
    }

    const results = new Map<ProviderPrefix, Map<string, Preview>>();
    await Promise.all(
      [...toFetch].map(async ([prefix, ids]) => {
        try {
          results.set(prefix, await providers[prefix].resolve([...ids]));
        } catch (err) {
          console.warn(`preview provider ${prefix} failed`, err);
          results.set(prefix, new Map());
        }
      }),
    );

    for (const { entry, candidate } of waiting) {
      const preview = results.get(candidate.provider)?.get(candidate.id);
      if (!preview) {
        if (entry.candidates.length > round + 1) failed.push(entry);
        continue;
      }
      previews.set(entry.key, preview);
      const ttl = cacheTtlSeconds(preview, now());
      if (cache && ttl > 0) await cache.put(cacheKey(candidate), preview, ttl);
    }
    pending = failed;
  }

  return {
    previews,
    cached,
    missing: entries.filter((e) => !previews.has(e.key)).map((e) => e.key),
  };
}
