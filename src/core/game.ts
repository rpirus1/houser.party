/**
 * Daily "Name this subgenre" game generator (decisions D5, D8, D17, D28). Pure and deterministic:
 * the same date and the same input always give the same game, whatever order the input arrives in.
 *
 * A day has 5 rounds. Each round is one track, its D17 answer and 3 distractors, so 4 shuffled
 * options, plus one hint cue from the answer subgenre. Difficulty ramps across the day:
 *
 * - **easy** (rounds 1–2): distractors far away in DNA and unrelated to the answer.
 * - **medium** (round 3): one `related` distractor, the other two unrelated.
 * - **hard** (rounds 4–5): `often_confused` first, then the nearest DNA.
 *
 * Constraints, from the most to the least important. When supply is too low, the least important
 * gives way first and the day carries a warning:
 *
 * 1. No two rounds on a day share an answer (`duplicate-answer`).
 * 2. No track is used again within {@link REPEAT_WINDOW_DAYS} days (`repeat-window-relaxed`).
 * 3. No subgenre is the answer more than {@link BALANCE_MAX_PER_WINDOW} times in any
 *    {@link BALANCE_WINDOW_DAYS}-day window, raised to the smallest cap the catalogue can meet
 *    (see {@link balanceCap}) (`balance-relaxed`).
 */
import { gameEligibility } from './eligibility';
import type { SubgenreLabel } from './dna';
import { dnaSimilarity } from './match';
import { pick, sample, seededRng, shuffle, type Rng } from './seed';
import { compareSlugs, type Dna } from './types';

// ------------------------------------------------------------------ constants

export const GAME_VERSION = 1;
export const ROUNDS_PER_DAY = 5;
export const OPTIONS_PER_ROUND = 4;
/** Fewer eligible tracks than this and there is no game. */
export const MIN_ELIGIBLE_TRACKS = ROUNDS_PER_DAY;
/** A track used on day D is not used again on days D+1 … D+14. */
export const REPEAT_WINDOW_DAYS = 14;
/** Rolling window for the answer balance: the day itself and the 6 days before it. */
export const BALANCE_WINDOW_DAYS = 7;
export const BALANCE_MAX_PER_WINDOW = 2;
/**
 * `generateRange` always generates from here, so day N gets the same history (and the same game)
 * whichever day the build runs on.
 */
export const GAME_EPOCH = '2026-11-01';

export type Difficulty = 'easy' | 'medium' | 'hard';

export const DIFFICULTY_RAMP: readonly Difficulty[] = ['easy', 'easy', 'medium', 'hard', 'hard'];

// ---------------------------------------------------------------------- types

export interface TrackProviders {
  readonly deezer_id?: number;
  readonly itunes_id?: number;
  readonly isrc?: string;
}

/** A track as the generator sees it. Eligibility (D17) is checked here, not by the caller. */
export interface GameTrack {
  readonly id: string;
  readonly title?: string;
  readonly artist?: string;
  readonly providers?: TrackProviders;
  readonly labels: readonly SubgenreLabel[];
}

export interface GameSubgenre {
  readonly slug: string;
  readonly dna: Dna;
  /** Cue texts; one becomes the round's hint. */
  readonly cues: readonly string[];
  readonly related: readonly string[];
  readonly often_confused: readonly string[];
}

export interface GameRound {
  readonly trackId: string;
  readonly title?: string;
  readonly artist?: string;
  readonly providers: TrackProviders;
  /** Subgenre slug. */
  readonly answer: string;
  /** 4 distinct slugs, shuffled, one of them the answer. */
  readonly options: readonly string[];
  readonly difficulty: Difficulty;
  /** A cue text from the answer subgenre; `null` if it has none. */
  readonly hint: string | null;
}

export interface DailyGame {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly version: typeof GAME_VERSION;
  readonly rounds: readonly GameRound[];
}

/** What the generator needs to know about an earlier day. A {@link DailyGame} fits. */
export interface PastDay {
  readonly date: string;
  readonly rounds: readonly { readonly trackId: string; readonly answer: string }[];
}

export interface GameInput {
  readonly tracks: readonly GameTrack[];
  readonly subgenres: readonly GameSubgenre[];
  /** Earlier days, any order. Only the last {@link REPEAT_WINDOW_DAYS} days matter. */
  readonly history?: readonly PastDay[];
}

export type GameWarningCode = 'balance-relaxed' | 'repeat-window-relaxed' | 'duplicate-answer';

export interface GameWarning {
  readonly date: string;
  readonly code: GameWarningCode;
  readonly message: string;
}

export interface GeneratedDay {
  readonly game: DailyGame;
  /** Constraints that had to give way on this day. Empty on a healthy catalogue. */
  readonly warnings: readonly GameWarning[];
}

export class GameInputError extends Error {
  override name = 'GameInputError';
}

// ---------------------------------------------------------------------- dates

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function dateToDay(date: string): number {
  const ms = DATE_RE.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) {
    throw new GameInputError(`invalid date "${date}" (expected YYYY-MM-DD)`);
  }
  return ms / DAY_MS;
}

const dayToDate = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** `date` plus `days` (may be negative), as `YYYY-MM-DD` in UTC. */
export function addDays(date: string, days: number): string {
  return dayToDate(dateToDay(date) + days);
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: string, b: string): number {
  return dateToDay(b) - dateToDay(a);
}

// ------------------------------------------------------------------ catalogue

export interface EligibleTrack {
  readonly track: GameTrack;
  readonly answer: string;
}

/**
 * Tracks the game may use: D17-eligible with an answer in `subgenres`, sorted by id. A duplicate
 * id keeps its first occurrence in id order.
 */
export function eligibleTracks(
  tracks: readonly GameTrack[],
  subgenres: readonly GameSubgenre[],
): EligibleTrack[] {
  const known = new Set(subgenres.map((s) => s.slug));
  const seen = new Set<string>();
  const out: EligibleTrack[] = [];
  for (const track of [...tracks].sort((a, b) => compareSlugs(a.id, b.id))) {
    if (seen.has(track.id)) continue;
    const { answer } = gameEligibility(track.labels, { knownSubgenres: known });
    if (answer === null) continue;
    seen.add(track.id);
    out.push({ track, answer });
  }
  return out;
}

/**
 * Highest number of times one subgenre may be the answer in a balance window. Normally
 * {@link BALANCE_MAX_PER_WINDOW}; when there are too few answerable subgenres to fill a window
 * under that cap (17 × 2 = 34 < 35 rounds), the smallest cap that can be met.
 */
export function balanceCap(answerableSubgenres: number): number {
  const slots = ROUNDS_PER_DAY * BALANCE_WINDOW_DAYS;
  return Math.max(BALANCE_MAX_PER_WINDOW, Math.ceil(slots / Math.max(1, answerableSubgenres)));
}

interface Catalogue {
  readonly subgenres: ReadonlyMap<string, GameSubgenre>;
  readonly slugs: readonly string[];
  /** answer slug → its eligible tracks, by id. Only subgenres with tracks appear. */
  readonly tracksByAnswer: ReadonlyMap<string, readonly GameTrack[]>;
  readonly trackCount: number;
}

function buildCatalogue(input: GameInput): Catalogue {
  const sorted = [...input.subgenres].sort((a, b) => compareSlugs(a.slug, b.slug));
  const subgenres = new Map<string, GameSubgenre>();
  for (const s of sorted) if (!subgenres.has(s.slug)) subgenres.set(s.slug, s);
  if (subgenres.size < OPTIONS_PER_ROUND) {
    throw new GameInputError(
      `need at least ${OPTIONS_PER_ROUND} subgenres for ${OPTIONS_PER_ROUND} options (got ${subgenres.size})`,
    );
  }
  const eligible = eligibleTracks(input.tracks, sorted);
  if (eligible.length < MIN_ELIGIBLE_TRACKS) {
    throw new GameInputError(
      `need at least ${MIN_ELIGIBLE_TRACKS} eligible tracks (got ${eligible.length})`,
    );
  }
  const tracksByAnswer = new Map<string, GameTrack[]>();
  for (const { track, answer } of eligible) {
    tracksByAnswer.set(answer, [...(tracksByAnswer.get(answer) ?? []), track]);
  }
  return { subgenres, slugs: [...subgenres.keys()], tracksByAnswer, trackCount: eligible.length };
}

// ---------------------------------------------------------------- distractors

/** Undirected: either side listing the other counts. */
function linked(
  a: GameSubgenre,
  b: GameSubgenre,
  keys: readonly ('related' | 'often_confused')[],
): boolean {
  return keys.some((k) => a[k].includes(b.slug) || b[k].includes(a.slug));
}

/** DNA distance in [0, 2]: 1 − cosine similarity of centred DNA (`core/match`). */
export function dnaDistance(a: Dna, b: Dna): number {
  return 1 - dnaSimilarity(a, b);
}

function byDistance(answer: GameSubgenre, pool: readonly GameSubgenre[], far: boolean) {
  return [...pool].sort((x, y) => {
    const dx = dnaDistance(answer.dna, x.dna);
    const dy = dnaDistance(answer.dna, y.dna);
    return (far ? dy - dx : dx - dy) || compareSlugs(x.slug, y.slug);
  });
}

/** Distractor slugs for one round. Always {@link OPTIONS_PER_ROUND} − 1 distinct slugs. */
export function chooseDistractors(
  answer: GameSubgenre,
  all: readonly GameSubgenre[],
  difficulty: Difficulty,
  rng: Rng,
): string[] {
  const need = OPTIONS_PER_ROUND - 1;
  const pool = all.filter((s) => s.slug !== answer.slug);
  const unrelated = pool.filter((s) => !linked(answer, s, ['related', 'often_confused']));
  const chosen: GameSubgenre[] = [];
  const take = (items: readonly GameSubgenre[]) => {
    for (const s of items) {
      if (chosen.length >= need) return;
      if (!chosen.includes(s)) chosen.push(s);
    }
  };

  if (difficulty === 'easy') {
    // Random 3 from the farther half of the unrelated subgenres.
    const far = byDistance(answer, unrelated, true);
    take(sample(rng, far.slice(0, Math.max(need, Math.ceil(far.length / 2))), need));
    take(byDistance(answer, pool, true));
  } else if (difficulty === 'medium') {
    const related = pool.filter((s) => linked(answer, s, ['related']));
    const confused = pool.filter((s) => linked(answer, s, ['often_confused']));
    // One related subgenre (nearest confusable one if it has none), then two unrelated ones.
    take(
      related.length > 0
        ? sample(rng, related, 1)
        : byDistance(answer, confused, false).slice(0, 1),
    );
    take(sample(rng, unrelated, need));
    take(byDistance(answer, pool, true));
  } else {
    const confused = pool.filter((s) => linked(answer, s, ['often_confused']));
    take(sample(rng, confused, need));
    take(byDistance(answer, pool, false));
  }
  return chosen.map((s) => s.slug);
}

// ------------------------------------------------------------------ selection

/** Lexicographic comparison of numeric keys. */
function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Items whose key is the smallest, then one of them at random. */
function pickMin<T>(rng: Rng, items: readonly T[], key: (item: T) => readonly number[]): T {
  const keyed = items.map((item) => ({ item, k: key(item) }));
  let best = keyed[0]?.k ?? [];
  for (const { k } of keyed) if (compareKeys(k, best) < 0) best = k;
  const ties = keyed.filter(({ k }) => compareKeys(k, best) === 0).map(({ item }) => item);
  return pick(rng, ties) as T;
}

/**
 * One day's game. `input.history` should hold the earlier days (a {@link DailyGame} works as a
 * {@link PastDay}); days on or after `date` are ignored.
 *
 * @throws GameInputError for an invalid date, fewer than 4 subgenres or fewer than 5 eligible
 *   tracks. Any larger catalogue gives a game, with warnings when constraints had to give way.
 */
export function generateDay(date: string, input: GameInput): GeneratedDay {
  const today = dateToDay(date);
  const catalogue = buildCatalogue(input);
  const rng = seededRng(`houser-daily:v${GAME_VERSION}:${date}`);
  const cap = balanceCap(catalogue.tracksByAnswer.size);

  // How many days ago each track was last used (1 = yesterday) and the answer counts in the
  // balance window, from the history.
  const lastUsed = new Map<string, number>();
  const answerCount = new Map<string, number>();
  for (const day of input.history ?? []) {
    const ago = today - dateToDay(day.date);
    if (ago < 1) continue;
    for (const r of day.rounds) {
      lastUsed.set(r.trackId, Math.min(lastUsed.get(r.trackId) ?? Infinity, ago));
      if (ago < BALANCE_WINDOW_DAYS)
        answerCount.set(r.answer, (answerCount.get(r.answer) ?? 0) + 1);
    }
  }
  const inRepeatWindow = (t: GameTrack) => (lastUsed.get(t.id) ?? Infinity) <= REPEAT_WINDOW_DAYS;

  const usedTracks = new Set<string>();
  const usedAnswers = new Set<string>();
  const warnings: GameWarning[] = [];
  const warn = (code: GameWarningCode, message: string) => {
    if (!warnings.some((w) => w.code === code && w.message === message)) {
      warnings.push({ date, code, message });
    }
  };
  const rounds: GameRound[] = [];
  const all = [...catalogue.subgenres.values()];

  for (const difficulty of DIFFICULTY_RAMP) {
    const unusedTracks = (slug: string) =>
      (catalogue.tracksByAnswer.get(slug) ?? []).filter((t) => !usedTracks.has(t.id));
    const answerable = catalogue.slugs.filter((s) => unusedTracks(s).length > 0);

    // Subgenre first (so a subgenre with many tracks is not picked more often), then a track.
    const answer = pickMin(rng, answerable, (slug) => {
      const count = answerCount.get(slug) ?? 0;
      return [
        usedAnswers.has(slug) ? 1 : 0,
        unusedTracks(slug).some((t) => !inRepeatWindow(t)) ? 0 : 1,
        count >= cap ? 1 : 0,
        // Under the cap, all counts below the normal cap are equal, so the pick stays varied.
        Math.max(0, count - (BALANCE_MAX_PER_WINDOW - 1)),
      ];
    });
    const track = pickMin(rng, unusedTracks(answer), (t) => [
      inRepeatWindow(t) ? 1 : 0,
      // When every track is recent, prefer the one used longest ago.
      inRepeatWindow(t) ? -(lastUsed.get(t.id) ?? 0) : 0,
    ]);

    if (usedAnswers.has(answer)) {
      warn('duplicate-answer', `"${answer}" is the answer in more than one round`);
    }
    if (inRepeatWindow(track)) {
      warn(
        'repeat-window-relaxed',
        `track "${track.id}" was used ${lastUsed.get(track.id)} day(s) ago (window ${REPEAT_WINDOW_DAYS})`,
      );
    }
    const count = (answerCount.get(answer) ?? 0) + 1;
    if (count > cap) {
      warn(
        'balance-relaxed',
        `"${answer}" is the answer ${count} times in ${BALANCE_WINDOW_DAYS} days (cap ${cap})`,
      );
    }

    usedTracks.add(track.id);
    usedAnswers.add(answer);
    answerCount.set(answer, count);

    const subgenre = catalogue.subgenres.get(answer) as GameSubgenre;
    const distractors = chooseDistractors(subgenre, all, difficulty, rng);
    rounds.push({
      trackId: track.id,
      ...(track.title !== undefined && { title: track.title }),
      ...(track.artist !== undefined && { artist: track.artist }),
      providers: { ...track.providers },
      answer,
      options: shuffle(rng, [answer, ...distractors]),
      difficulty,
      hint: pick(rng, subgenre.cues) ?? null,
    });
  }

  return { game: { date, version: GAME_VERSION, rounds }, warnings };
}

export interface RangeOptions {
  /** Defaults to {@link GAME_EPOCH}. */
  readonly epoch?: string;
}

/**
 * `days` consecutive games starting at `from`. Generation always starts at the epoch (or at
 * `from`, if earlier) and threads each day into the next day's history, so the game for a date
 * depends only on the input, never on the day the build ran.
 */
export function generateRange(
  from: string,
  days: number,
  input: GameInput,
  options: RangeOptions = {},
): GeneratedDay[] {
  if (!Number.isInteger(days) || days < 0) {
    throw new GameInputError(`days must be a non-negative integer (got ${days})`);
  }
  const epoch = options.epoch ?? GAME_EPOCH;
  const start = Math.min(dateToDay(epoch), dateToDay(from));
  const end = dateToDay(from) + days;
  let history: PastDay[] = (input.history ?? []).filter((d) => dateToDay(d.date) < start);
  const out: GeneratedDay[] = [];
  for (let day = start; day < end; day++) {
    const date = dayToDate(day);
    const result = generateDay(date, { ...input, history });
    history = [...history.filter((d) => day - dateToDay(d.date) < REPEAT_WINDOW_DAYS), result.game];
    if (day >= dateToDay(from)) out.push(result);
  }
  return out;
}
