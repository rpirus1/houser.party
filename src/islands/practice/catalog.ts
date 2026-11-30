/**
 * Client loader for the practice catalogue (`public/practice/catalog.json`, written at build time by
 * `scripts/build-practice-catalog.ts`): the D17 game-eligible tracks, each with its answer and
 * provider ids. As with the daily games, a missing file or a non-JSON body (a static host's fallback
 * page) is a normal "not ready" state; only a network failure is an error.
 */
import type { PracticeTrack } from '../../core/practice';

export const CATALOG_URL = '/practice/catalog.json';
export const CATALOG_VERSION = 1;

export type CatalogResult =
  { kind: 'ok'; tracks: PracticeTrack[] } | { kind: 'none' } | { kind: 'error'; message: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Valid tracks of a catalogue document, or `null` when the document has the wrong shape. */
export function parseCatalog(doc: unknown): PracticeTrack[] | null {
  if (!isObject(doc) || doc['version'] !== CATALOG_VERSION || !Array.isArray(doc['tracks'])) {
    return null;
  }
  const tracks: PracticeTrack[] = [];
  const seen = new Set<string>();
  for (const t of doc['tracks'] as unknown[]) {
    if (!isObject(t) || !text(t['id']) || !text(t['answer']) || seen.has(t['id'])) continue;
    const providers = isObject(t['providers']) ? t['providers'] : {};
    seen.add(t['id']);
    tracks.push({
      id: t['id'],
      answer: t['answer'],
      ...(text(t['title']) && { title: t['title'] }),
      ...(text(t['artist']) && { artist: t['artist'] }),
      providers: {
        ...(num(providers['deezer_id']) && { deezer_id: providers['deezer_id'] }),
        ...(num(providers['itunes_id']) && { itunes_id: providers['itunes_id'] }),
      },
    });
  }
  return tracks;
}

export async function loadCatalog(
  doFetch: (input: string) => Promise<Response> = (u) => fetch(u),
): Promise<CatalogResult> {
  try {
    const res = await doFetch(CATALOG_URL);
    if (!res.ok) return { kind: 'none' };
    let doc: unknown;
    try {
      doc = await res.json();
    } catch {
      return { kind: 'none' };
    }
    const tracks = parseCatalog(doc);
    return tracks && tracks.length > 0 ? { kind: 'ok', tracks } : { kind: 'none' };
  } catch {
    return { kind: 'error', message: 'Could not reach the server. Check your connection.' };
  }
}
