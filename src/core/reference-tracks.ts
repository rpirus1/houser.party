/**
 * Reference tracks shown on a subgenre page (W2-15). Pure: no I/O.
 *
 * Rank contract (shared with the curation tool, W2-16): a track's rank is its position among the
 * `status: approved` entries of `content/tracks/<slug>.yaml`, counted from 1. Other statuses do
 * not count. The page publishes only the first {@link PUBLISHED_REFERENCE_TRACKS}; the daily game
 * keeps drawing from every approved track (D17), so this is a view, not a filter on the pool.
 */
import type { TrackFile } from './content-schema';

/** How many reference tracks a subgenre page publishes. */
export const PUBLISHED_REFERENCE_TRACKS = 10;

export interface ReferenceTrack {
  /** 1-based position among the playable approved tracks. */
  readonly rank: number;
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly bpm?: number;
  /** `/api/previews` key (`dz:123`, `it:456` or `dz:123|it:456`), resolved only on play. */
  readonly previewKey: string;
}

/**
 * The `/api/previews` key for a track's provider ids, Deezer first (D24). `null` when it has none.
 * Same format as `previewKey` in `src/lib/game/loader.ts`, kept here so core stays I/O-free.
 */
export function previewKeyFor(providers: {
  readonly deezer_id?: number | undefined;
  readonly itunes_id?: number | undefined;
}): string | null {
  const parts = [
    providers.deezer_id ? `dz:${providers.deezer_id}` : null,
    providers.itunes_id ? `it:${providers.itunes_id}` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join('|') : null;
}

/**
 * The tracks a subgenre page lists: file order, `approved` only, no tracks without a provider id
 * (nothing to play), the first of a duplicated id, at most `n`. Ranks are consecutive from 1.
 */
export function topReferenceTracks(
  file: TrackFile | undefined,
  n: number = PUBLISHED_REFERENCE_TRACKS,
): ReferenceTrack[] {
  const out: ReferenceTrack[] = [];
  if (!file || n < 1) return out;
  const seen = new Set<string>();
  for (const t of file.tracks) {
    if (out.length >= n) break;
    if (t.status !== 'approved' || seen.has(t.id)) continue;
    const previewKey = previewKeyFor(t.providers);
    if (previewKey === null) continue;
    seen.add(t.id);
    out.push({
      rank: out.length + 1,
      id: t.id,
      title: t.title,
      artist: t.artist_display,
      ...(t.bpm !== undefined && { bpm: t.bpm }),
      previewKey,
    });
  }
  return out;
}

/**
 * schema.org `ItemList` of `MusicRecording` for the visible list, in rank order. `null` when the
 * list is empty, so no empty list is emitted.
 */
export function referenceTracksItemList(
  subgenreName: string,
  tracks: readonly ReferenceTrack[],
): Record<string, unknown> | null {
  if (tracks.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${subgenreName} reference tracks`,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    numberOfItems: tracks.length,
    itemListElement: tracks.map((t) => ({
      '@type': 'ListItem',
      position: t.rank,
      item: {
        '@type': 'MusicRecording',
        name: t.title,
        byArtist: { '@type': 'MusicGroup', name: t.artist },
      },
    })),
  };
}
