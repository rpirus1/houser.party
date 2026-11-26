import {
  DEFAULT_USER_AGENT,
  PREVIEW_SECONDS,
  type FetchLike,
  type Preview,
  type PreviewProvider,
} from './preview-provider';

const API = 'https://itunes.apple.com/lookup';
/** iTunes preview URLs are not signed. We still re-resolve hourly so a changed clip is picked up. */
const NOMINAL_LIFETIME_MS = 60 * 60 * 1000;

interface ItunesResult {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  previewUrl?: string;
  trackViewUrl?: string;
}

export interface ItunesOptions {
  fetch: FetchLike;
  userAgent?: string;
  now?: () => number;
}

/**
 * iTunes Search API fallback (D12). `lookup?id=a,b,c` is a real batch: one call for all ids.
 * Whoever shows an iTunes-sourced preview must show the Apple Music link (`link`) next to it.
 */
export function createItunesProvider(opts: ItunesOptions): PreviewProvider {
  const now = opts.now ?? Date.now;
  return {
    name: 'itunes',
    async resolve(ids) {
      const out = new Map<string, Preview>();
      if (ids.length === 0) return out;
      const res = await opts.fetch(
        `${API}?id=${ids.map(encodeURIComponent).join(',')}&entity=song`,
        {
          headers: {
            'User-Agent': opts.userAgent ?? DEFAULT_USER_AGENT,
            Accept: 'application/json',
          },
        },
      );
      if (!res.ok) throw new Error(`iTunes ${res.status}`);
      const body = (await res.json()) as { results?: ItunesResult[] };
      for (const r of body.results ?? []) {
        if (r.wrapperType !== 'track' || r.trackId == null || !r.previewUrl) continue;
        out.set(String(r.trackId), {
          url: r.previewUrl,
          expiresAt: now() + NOMINAL_LIFETIME_MS,
          duration: PREVIEW_SECONDS,
          source: 'itunes',
          ...(r.trackViewUrl ? { link: r.trackViewUrl } : {}),
        });
      }
      return out;
    },
  };
}
