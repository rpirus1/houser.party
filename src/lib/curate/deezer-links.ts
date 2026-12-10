/**
 * Deezer links the admin accepts as a candidate source (P-01d): a playlist or an album, given as
 * an address-bar URL, a share link from the Deezer app, or a bare id. Node-free; the one network
 * piece (`resolveShortLink`) gets its `fetch` from the caller.
 *
 *   https://www.deezer.com/{locale}/playlist/123?utm=…     any locale prefix, or none
 *   https://www.deezer.com/album/660780761
 *   https://link.deezer.com/?dest=https%3A%2F%2Fwww.deezer.com%2Falbum%2F1   the redirect target is read
 *   https://link.deezer.com/s/… , https://deezer.page.link/…               short links: resolved by following ≤3 redirects
 *   123456789                                                              a bare id: the caller says which kind
 */

export type SourceKind = 'playlist' | 'album';

export const LINK_ERROR =
  'Paste a Deezer playlist or album link (from the Share button or the address bar).';

export type ParsedSource =
  | { ok: true; kind: SourceKind; id: number }
  /** A bare number: the curator says whether it is a playlist or an album. */
  | { ok: true; kind: null; id: number }
  /** A share link that must be opened to learn what it points at. */
  | { ok: true; short: URL }
  | { ok: false; message: string };

const MAX_HOPS = 3;
const DEEZER_HOST = /^(?:[a-z0-9-]+\.)*deezer\.com$/i;
const SHORT_HOSTS = new Set(['link.deezer.com', 'deezer.page.link']);

/** Hosts a link may point at, or be followed to: deezer.com and its subdomains, and deezer.page.link. */
export function isDeezerHost(host: string): boolean {
  return DEEZER_HOST.test(host) || host.toLowerCase() === 'deezer.page.link';
}

function fromPath(url: URL): { kind: SourceKind; id: number } | null {
  if (!DEEZER_HOST.test(url.hostname) || SHORT_HOSTS.has(url.hostname.toLowerCase())) return null;
  const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(playlist|album)\/(\d+)\/?$/i.exec(url.pathname);
  return m ? { kind: m[1]?.toLowerCase() as SourceKind, id: Number(m[2]) } : null;
}

/** What a URL points at without any network call: a source, a short link to open, or nothing. */
function classify(url: URL): ParsedSource {
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return { ok: false, message: LINK_ERROR };
  const direct = fromPath(url);
  if (direct) return { ok: true, ...direct };
  const host = url.hostname.toLowerCase();
  if (SHORT_HOSTS.has(host)) {
    const dest = url.searchParams.get('dest');
    if (dest) {
      let d: URL | null = null;
      try {
        d = new URL(dest);
      } catch {
        // not a URL: fall through to opening the link
      }
      if (d) {
        if (!isDeezerHost(d.hostname)) return { ok: false, message: LINK_ERROR };
        const inner = fromPath(d);
        if (inner) return { ok: true, ...inner };
      }
    }
    return { ok: true, short: url };
  }
  return { ok: false, message: LINK_ERROR };
}

export function parseSourceInput(input: string): ParsedSource {
  const q = input.trim();
  if (/spotify\.com|^spotify:/i.test(q)) {
    return { ok: false, message: 'Spotify links cannot be used here. ' + LINK_ERROR };
  }
  const bare = /^(?:dz:)?(\d{3,})$/i.exec(q);
  if (bare?.[1]) return { ok: true, kind: null, id: Number(bare[1]) };
  // Allow a link pasted without its scheme ("deezer.com/en/album/1", "link.deezer.com/s/x").
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(q)
    ? q
    : /^[\w.-]+\.[a-z]{2,}\//i.test(q)
      ? `https://${q}`
      : '';
  if (!withScheme) return { ok: false, message: LINK_ERROR };
  try {
    return classify(new URL(withScheme));
  } catch {
    return { ok: false, message: LINK_ERROR };
  }
}

export type ResolvedSource =
  { ok: true; kind: SourceKind; id: number } | { ok: false; message: string };

/**
 * Opens a share link by following its redirects by hand: at most 3 requests, every Location checked
 * to be a Deezer host before it is requested (a non-Deezer address is never fetched), and the
 * `dest` parameter of `link.deezer.com/?…` read instead of being fetched. Never reads a body.
 */
export async function resolveShortLink(
  doFetch: typeof fetch,
  start: URL,
  userAgent?: string,
): Promise<ResolvedSource> {
  let url = start;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (!isDeezerHost(url.hostname)) return { ok: false, message: LINK_ERROR };
    let res: Response;
    try {
      res = await doFetch(url.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: userAgent ? { 'User-Agent': userAgent } : {},
      });
    } catch {
      return {
        ok: false,
        message:
          'Could not open that Deezer link. Try again, or paste the address from the browser.',
      };
    }
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    void res.body?.cancel();
    if (!location) return { ok: false, message: LINK_ERROR };
    let next: URL;
    try {
      next = new URL(location, url);
    } catch {
      return { ok: false, message: LINK_ERROR };
    }
    if (!isDeezerHost(next.hostname)) return { ok: false, message: LINK_ERROR };
    const found = classify(next);
    if (!found.ok) return found;
    if ('id' in found) {
      return found.kind
        ? { ok: true, kind: found.kind, id: found.id }
        : { ok: false, message: LINK_ERROR };
    }
    url = found.short;
  }
  return { ok: false, message: LINK_ERROR };
}
