/**
 * Share text for the daily game (W2-06, D10). Pure: the island passes in the round results and the
 * site URL, this builds the Wordle-style message.
 *
 *   Houser Daily #12 · 4/5
 *   🟩🟨🟥🟩🟩
 *   https://houser.party/daily/share/4
 *
 * No spoilers: the function never receives a subgenre or track name, so none can leak. The link is
 * one of the 6 static share pages (`/daily/share/0…5`), not a per-result page.
 */
import { GAME_EPOCH, ROUNDS_PER_DAY, daysBetween } from './game';

/** Day #1 is the day the generator starts (`GAME_EPOCH`, D28). Earlier dates give a number < 1. */
export const SHARE_EPOCH = GAME_EPOCH;

/** The part of a round result the share text needs. Structurally a `RoundResult`. */
export interface ShareRound {
  readonly correct: boolean;
  readonly hintUsed: boolean;
}

const GREEN = '🟩';
const YELLOW = '🟨';
const RED = '🟥';

/** 🟩 correct, 🟨 correct with a hint, 🟥 wrong (a hint on a wrong answer changes nothing). */
export const marker = (r: ShareRound): string => (!r.correct ? RED : r.hintUsed ? YELLOW : GREEN);

export const markerRow = (rounds: readonly ShareRound[]): string => rounds.map(marker).join('');

const describeRound = (r: ShareRound, i: number): string =>
  `${i === 0 ? 'Round' : 'round'} ${i + 1} ${!r.correct ? 'wrong' : r.hintUsed ? 'correct with hint' : 'correct'}`;

/** Text equivalent of the row, for screen readers: "Round 1 correct, round 2 wrong, …". */
export const markersLabel = (rounds: readonly ShareRound[]): string =>
  rounds.map(describeRound).join(', ');

export const scoreOf = (rounds: readonly ShareRound[]): number =>
  rounds.filter((r) => r.correct).length;

/** `YYYY-MM-DD` → day number, the epoch day being 1. */
export const dayNumber = (date: string): number => daysBetween(SHARE_EPOCH, date) + 1;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Day number of the device's local calendar day, which is the day the player was given (D8). */
export const localDayNumber = (now: Date): number =>
  dayNumber(`${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);

export const sharePath = (score: number): string => `/daily/share/${score}`;

export function shareText(input: {
  day: number;
  rounds: readonly ShareRound[];
  siteUrl: string;
}): string {
  const score = scoreOf(input.rounds);
  const site = input.siteUrl.replace(/\/+$/, '');
  return [
    `Houser Daily #${input.day} · ${score}/${ROUNDS_PER_DAY}`,
    markerRow(input.rounds),
    `${site}${sharePath(score)}`,
  ].join('\n');
}

/** Milliseconds until the next local midnight (always > 0; DST days are 23 or 25 hours). */
export function msUntilNextLocalDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** "1 h 30 min". Rounds up to the minute, so it never reads 0 while time remains. */
export function formatCountdown(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
