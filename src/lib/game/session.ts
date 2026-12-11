/**
 * State machine for one play-through of a daily game. Pure: the island feeds it actions and renders
 * the state, so the rules (one answer per round, hint recorded, score) are unit-tested without a DOM.
 *
 *   intro --start--> round --pick--> reveal --next--> round … --next (last)--> done
 *                      └─hint (stays in round)
 */
import type { DailyGame } from '../../core/game';

export type Phase = 'intro' | 'round' | 'reveal' | 'done';

export interface RoundResult {
  readonly picked: string;
  readonly correct: boolean;
  readonly hintUsed: boolean;
}

export interface Session {
  readonly phase: Phase;
  /** Index of the current round (the last one while `phase` is `done`). */
  readonly index: number;
  /** The hint was shown in the current round. */
  readonly hintShown: boolean;
  readonly results: readonly RoundResult[];
}

export type Action =
  | { type: 'start' }
  | { type: 'hint' }
  | { type: 'pick'; slug: string }
  | { type: 'next' }
  /** Continue a paused game (G-01): only from the intro, with a session read by saved-session.ts. */
  | { type: 'restore'; session: Session };

export const initialSession: Session = { phase: 'intro', index: 0, hintShown: false, results: [] };

export function reduce(state: Session, action: Action, game: DailyGame): Session {
  const round = game.rounds[state.index];
  switch (action.type) {
    case 'restore':
      return state.phase === 'intro' ? action.session : state;
    case 'start':
      return state.phase === 'intro' && round ? { ...state, phase: 'round' } : state;
    case 'hint':
      return state.phase === 'round' && round?.hint ? { ...state, hintShown: true } : state;
    case 'pick': {
      if (state.phase !== 'round' || !round || !round.options.includes(action.slug)) return state;
      const result: RoundResult = {
        picked: action.slug,
        correct: action.slug === round.answer,
        hintUsed: state.hintShown,
      };
      return { ...state, phase: 'reveal', results: [...state.results, result] };
    }
    case 'next': {
      if (state.phase !== 'reveal') return state;
      const last = state.index >= game.rounds.length - 1;
      return last
        ? { ...state, phase: 'done' }
        : { phase: 'round', index: state.index + 1, hintShown: false, results: state.results };
    }
  }
}

export const score = (results: readonly RoundResult[]): number =>
  results.filter((r) => r.correct).length;

export const hintsUsed = (results: readonly RoundResult[]): number =>
  results.filter((r) => r.hintUsed).length;
