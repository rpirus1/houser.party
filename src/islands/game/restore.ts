/** Converting between a finished game's session and the stored day record (W2-07). */
import type { DailyGame } from '../../core/game';
import type { DayRecord, RoundRecord } from '../../core/progress';
import { initialSession, type RoundResult, type Session } from '../../lib/game/session';

/** The rounds of a finished session as stored: the answer is the round's true subgenre. */
export function toRecords(game: DailyGame, results: readonly RoundResult[]): RoundRecord[] {
  return results.flatMap((r, i) => {
    const round = game.rounds[i];
    return round
      ? [{ answer: round.answer, picked: r.picked, correct: r.correct, hint: r.hintUsed }]
      : [];
  });
}

/**
 * The finished session for a day that is already recorded, so a reload opens on the result screen
 * instead of replaying the daily. `null` when the day is not recorded, or when the stored answers
 * do not match today's file (the game was rebuilt after a redeploy, D28): the player then plays it,
 * and the first record stays (a day is recorded once).
 */
export function restoreSession(game: DailyGame, day: DayRecord | undefined): Session | null {
  if (!day || day.rounds.length !== game.rounds.length) return null;
  if (!day.rounds.every((r, i) => r.answer === game.rounds[i]?.answer)) return null;
  return {
    ...initialSession,
    phase: 'done',
    index: game.rounds.length - 1,
    results: day.rounds.map((r) => ({ picked: r.picked, correct: r.correct, hintUsed: r.hint })),
  };
}
