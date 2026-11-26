import type { APIRoute } from 'astro';
import { createDeezerProvider } from '../../lib/deezer';
import { createItunesProvider } from '../../lib/itunes';
import {
  DEFAULT_USER_AGENT,
  createMemoryCache,
  createWorkersCache,
  layeredCache,
  parsePreviewIds,
  resolvePreviews,
  type CacheLike,
  type Preview,
  type PreviewCache,
} from '../../lib/preview-provider';

// SSR: runs in the Worker. Everything else on the site is static.
export const prerender = false;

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
      'X-Robots-Tag': 'noindex',
      ...extra,
    },
  });

/**
 * GET /api/previews?ids=dz:3135556,it:1440857786,dz:5|it:6
 *
 * `dz:` = Deezer track id, `it:` = iTunes track id. `a|b` means "a, else fall back to b".
 * Max 10 entries. Returns `{ previews: { [id]: Preview }, missing: string[], cached: string[] }`.
 */
export const GET: APIRoute = async ({ url }) => {
  const parsed = parsePreviewIds(url.searchParams.get('ids'));
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const userAgent =
    (typeof process !== 'undefined' ? process.env.HOUSER_USER_AGENT : undefined) ||
    DEFAULT_USER_AGENT;
  const result = await resolvePreviews({
    entries: parsed.entries,
    providers: {
      dz: createDeezerProvider({ fetch: (u, i) => fetch(u, i), userAgent }),
      it: createItunesProvider({ fetch: (u, i) => fetch(u, i), userAgent }),
    },
    cache: getCache(),
  });

  const previews: Record<string, Preview> = {};
  for (const [key, preview] of result.previews) previews[key] = preview;

  return json({ previews, missing: result.missing, cached: [...result.cached] }, 200, {
    'X-Previews-Cache': `hit=${result.cached.size} miss=${result.previews.size - result.cached.size}`,
  });
};
