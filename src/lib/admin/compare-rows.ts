/**
 * What `/admin/compare/` shows (P-01e): per comparison, the track each side plays now and the
 * choices. Pure: texts in, rows out. Mirrors `resolveComparisonTracks` (`src/core/compare.ts`) and
 * `topReferenceTracks` (D34) on the cheap line scan of `known-index.ts`, so the list agrees with
 * what the live page plays.
 */
import { PUBLISHED_REFERENCE_TRACKS } from '../../core/reference-tracks';
import { scanTracks, type LightTrack } from '../curate/known-index';
import { titleize } from '../curate/snapshot';
import { readCompareMeta, type Side } from './compare-edit';

export interface PickTrack {
  /** 1-based rank among the playable approved tracks; `undefined` outside the top 10. */
  rank?: number;
  id: string;
  title: string;
  artist: string;
  /** `/api/previews` key (`dz:123|it:456`). */
  previewKey: string;
}

export interface CompareSide {
  subgenre: string;
  name: string;
  /** The published tracks of the subgenre: top 10 approved with a provider id, in rank order. */
  options: PickTrack[];
  /** The track the page plays now; `null` if the subgenre has none. */
  current: (PickTrack & { followed: boolean }) | null;
  /** The explicit pick in the front-matter, if any. */
  chosen?: string;
  warning?: string;
}

export interface CompareRow {
  slug: string;
  title: string;
  /** Blob sha of the file; sent back with a pick. */
  version: string;
  a: CompareSide;
  b: CompareSide;
}

export function previewKeyOf(t: Pick<LightTrack, 'deezerId' | 'itunesId'>): string | null {
  const parts = [
    t.deezerId ? `dz:${t.deezerId}` : null,
    t.itunesId ? `it:${t.itunesId}` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join('|') : null;
}

/** The first `n` approved tracks with something to play, the first of a repeated id. */
export function topPlayable(
  tracks: readonly LightTrack[],
  n: number = PUBLISHED_REFERENCE_TRACKS,
): PickTrack[] {
  const out: PickTrack[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    if (out.length >= n) break;
    if (t.status !== 'approved' || seen.has(t.id)) continue;
    const previewKey = previewKeyOf(t);
    if (previewKey === null) continue;
    seen.add(t.id);
    out.push({ rank: out.length + 1, id: t.id, title: t.title, artist: t.artist, previewKey });
  }
  return out;
}

/** Tracks of a subgenre, scanned on first use. A list shares one across its rows. */
export type Scanned = (slug: string) => LightTrack[];

export function scanner(texts: ReadonlyMap<string, string>): Scanned {
  const memo = new Map<string, LightTrack[]>();
  return (slug) => {
    let hit = memo.get(slug);
    if (!hit) {
      hit = scanTracks(texts.get(slug) ?? '');
      memo.set(slug, hit);
    }
    return hit;
  };
}

function buildSide(
  subgenre: string,
  chosen: string | undefined,
  scan: Scanned,
  slugs: Iterable<string>,
): CompareSide {
  const own = scan(subgenre);
  const options = topPlayable(own);
  const base = { subgenre, name: titleize(subgenre), options };
  const first = options[0];
  const follow = first ? { ...first, followed: true } : null;
  if (chosen === undefined) return { ...base, current: follow };

  const inTop = options.find((o) => o.id === chosen);
  if (inTop) return { ...base, current: { ...inTop, followed: false }, chosen };

  // Not in the top 10: the live page still plays it if it is approved and playable (any file),
  // and falls back to #1 otherwise.
  let found: LightTrack | undefined;
  for (const list of [own, ...[...slugs].map(scan)]) {
    found = list.find((t) => t.id === chosen);
    if (found) break;
  }
  const key = found ? previewKeyOf(found) : null;
  if (found && found.status === 'approved' && key) {
    const rank = topPlayable(own, Infinity).find((o) => o.id === chosen)?.rank;
    return {
      ...base,
      chosen,
      current: {
        id: found.id,
        title: found.title,
        artist: found.artist,
        previewKey: key,
        followed: false,
      },
      warning: `"${found.title}" is no longer in the top ${PUBLISHED_REFERENCE_TRACKS}${rank ? ` (now #${rank})` : ''}. The page still plays it. Pick again, or follow #1.`,
    };
  }
  return {
    ...base,
    chosen,
    current: follow,
    warning: found
      ? `"${found.title}" is not approved any more, so the page plays #1 instead. Pick again, or follow #1.`
      : `The chosen track "${chosen}" is not in this subgenre's tracks, so the page plays #1 instead. Pick again, or follow #1.`,
  };
}

/** One row from a comparison file's text; `tracks` holds the track file texts by subgenre slug. */
export function buildCompareRow(
  slug: string,
  text: string,
  version: string,
  tracks: ReadonlyMap<string, string>,
  scan: Scanned = scanner(tracks),
): CompareRow | null {
  const meta = readCompareMeta(text);
  if (!meta) return null;
  const slugs = tracks.keys();
  return {
    slug,
    title: meta.title || slug,
    version,
    a: buildSide(meta.subgenreA, meta.trackA, scan, slugs),
    b: buildSide(meta.subgenreB, meta.trackB, scan, tracks.keys()),
  };
}

export type { Side };
