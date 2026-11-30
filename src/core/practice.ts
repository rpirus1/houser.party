/**
 * Practice mode (W2-07; D17, D28): unlimited "name this subgenre" rounds outside the daily game.
 * Pure and deterministic: the same catalogue, filter, seed and history always give the same round,
 * whatever order the input arrives in. Randomness is seeded (`src/core/seed.ts`); the caller passes
 * the session start time, so nothing here reads a clock.
 *
 * The catalogue (`public/practice/catalog.json`, `scripts/build-practice-catalog.ts`) lists D17
 * game-eligible tracks only. A round is one track, its answer, and four options (two for a pair
 * filter). Practice counts for the ear profile, never for the streak (D14).
 */
import type { TrackProviders } from './game';
import { pick, seededRng, shuffle } from './seed';
import { compareSlugs } from './types';

export const PRACTICE_OPTIONS = 4;
/** A track is not offered again within this many rounds (less when the pool is smaller). */
export const RECENT_WINDOW = 20;

/** An eligible track as the catalogue lists it. */
export interface PracticeTrack {
  readonly id: string;
  readonly title?: string;
  readonly artist?: string;
  /** The D17 answer: the subgenre slug. */
  readonly answer: string;
  readonly providers: TrackProviders;
}

export interface PracticeSubgenre {
  readonly slug: string;
  /** Cue texts; one becomes the hint. */
  readonly cues: readonly string[];
  readonly related: readonly string[];
  readonly often_confused: readonly string[];
}

export type PracticeFilter =
  { readonly kind: 'all' } | { readonly kind: 'pair'; readonly a: string; readonly b: string };

export interface PracticeRound {
  readonly trackId: string;
  readonly title?: string;
  readonly artist?: string;
  readonly providers: TrackProviders;
  readonly answer: string;
  /** Shuffled slugs, the answer among them. */
  readonly options: readonly string[];
  readonly hint: string | null;
}

export interface PracticePair {
  readonly a: string;
  readonly b: string;
  /** `a-vs-b`, slugs sorted. */
  readonly id: string;
}

// -------------------------------------------------------------------------------------- pairs

/** Pair id with the slugs sorted, e.g. `deep-house-vs-tech-house`. */
export const pairId = (a: string, b: string): string => [a, b].sort(compareSlugs).join('-vs-');

/**
 * Read `a-vs-b` (either order) against the known slugs. Slugs may contain `-vs-` themselves, so every
 * split point is tried. `null` unless both sides are known and different.
 */
export function parsePair(
  raw: string | null | undefined,
  known: readonly string[],
): { a: string; b: string } | null {
  if (!raw) return null;
  const set = new Set(known);
  let from = raw.indexOf('-vs-');
  while (from !== -1) {
    const a = raw.slice(0, from);
    const b = raw.slice(from + '-vs-'.length);
    if (a !== b && set.has(a) && set.has(b)) return { a, b };
    from = raw.indexOf('-vs-', from + 1);
  }
  return null;
}

/** Every `often_confused` pair (listed on either side) once, sorted by id. */
export function confusedPairs(subgenres: readonly PracticeSubgenre[]): PracticePair[] {
  const known = new Set(subgenres.map((s) => s.slug));
  const byId = new Map<string, PracticePair>();
  for (const s of subgenres) {
    for (const other of s.often_confused) {
      if (other === s.slug || !known.has(other)) continue;
      const [a, b] = [s.slug, other].sort(compareSlugs) as [string, string];
      byId.set(pairId(a, b), { a, b, id: pairId(a, b) });
    }
  }
  return [...byId.values()].sort((x, y) => compareSlugs(x.id, y.id));
}

/** The {@link confusedPairs} where both subgenres have at least one eligible track. */
export function playablePairs(
  subgenres: readonly PracticeSubgenre[],
  tracks: readonly PracticeTrack[],
): PracticePair[] {
  const have = new Set(tracks.map((t) => t.answer));
  return confusedPairs(subgenres).filter((p) => have.has(p.a) && have.has(p.b));
}

// -------------------------------------------------------------------------------------- rounds

export interface RoundInput {
  readonly tracks: readonly PracticeTrack[];
  readonly subgenres: readonly PracticeSubgenre[];
  readonly filter: PracticeFilter;
  /** Seed string, e.g. from {@link practiceSeed}. */
  readonly seed: string;
  /** Track ids already played this session, oldest first. */
  readonly recent: readonly string[];
}

/** Seed for round `n` of a session that started at `startedAtMs` (passed in, never read here). */
export const practiceSeed = (startedAtMs: number, n: number): string =>
  `houser-practice:${startedAtMs}:${n}`;

/**
 * Four options: the answer, one confusable or related subgenre (when it has one), and the rest at
 * random. A pair filter offers exactly the pair.
 */
function buildOptions(
  answer: string,
  filter: PracticeFilter,
  subs: ReadonlyMap<string, PracticeSubgenre>,
  rng: () => number,
): string[] {
  if (filter.kind === 'pair') return shuffle(rng, [filter.a, filter.b]);

  const me = subs.get(answer);
  const others = [...subs.keys()].filter((s) => s !== answer).sort(compareSlugs);
  const close = (list: readonly string[] | undefined) =>
    shuffle(
      rng,
      (list ?? []).filter((s) => s !== answer && subs.has(s)),
    );
  const near = [...close(me?.often_confused), ...close(me?.related)].slice(0, 1);
  const rest = shuffle(
    rng,
    others.filter((s) => !near.includes(s)),
  );
  return shuffle(rng, [answer, ...near, ...rest].slice(0, PRACTICE_OPTIONS));
}

/**
 * Build the next round, or `null` when the filter leaves no eligible track.
 *
 * - Only catalogue tracks whose answer is a known subgenre (and inside the filter) are used.
 * - A track is not repeated within the last {@link RECENT_WINDOW} rounds. With a small pool the
 *   window shrinks to `pool − 1`, so a round is always possible and the oldest track comes back first.
 * - The answer subgenre is chosen first (so big subgenres are not asked more often) and is not the
 *   same as the previous round's when another is available.
 */
export function buildRound(input: RoundInput): PracticeRound | null {
  const { tracks, subgenres, filter, recent } = input;
  const subs = new Map(subgenres.map((s) => [s.slug, s]));
  if (filter.kind === 'pair' && (!subs.has(filter.a) || !subs.has(filter.b))) return null;
  const allowed = (answer: string) =>
    subs.has(answer) && (filter.kind === 'all' || answer === filter.a || answer === filter.b);

  const pool = [...tracks]
    .filter((t) => allowed(t.answer))
    .sort((x, y) => compareSlugs(x.id, y.id));
  if (pool.length === 0) return null;

  const window = Math.min(RECENT_WINDOW, pool.length - 1);
  const skip = new Set(window > 0 ? recent.slice(-window) : []);
  const fresh = pool.filter((t) => !skip.has(t.id));

  const lastId = recent[recent.length - 1];
  const lastAnswer = lastId === undefined ? undefined : tracks.find((t) => t.id === lastId)?.answer;

  const byAnswer = new Map<string, PracticeTrack[]>();
  for (const t of fresh) byAnswer.set(t.answer, [...(byAnswer.get(t.answer) ?? []), t]);
  let answers = [...byAnswer.keys()].sort(compareSlugs);
  if (answers.length > 1 && lastAnswer !== undefined) {
    answers = answers.filter((a) => a !== lastAnswer);
  }

  const rng = seededRng(input.seed);
  const answer = pick(rng, answers);
  const track = answer === undefined ? undefined : pick(rng, byAnswer.get(answer) ?? []);
  if (answer === undefined || !track) return null;

  const hint = pick(rng, subs.get(answer)?.cues ?? []) ?? null;
  return {
    trackId: track.id,
    ...(track.title !== undefined && { title: track.title }),
    ...(track.artist !== undefined && { artist: track.artist }),
    providers: track.providers,
    answer,
    options: buildOptions(answer, filter, subs, rng),
    hint,
  };
}
