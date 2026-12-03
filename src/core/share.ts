/**
 * Share text for the daily game (W2-06, D10; no emojis since D56). Pure: the island passes in the
 * round results and the site URL, this builds the message: a first-person line, the score and the
 * day, then the link.
 *
 *   My ears went out dancing. 4/5 on Houser Daily #12
 *   https://<site>/daily/share/4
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

export type RoundKind = 'correct' | 'hint' | 'wrong';

/** A round's sticker: correct, correct with a hint, or wrong (a hint on a wrong answer changes nothing). */
export const roundKind = (r: ShareRound): RoundKind =>
  !r.correct ? 'wrong' : r.hintUsed ? 'hint' : 'correct';

/**
 * The first-person line for a score, said by the player (D56). Shared by the share text, the
 * share cards and the share pages, so they always agree.
 */
export function shareLine(score: number, total: number): string {
  if (score >= total) return 'I know my house.';
  if (score === total - 1) return 'My ears went out dancing.';
  if (score >= Math.ceil(total / 2)) return 'I can hear the house.';
  if (score >= 2) return 'I’m still warming up.';
  if (score === 1) return 'I got lost in music.';
  return 'Bold choices today.';
}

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

export interface ShareMessage {
  /** The first line: what the player says, the score and the day. Goes in `navigator.share({ text })`. */
  readonly text: string;
  /** The share-page link. Goes in `navigator.share({ url })`. */
  readonly url: string;
  /** `text` and `url` on two lines: what is copied, and what goes with the image. */
  readonly full: string;
  readonly score: number;
}

export function shareMessage(input: {
  day: number;
  rounds: readonly ShareRound[];
  siteUrl: string;
}): ShareMessage {
  const score = scoreOf(input.rounds);
  const text = `${shareLine(score, ROUNDS_PER_DAY)} ${score}/${ROUNDS_PER_DAY} on Houser Daily #${input.day}`;
  const url = `${input.siteUrl.replace(/\/+$/, '')}${sharePath(score)}`;
  return { text, url, full: `${text}\n${url}`, score };
}

/** The two-line message as one string. */
export const shareText = (input: Parameters<typeof shareMessage>[0]): string =>
  shareMessage(input).full;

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
