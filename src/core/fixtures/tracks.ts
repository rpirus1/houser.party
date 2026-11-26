/**
 * Fixture tracks for the daily-game generator. Synthetic: ids, titles and artists are made up and
 * there are **no provider ids**, so nothing here resolves to real audio. Used by the tests and by
 * `pnpm tsx scripts/build-daily-games.ts --fixtures` until real tracks are approved (W1-12, W2-01).
 */
import type { GameTrack } from '../game';
import { FIXTURE_SUBGENRES } from './subgenres';

/** Eligible tracks per subgenre in {@link FIXTURE_TRACKS}. */
export const FIXTURE_TRACKS_PER_SUBGENRE = 6;

const track = (slug: string, n: number): GameTrack => ({
  id: `fixture-${slug}-${n}`,
  title: `Fixture ${slug} ${n}`,
  artist: 'Fixture Artist',
  providers: {},
  labels: [
    { subgenre: slug, confidence: 0.9, source: 'curator' },
    // A weak secondary label and a Discogs label: still eligible under D17.
    {
      subgenre: slug === 'deep-house' ? 'chicago-house' : 'deep-house',
      confidence: 0.3,
      source: 'curator',
    },
    { subgenre: slug, confidence: 1, source: 'discogs' },
  ],
});

/** Tracks that D17 rejects. The generator must never use them. */
export const INELIGIBLE_FIXTURE_TRACKS: readonly GameTrack[] = [
  {
    id: 'fixture-ineligible-low-confidence',
    labels: [{ subgenre: 'tech-house', confidence: 0.6, source: 'curator' }],
  },
  {
    id: 'fixture-ineligible-conflict',
    labels: [
      { subgenre: 'deep-house', confidence: 0.9, source: 'curator' },
      { subgenre: 'soulful-house', confidence: 0.7, source: 'curator' },
    ],
  },
  {
    id: 'fixture-ineligible-discogs-only',
    labels: [{ subgenre: 'afro-house', confidence: 1, source: 'discogs' }],
  },
  {
    id: 'fixture-ineligible-unknown-subgenre',
    labels: [{ subgenre: 'hard-techno', confidence: 0.95, source: 'curator' }],
  },
];

/** 6 eligible tracks for each of the 17 subgenres (102), plus the ineligible ones. */
export const FIXTURE_TRACKS: readonly GameTrack[] = [
  ...FIXTURE_SUBGENRES.flatMap((s) =>
    Array.from({ length: FIXTURE_TRACKS_PER_SUBGENRE }, (_, i) => track(s.slug, i + 1)),
  ),
  ...INELIGIBLE_FIXTURE_TRACKS,
];

/** A sparse catalogue: 6 eligible tracks over only 4 subgenres. */
export const SPARSE_FIXTURE_TRACKS: readonly GameTrack[] = [
  track('deep-house', 1),
  track('deep-house', 2),
  track('tech-house', 1),
  track('afro-house', 1),
  track('afro-house', 2),
  track('uk-garage', 1),
];
