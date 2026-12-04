/**
 * Deezer lookups for "Add a track" (W1-12). Public API, no account or key: the same endpoints the
 * candidate script uses (D12, D26). This file has no `node:*` import, so the Worker can use it:
 * the dev server feeds it the script's throttled, disk-cached client (`vite-plugin.ts`), the
 * Worker a plain-fetch one (`createFetchDeezerClient`, P-01b).
 */
import { artistDisplay, hasPreview, type DeezerTrackDetail } from '../../../scripts/lib/candidates';
import { DEFAULT_USER_AGENT } from '../preview-provider';
import { parseQuery, type SearchHit, type SearchResponse } from './add-track';

export interface DeezerLookup {
  /** Search results for what the curator typed (link, id, ISRC or text). */
  search(input: string): Promise<SearchResponse>;
  /** Full details (`bpm`, `isrc`, `preview`) of one track; `null` if Deezer has none. */
  detail(id: number): Promise<DeezerTrackDetail | null>;
}

const LIMIT = 15;

interface Row extends DeezerTrackDetail {
  album?: { title?: string };
}

function toHit(r: Row): SearchHit {
  return {
    id: r.id,
    title: r.title,
    artist: artistDisplay(r),
    ...(r.album?.title ? { album: r.album.title } : {}),
    ...(r.duration ? { duration: r.duration } : {}),
    previewable: hasPreview(r),
  };
}

/** What the lookup needs from a Deezer client: GET a path, `null` when Deezer has no such thing. */
export interface DeezerGet {
  get(pathAndQuery: string): Promise<unknown>;
}

export function createDeezerLookup(client: DeezerGet): DeezerLookup {
  const detail = async (id: number) => (await client.get(`/track/${id}`)) as Row | null;

  return {
    detail,
    async search(input) {
      const q = parseQuery(input);
      switch (q.kind) {
        case 'empty':
          return { hits: [] };
        case 'unsupported':
          return { hits: [], message: q.message };
        case 'id': {
          const t = await detail(q.id);
          return t ? { hits: [toHit(t)] } : { hits: [], message: `No Deezer track ${q.id}.` };
        }
        case 'isrc': {
          const t = (await client.get(`/track/isrc:${q.isrc}`)) as Row | null;
          return t
            ? { hits: [toHit(t)] }
            : { hits: [], message: `Deezer does not know ISRC ${q.isrc}. Try artist and title.` };
        }
        case 'text': {
          const body = (await client.get(
            `/search/track?q=${encodeURIComponent(q.text)}&limit=${LIMIT}`,
          )) as { data?: Row[] } | null;
          const hits = (body?.data ?? []).map(toHit);
          return hits.length > 0 ? { hits } : { hits, message: 'Nothing found. Try fewer words.' };
        }
      }
    },
  };
}

/**
 * Offline stand-in over a fixed list of tracks (the e2e uses it via HOUSER_CURATE_DEEZER_FIXTURE,
 * so tests never call Deezer). Text matches when every word appears in "artist title".
 */
export function createFixtureLookup(tracks: readonly Row[]): DeezerLookup {
  const byId = (id: number) => tracks.find((t) => t.id === id) ?? null;
  return {
    async detail(id) {
      return byId(id);
    },
    async search(input) {
      const q = parseQuery(input);
      if (q.kind === 'empty') return { hits: [] };
      if (q.kind === 'unsupported') return { hits: [], message: q.message };
      const found =
        q.kind === 'id'
          ? [byId(q.id)].filter((t): t is Row => t !== null)
          : q.kind === 'isrc'
            ? tracks.filter((t) => t.isrc === q.isrc)
            : tracks.filter((t) => {
                const hay = `${artistDisplay(t)} ${t.title}`.toLowerCase();
                return q.text
                  .toLowerCase()
                  .split(' ')
                  .every((w) => hay.includes(w));
              });
      return found.length > 0
        ? { hits: found.map(toHit) }
        : { hits: [], message: 'Nothing found. Try fewer words.' };
    },
  };
}

/**
 * A Deezer client over plain `fetch`, for the Worker: no disk cache, no throttle. One admin
 * request makes at most a handful of calls, far inside Deezer's 50 per 5 s. Errors name the
 * status only.
 */
export function createFetchDeezerClient(
  doFetch: typeof fetch = fetch,
  userAgent: string = DEFAULT_USER_AGENT,
): DeezerGet {
  return {
    async get(pathAndQuery) {
      const res = await doFetch('https://api.deezer.com' + pathAndQuery, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Deezer answered ${res.status}`);
      const body = (await res.json()) as { error?: { code?: number; message?: string } } | null;
      if (body?.error) {
        if (body.error.code === 800) return null; // Deezer's "no data"
        throw new Error(body.error.message ?? 'Deezer returned an error');
      }
      return body;
    },
  };
}
