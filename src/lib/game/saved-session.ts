/**
 * A game left half-way is paused on the device and can be resumed within an hour (G-01, D65).
 * Kept in `localStorage['houser:daily:session']` as
 * `{ v: 1, date, answers, session, savedAt }`:
 *
 *   - `answers` is the day's round answers in order, so a game rebuilt after a redeploy (D28)
 *     never restores onto other tracks;
 *   - `session` is the state machine's state (only `round` or `reveal` are ever stored);
 *   - `savedAt` (ms) is the time of the last action, so the hour counts from the last action.
 *
 * Pure apart from the storage adapter and the `now` it is given: no clock, no DOM. Anything that
 * does not check out is discarded, never repaired.
 */
import type { DailyGame } from '../../core/game';
import type { ProgressStorage } from '../progress/storage';
import type { RoundResult, Session } from './session';

export const SESSION_KEY = 'houser:daily:session';
/** A saved game older than this (since the last action) starts fresh. */
export const RESUME_WINDOW_MS = 60 * 60 * 1000;

interface Saved {
  v: 1;
  date: string;
  answers: string[];
  session: Session;
  savedAt: number;
}

const answersOf = (game: DailyGame): string[] => game.rounds.map((r) => r.answer);

function validResult(r: unknown): r is RoundResult {
  if (typeof r !== 'object' || r === null) return false;
  const o = r as Record<string, unknown>;
  return (
    typeof o['picked'] === 'string' &&
    typeof o['correct'] === 'boolean' &&
    typeof o['hintUsed'] === 'boolean'
  );
}

/** A session worth saving: mid-game, with results that match the phase. */
function validSession(s: unknown, rounds: number): s is Session {
  if (typeof s !== 'object' || s === null) return false;
  const o = s as Record<string, unknown>;
  const { phase, index, hintShown, results } = o;
  if (phase !== 'round' && phase !== 'reveal') return false;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= rounds) {
    return false;
  }
  if (typeof hintShown !== 'boolean') return false;
  if (!Array.isArray(results) || !results.every(validResult)) return false;
  // Round N has N earlier answers; its reveal has N + 1.
  return results.length === (phase === 'round' ? index : index + 1);
}

/** Store the session (a `round` or `reveal`) with the time of this action. Never throws. */
export function saveSession(
  storage: ProgressStorage,
  game: DailyGame,
  session: Session,
  now: number,
): void {
  if (session.phase !== 'round' && session.phase !== 'reveal') return;
  const saved: Saved = { v: 1, date: game.date, answers: answersOf(game), session, savedAt: now };
  storage.write(JSON.stringify(saved));
}

export function clearSavedSession(storage: ProgressStorage): void {
  storage.remove();
}

/**
 * The paused session for this game, or `null` (and the stale entry removed) when there is none,
 * it is for another date or other tracks, it is an hour old, or it is not a valid mid-game state.
 */
export function loadSavedSession(
  storage: ProgressStorage,
  game: DailyGame,
  now: number,
): Session | null {
  const raw = storage.read();
  if (raw === null) return null;
  const session = parse(raw, game, now);
  if (!session) storage.remove();
  return session;
}

function parse(raw: string, game: DailyGame, now: number): Session | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o['v'] !== 1 || o['date'] !== game.date) return null;
  const answers = answersOf(game);
  const saved = o['answers'];
  if (
    !Array.isArray(saved) ||
    saved.length !== answers.length ||
    !saved.every((a, i) => a === answers[i])
  ) {
    return null;
  }
  const savedAt = o['savedAt'];
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  // A clock set back (savedAt in the future) also counts as too old: nothing to trust.
  const age = now - savedAt;
  if (age < 0 || age >= RESUME_WINDOW_MS) return null;
  const session = o['session'];
  return validSession(session, game.rounds.length) ? session : null;
}
