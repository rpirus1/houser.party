/**
 * Comparison loading shared by `/compare` and `/compare/<a>-vs-<b>`. The leading underscore keeps
 * Astro from routing this file.
 *
 * Only `reviewed` comparisons are public; drafts are let through (badged, `noindex`) while
 * `SHOW_DRAFTS` is on (D23). A comparison whose subgenre has no page is dropped, so the page never
 * links to a missing one.
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { resolveComparisonTracks, type CompareTrack, type Cue } from '../../core/compare';
import { publishedOnly, type Comparison, type TrackFile } from '../../core/content-schema';
import { SHOW_DRAFTS } from '../../lib/site-config';
import { loadSubgenres, type SubgenreEntry } from '../subgenres/_data';

export interface ComparisonView {
  /** URL slug (file name): `<a>-vs-<b>`. */
  id: string;
  data: Comparison;
  /** The collection entry, for `render()`. */
  entry: CollectionEntry<'comparisons'>;
  /** Raw Markdown body. */
  body: string;
  a: SubgenreEntry;
  b: SubgenreEntry;
  tracks: { a: CompareTrack | null; b: CompareTrack | null };
}

/**
 * E2E only: the real cues have no `at` yet (D32), so the fixture build (`HOUSER_DEV_PAGES=1`, set
 * by the Playwright web server) gives one pair a timed cue per side. A production build never sets
 * the flag.
 */
const FIXTURE_PAIR = 'deep-house-vs-tech-house';
const FIXTURE_AT: readonly number[] = [10, 20];

function withFixtureTimes(id: string, cues: Comparison['cues']): Comparison['cues'] {
  if (process.env['HOUSER_DEV_PAGES'] !== '1' || id !== FIXTURE_PAIR) return cues;
  let n = 0;
  return cues.map((c): Cue => {
    const at = c.side === 'both' ? undefined : FIXTURE_AT[c.side === 'a' ? 0 : 1];
    if (at === undefined || n >= 2 || c.at !== undefined) return c;
    n += 1;
    return { ...c, at };
  });
}

/** Published comparisons with both subgenres resolved, A–Z by title. */
export async function loadComparisons(): Promise<ComparisonView[]> {
  const [entries, subgenres, trackEntries] = await Promise.all([
    getCollection('comparisons'),
    loadSubgenres(),
    getCollection('tracks'),
  ]);
  const bySlug = new Map(subgenres.map((s) => [s.id, s]));
  const files = new Map<string, TrackFile>(trackEntries.map((t) => [t.id, t.data]));

  return publishedOnly(entries, SHOW_DRAFTS)
    .flatMap((e): ComparisonView[] => {
      const a = bySlug.get(e.data.subgenre_a);
      const b = bySlug.get(e.data.subgenre_b);
      if (!a || !b) return [];
      const data = { ...e.data, cues: withFixtureTimes(e.id, e.data.cues) };
      return [
        {
          id: e.id,
          data,
          entry: e,
          body: e.body ?? '',
          a,
          b,
          tracks: resolveComparisonTracks(data, files),
        },
      ];
    })
    .sort((x, y) => x.data.title.localeCompare(y.data.title));
}
