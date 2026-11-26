import {
  DEFAULT_USER_AGENT,
  PREVIEW_SECONDS,
  type FetchLike,
  type Preview,
  type PreviewProvider,
} from './preview-provider';

const API = 'https://api.deezer.com';
/** Signed Deezer URLs live ~15 min. Used only when a URL carries no readable `exp`. */
const FALLBACK_LIFETIME_MS = 5 * 60 * 1000;

/** Read `exp` (epoch seconds) out of `...mp3?hdnea=exp=1795719740~acl=...`. Returns epoch ms. */
export function parseDeezerExp(url: string): number | null {
  const m = /[?&]hdnea=([^&]+)/.exec(url);
  if (!m) return null;
  const exp = /(?:^|~)exp=(\d+)/.exec(decodeURIComponent(m[1] ?? ''));
  return exp ? Number(exp[1]) * 1000 : null;
}

interface DeezerTrack {
  id?: number;
  preview?: string;
  link?: string;
  readable?: boolean;
  error?: { type?: string; code?: number; message?: string };
}

export interface DeezerOptions {
  fetch: FetchLike;
  userAgent?: string;
  now?: () => number;
}

/**
 * Deezer has no batch endpoint for tracks, so a batch is N parallel `/track/{id}` calls from one
 * Worker request (N <= 10, well under the 50 req / 5 s limit). Deezer reports errors with HTTP 200
 * and an `error` body. "No such track" (code 800) is a normal miss; any other error (quota, code 4)
 * throws, so the caller can fall back and nothing gets cached.
 */
export function createDeezerProvider(opts: DeezerOptions): PreviewProvider {
  const now = opts.now ?? Date.now;
  const headers = {
    'User-Agent': opts.userAgent ?? DEFAULT_USER_AGENT,
    Accept: 'application/json',
  };

  async function one(id: string): Promise<Preview | null> {
    const res = await opts.fetch(`${API}/track/${encodeURIComponent(id)}`, { headers });
    if (!res.ok) throw new Error(`Deezer ${res.status} for track ${id}`);
    const track = (await res.json()) as DeezerTrack;
    if (track.error) {
      if (track.error.code === 800) return null;
      throw new Error(
        `Deezer error ${track.error.code ?? '?'} for track ${id}: ${track.error.message ?? ''}`,
      );
    }
    if (!track.preview || track.readable === false) return null;
    return {
      url: track.preview,
      expiresAt: parseDeezerExp(track.preview) ?? now() + FALLBACK_LIFETIME_MS,
      duration: PREVIEW_SECONDS,
      source: 'deezer',
      ...(track.link ? { link: track.link } : {}),
    };
  }

  return {
    name: 'deezer',
    async resolve(ids) {
      const settled = await Promise.allSettled(ids.map(one));
      const out = new Map<string, Preview>();
      let firstError: unknown;
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled') {
          const id = ids[i];
          if (r.value && id !== undefined) out.set(id, r.value);
        } else firstError ??= r.reason;
      });
      // If everything failed (outage / quota), surface it so the fallback provider is tried.
      if (out.size === 0 && firstError) throw firstError;
      return out;
    },
  };
}
