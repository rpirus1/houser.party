/**
 * Deezer lookups for "Add a track" (W1-12). Public API, no account or key: the same endpoints the
 * candidate script uses (D12, D26). Runs in the dev server only. Goes through the script's
 * throttled client, so it stays inside the rate limit.
 */
import { createDeezerClient, type DeezerClient } from '../../../scripts/lib/http';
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

export function createDeezerLookup(client: Pick<DeezerClient, 'get'>): DeezerLookup {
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

/** The real thing: Deezer's public API with the project's User-Agent. */
export function createLiveDeezerLookup(userAgent = DEFAULT_USER_AGENT): DeezerLookup {
  return createDeezerLookup(createDeezerClient({ userAgent }));
}
