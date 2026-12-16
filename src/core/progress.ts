/**
 * A guest's progress on their own device (W2-07; D14, D17, D20, D35). Pure state and reducers: no
 * storage, no clock, no framework. `src/lib/progress` loads and saves it; the islands call the
 * reducers through that store.
 *
 * Shape (version 2):
 *
 *   { version, firstPlayed, days: { [localDate]: { score, rounds[] } }, ear, taste, likes }
 *
 * - `days` holds completed **daily** games only. A day's presence is what makes the streak.
 * - `ear` is accuracy per subgenre from the daily and from practice (D14: accuracy only).
 * - `taste` and `likes` come from "I like this" taps (D14: likes only). Neither ever feeds the other.
 *
 * Every function returns a new state, or the same object when nothing changed. Dates are local
 * calendar dates (`YYYY-MM-DD`) supplied by the caller, so tests never depend on a clock.
 *
 * Versions: **v1** (prototype shape) had no `likes`/`taste` and no `hint` on rounds. Unknown
 * versions and corrupt data reset to {@link EMPTY_PROGRESS} (never throw), see {@link parseProgress}.
 */
import type { EventFirstPlayBucket, EventStreakBucket } from './analytics-event';
import { addDays, daysBetween } from './game';
import {
  EMPTY_EAR_PROFILE,
  EMPTY_TASTE,
  recordAnswer,
  updateTaste,
  type EarProfile,
  type TasteState,
} from './profile';
import { isDna, type Dna } from './types';

export const PROGRESS_VERSION = 2;
/** Most days kept. The streak shown is capped by this too. */
export const MAX_DAYS = 365;
/** Most likes kept (oldest dropped first). */
export const MAX_LIKES = 500;

export interface RoundRecord {
  /** The round's true subgenre slug. */
  readonly answer: string;
  readonly picked: string;
  readonly correct: boolean;
  /** A hint was shown in this round. */
  readonly hint: boolean;
}

export interface DayRecord {
  readonly score: number;
  readonly rounds: readonly RoundRecord[];
}

export interface LikeRecord {
  readonly trackId: string;
  /** The track's subgenre (the round's answer). */
  readonly subgenre: string;
}

export interface ProgressState {
  readonly version: typeof PROGRESS_VERSION;
  /** Local date of the first game, practice round or like; `null` until then. */
  readonly firstPlayed: string | null;
  readonly days: Readonly<Record<string, DayRecord>>;
  readonly ear: EarProfile;
  readonly taste: TasteState;
  /** Oldest first. */
  readonly likes: readonly LikeRecord[];
}

export const EMPTY_PROGRESS: ProgressState = Object.freeze({
  version: PROGRESS_VERSION,
  firstPlayed: null,
  days: Object.freeze({}),
  ear: EMPTY_EAR_PROFILE,
  taste: EMPTY_TASTE,
  likes: Object.freeze([]) as readonly LikeRecord[],
});

/** DNA of a subgenre, or `undefined` if it is no longer known. */
export type DnaLookup = (subgenre: string) => Dna | undefined;

// ---------------------------------------------------------------------------------- dates

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date in `YYYY-MM-DD` form. */
export function isLocalDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  try {
    return addDays(value, 0) === value;
  } catch {
    return false;
  }
}

const earliest = (a: string | null, b: string): string => (a === null || b < a ? b : a);

/** The latest {@link MAX_DAYS} days of a record keyed by date. */
function keepLatest<T>(days: Readonly<Record<string, T>>): Record<string, T> {
  const keys = Object.keys(days).sort();
  return Object.fromEntries(
    keys.slice(Math.max(0, keys.length - MAX_DAYS)).map((k) => [k, days[k] as T]),
  );
}

// --------------------------------------------------------------------------------- reducers

/**
 * Record a finished daily game. A day already recorded is left alone, so a replay or a second tab
 * cannot double count. Feeds the ear profile (D14); never taste.
 */
export function recordDay(
  state: ProgressState,
  date: string,
  rounds: readonly RoundRecord[],
): ProgressState {
  if (!isLocalDate(date) || rounds.length === 0 || state.days[date]) return state;
  const score = rounds.filter((r) => r.correct).length;
  let ear = state.ear;
  for (const r of rounds) ear = recordAnswer(ear, r.answer, r.correct);

  const days = keepLatest({ ...state.days, [date]: { score, rounds: [...rounds] } });
  return { ...state, firstPlayed: earliest(state.firstPlayed, date), days, ear };
}

/** Record one practice answer. Counts for the ear profile only: no day, no streak (D14). */
export function recordPracticeRound(
  state: ProgressState,
  round: { readonly answer: string; readonly correct: boolean },
  today: string,
): ProgressState {
  return {
    ...state,
    firstPlayed: isLocalDate(today) ? earliest(state.firstPlayed, today) : state.firstPlayed,
    ear: recordAnswer(state.ear, round.answer, round.correct),
  };
}

export const isLiked = (state: ProgressState, trackId: string): boolean =>
  state.likes.some((l) => l.trackId === trackId);

/** Taste from scratch: every like, oldest first, one signal each. */
function tasteFromLikes(likes: readonly LikeRecord[], dnaOf: DnaLookup): TasteState {
  return likes.reduce((taste, l) => {
    const dna = dnaOf(l.subgenre);
    return dna ? updateTaste(taste, { kind: 'like', dna, mix: { [l.subgenre]: 1 } }) : taste;
  }, EMPTY_TASTE);
}

/** Like a track: a taste signal for its subgenre. Liking twice is a no-op. */
export function like(
  state: ProgressState,
  record: LikeRecord,
  dnaOf: DnaLookup,
  today: string,
): ProgressState {
  if (isLiked(state, record.trackId)) return state;
  const dna = dnaOf(record.subgenre);
  const taste = dna
    ? updateTaste(state.taste, { kind: 'like', dna, mix: { [record.subgenre]: 1 } })
    : state.taste;
  const likes = [...state.likes, { trackId: record.trackId, subgenre: record.subgenre }];
  return {
    ...state,
    firstPlayed: isLocalDate(today) ? earliest(state.firstPlayed, today) : state.firstPlayed,
    taste,
    likes: likes.slice(Math.max(0, likes.length - MAX_LIKES)),
  };
}

/** Remove a like. Taste is rebuilt from the remaining likes, because a decayed mean cannot be undone. */
export function unlike(state: ProgressState, trackId: string, dnaOf: DnaLookup): ProgressState {
  if (!isLiked(state, trackId)) return state;
  const likes = state.likes.filter((l) => l.trackId !== trackId);
  return { ...state, likes, taste: tasteFromLikes(likes, dnaOf) };
}

// ----------------------------------------------------------------------------------- derived

export interface Streak {
  /** Consecutive local dates with a completed daily, ending today (or yesterday: still alive). */
  readonly current: number;
  /** Longest run among the kept days. */
  readonly best: number;
}

/**
 * Streak of consecutive local dates with a completed daily. Today not played yet keeps yesterday's
 * run alive; a missed day resets it. A day after `today` (device clock moved back) is ignored.
 */
export function streak(state: ProgressState, today: string): Streak {
  const dates = Object.keys(state.days).sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of dates) {
    run = prev !== null && daysBetween(prev, d) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }

  if (!isLocalDate(today)) return { current: 0, best };
  let cursor = state.days[today] ? today : addDays(today, -1);
  let current = 0;
  while (state.days[cursor]) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, best };
}

export const daysPlayed = (state: ProgressState): number => Object.keys(state.days).length;

/** Whole days since the first play; 0 before any play, and never negative. */
export function daysSinceFirstPlay(state: ProgressState, today: string): number {
  if (state.firstPlayed === null || !isLocalDate(today)) return 0;
  return Math.max(0, daysBetween(state.firstPlayed, today));
}

/** Coarse retention bucket sent with `game_start` (D35): no date, no id. */
export function firstPlayBucket(days: number): EventFirstPlayBucket {
  if (!(days >= 1)) return '0';
  if (days < 2) return '1';
  if (days < 7) return '2-6';
  if (days < 30) return '7-29';
  return '30+';
}

/** Coarse current-streak bucket sent with `game_complete` (MET-01, D71): no dates leave the device. */
export function streakBucket(current: number): EventStreakBucket {
  if (!(current >= 2)) return '1';
  if (current < 3) return '2';
  if (current < 7) return '3-6';
  if (current < 14) return '7-13';
  if (current < 30) return '14-29';
  return '30+';
}

// ------------------------------------------------------------------------------- parse / migrate

export type ParseStatus = 'ok' | 'migrated' | 'empty' | 'reset';

export interface ParseResult {
  readonly state: ProgressState;
  readonly status: ParseStatus;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isWeight = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 120;

function validRound(v: unknown): v is RoundRecord {
  return (
    isObj(v) &&
    isText(v['answer']) &&
    isText(v['picked']) &&
    typeof v['correct'] === 'boolean' &&
    typeof v['hint'] === 'boolean'
  );
}

function validDays(v: unknown): Record<string, DayRecord> | null {
  if (!isObj(v)) return null;
  const out: Record<string, DayRecord> = {};
  for (const [date, day] of Object.entries(v)) {
    if (!isLocalDate(date) || !isObj(day)) return null;
    const rounds = day['rounds'];
    if (!Array.isArray(rounds) || rounds.length === 0 || !rounds.every(validRound)) return null;
    const score = day['score'];
    if (!isCount(score) || score > rounds.length) return null;
    out[date] = { score, rounds: rounds.map((r) => ({ ...r })) };
  }
  return keepLatest(out);
}

function validEar(v: unknown): EarProfile | null {
  if (!isObj(v)) return null;
  const out: Record<string, { correct: number; total: number }> = {};
  for (const [slug, stat] of Object.entries(v)) {
    if (!isText(slug) || !isObj(stat)) return null;
    const { correct, total } = stat;
    if (!isCount(correct) || !isCount(total) || correct > total) return null;
    out[slug] = { correct, total };
  }
  return out;
}

function validTaste(v: unknown): TasteState | null {
  if (!isObj(v)) return null;
  const { dna, mix, weight, mixWeight, count } = v;
  if (dna !== null && !isDna(dna)) return null;
  if (
    !isObj(mix) ||
    !Object.values(mix).every((s) => typeof s === 'number' && s > 0 && Number.isFinite(s))
  ) {
    return null;
  }
  if (!isWeight(weight) || !isWeight(mixWeight) || !isCount(count)) return null;
  return {
    dna: dna === null ? null : { ...dna },
    mix: { ...(mix as Record<string, number>) },
    weight,
    mixWeight,
    count,
  };
}

function validLikes(v: unknown): LikeRecord[] | null {
  if (!Array.isArray(v)) return null;
  const out: LikeRecord[] = [];
  for (const l of v) {
    if (!isObj(l) || !isText(l['trackId']) || !isText(l['subgenre'])) return null;
    out.push({ trackId: l['trackId'], subgenre: l['subgenre'] });
  }
  return out.slice(Math.max(0, out.length - MAX_LIKES));
}

const validFirstPlayed = (v: unknown): string | null | undefined =>
  v === null ? null : isLocalDate(v) ? v : undefined;

/** v1 → v2: rounds gain `hint: false`; `likes` and `taste` start empty. */
function migrateV1(raw: Obj): Obj {
  const days: Obj = {};
  if (isObj(raw['days'])) {
    for (const [date, day] of Object.entries(raw['days'])) {
      if (!isObj(day) || !Array.isArray(day['rounds'])) {
        days[date] = day; // left as is: validation below rejects it
        continue;
      }
      days[date] = {
        ...day,
        rounds: day['rounds'].map((r) => (isObj(r) ? { hint: false, ...r } : r)),
      };
    }
  } else {
    days['\u0000'] = raw['days']; // not an object: make validation fail
  }
  return { ...raw, version: 2, days, likes: [], taste: EMPTY_TASTE };
}

function validateCurrent(raw: Obj): ProgressState | null {
  const firstPlayed = validFirstPlayed(raw['firstPlayed']);
  const days = validDays(raw['days']);
  const ear = validEar(raw['ear']);
  const taste = validTaste(raw['taste']);
  const likes = validLikes(raw['likes']);
  if (firstPlayed === undefined || !days || !ear || !taste || !likes) return null;
  return { version: PROGRESS_VERSION, firstPlayed, days, ear, taste, likes };
}

/**
 * Turn whatever was stored (already `JSON.parse`d) into a valid state. `null`/`undefined` is a new
 * visitor (`empty`). An older version is migrated (`migrated`); anything unknown, from a newer
 * version, or corrupt resets to empty (`reset`). It never throws.
 */
export function parseProgress(raw: unknown): ParseResult {
  if (raw === null || raw === undefined) return { state: EMPTY_PROGRESS, status: 'empty' };
  const reset: ParseResult = { state: EMPTY_PROGRESS, status: 'reset' };
  if (!isObj(raw)) return reset;
  const version = raw['version'];

  if (version === 1) {
    const state = validateCurrent(migrateV1(raw));
    return state ? { state, status: 'migrated' } : reset;
  }
  if (version === PROGRESS_VERSION) {
    const state = validateCurrent(raw);
    return state ? { state, status: 'ok' } : reset;
  }
  return reset;
}
