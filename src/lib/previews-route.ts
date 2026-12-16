import { createDeezerProvider } from './deezer';
import { createItunesProvider } from './itunes';
import {
  DEFAULT_USER_AGENT,
  createMemoryCache,
  createWorkersCache,
  layeredCache,
  parsePreviewIds,
  resolvePreviews,
  splitKnown,
  type CacheLike,
  type FetchLike,
  type Preview,
  type PreviewCache,
} from './preview-provider';

// Per-isolate memory cache in front of the Cloudflare Cache API. The Cache API is shared across
// isolates in a data centre but does nothing on *.workers.dev hostnames (D24), so the memory
// layer keeps repeat calls cheap there too.
const memory = createMemoryCache();
let cache: PreviewCache | undefined;

function getCache(): PreviewCache {
  if (cache) return cache;
  const edge = (globalThis as { caches?: { default?: CacheLike } }).caches?.default;
  cache = edge ? layeredCache([memory, createWorkersCache(edge)]) : memory;
  return cache;
}

const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // The URLs inside are signed and short-lived: never let browsers or shared caches keep them.
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      ...extra,
    },
  });

export interface ServePreviewsOptions {
  /**
   * Provider ids (`dz:1`, `it:2`) that may be resolved. Entries with any other id are answered as
   * `missing` without a provider call. Leave it out only behind the Access check (the admin panel
   * plays Deezer search hits that are not in the content yet) and in local dev.
   */
  known?: ReadonlySet<string>;
  fetch?: FetchLike;
  cache?: PreviewCache;
}

/**
 * `?ids=dz:3135556,it:1440857786,dz:5|it:6`: `dz:` = Deezer track id, `it:` = iTunes track id,
 * `a|b` = "a, else b" (at most two). Max 10 entries. Answers
 * `{ previews: { [id]: Preview }, missing: string[], cached: string[] }`.
 * Used by the public `/api/previews` and by `/api/admin/previews`.
 */
export async function servePreviews(url: URL, opts: ServePreviewsOptions = {}): Promise<Response> {
  const parsed = parsePreviewIds(url.searchParams.get('ids'));
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const { known: entries, unknown } = opts.known
    ? splitKnown(parsed.entries, opts.known)
    : { known: parsed.entries, unknown: [] };

  const doFetch: FetchLike = opts.fetch ?? ((u, i) => fetch(u, i));
  const userAgent =
    (typeof process !== 'undefined' ? process.env.HOUSER_USER_AGENT : undefined) ||
    DEFAULT_USER_AGENT;
  const result =
    entries.length > 0
      ? await resolvePreviews({
          entries,
          providers: {
            dz: createDeezerProvider({ fetch: doFetch, userAgent }),
            it: createItunesProvider({ fetch: doFetch, userAgent }),
          },
          cache: opts.cache ?? getCache(),
        })
      : { previews: new Map<string, Preview>(), missing: [], cached: new Set<string>() };

  const previews: Record<string, Preview> = {};
  for (const [key, preview] of result.previews) previews[key] = preview;

  return json(
    { previews, missing: [...result.missing, ...unknown], cached: [...result.cached] },
    200,
    {
      'X-Previews-Cache': `hit=${result.cached.size} miss=${result.previews.size - result.cached.size}`,
    },
  );
}
