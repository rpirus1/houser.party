/**
 * State machine for one practice visit (W2-07). Pure: the island feeds it actions and renders the
 * state; rounds come from `src/core/practice.ts` with a seed built from the session start time.
 *
 *   setup --start--> round --pick--> reveal --next--> round … (unlimited)
 *                      └─hint            └─setup (change filter)
 *
 * The next round is built one step ahead so its preview can be looked up while the player reads
 * the reveal. Recent track ids keep a track from coming back within the window.
 */
import {
  buildRound,
  practiceSeed,
  type PracticeFilter,
  type PracticeRound,
  type PracticeSubgenre,
  type PracticeTrack,
} from '../../core/practice';

export interface PracticeContext {
  readonly tracks: readonly PracticeTrack[];
  readonly subgenres: readonly PracticeSubgenre[];
}

export type PracticePhase = 'setup' | 'round' | 'reveal';

export interface PracticeAnswer {
  readonly answer: string;
  readonly picked: string;
  readonly correct: boolean;
  readonly hintUsed: boolean;
}

export interface PracticeSession {
  readonly phase: PracticePhase;
  readonly filter: PracticeFilter;
  /** Session start (ms), the seed base. */
  readonly startedAt: number;
  /** Rounds started so far (1-based number of the current round; 0 in setup). */
  readonly number: number;
  readonly current: PracticeRound | null;
  /** Built ahead of time; `null` only when there is no pool. */
  readonly next: PracticeRound | null;
  /** Played track ids, oldest first (includes the current round). */
  readonly recent: readonly string[];
  readonly hintShown: boolean;
  /** Answers given this visit. */
  readonly answered: number;
  readonly correct: number;
  /** The answer just given, while in `reveal`. */
  readonly last: PracticeAnswer | null;
  /** The filter left no eligible track. */
  readonly empty: boolean;
}

export type PracticeAction =
  | { type: 'start'; filter: PracticeFilter; now: number }
  | { type: 'hint' }
  | { type: 'pick'; slug: string }
  | { type: 'next' }
  | { type: 'setup' };

export const initialPractice: PracticeSession = {
  phase: 'setup',
  filter: { kind: 'all' },
  startedAt: 0,
  number: 0,
  current: null,
  next: null,
  recent: [],
  hintShown: false,
  answered: 0,
  correct: 0,
  last: null,
  empty: false,
};

export function reducePractice(
  state: PracticeSession,
  action: PracticeAction,
  ctx: PracticeContext,
): PracticeSession {
  const build = (filter: PracticeFilter, startedAt: number, n: number, recent: readonly string[]) =>
    buildRound({
      tracks: ctx.tracks,
      subgenres: ctx.subgenres,
      filter,
      seed: practiceSeed(startedAt, n),
      recent,
    });

  switch (action.type) {
    case 'start': {
      if (state.phase !== 'setup') return state;
      const current = build(action.filter, action.now, 1, []);
      if (!current) return { ...state, filter: action.filter, empty: true };
      const recent = [current.trackId];
      return {
        ...initialPractice,
        phase: 'round',
        filter: action.filter,
        startedAt: action.now,
        number: 1,
        current,
        next: build(action.filter, action.now, 2, recent),
        recent,
      };
    }
    case 'hint':
      return state.phase === 'round' && state.current?.hint ? { ...state, hintShown: true } : state;
    case 'pick': {
      const round = state.current;
      if (state.phase !== 'round' || !round || !round.options.includes(action.slug)) return state;
      const correct = action.slug === round.answer;
      return {
        ...state,
        phase: 'reveal',
        answered: state.answered + 1,
        correct: state.correct + (correct ? 1 : 0),
        last: {
          answer: round.answer,
          picked: action.slug,
          correct,
          hintUsed: state.hintShown,
        },
      };
    }
    case 'next': {
      if (state.phase !== 'reveal') return state;
      // `next` is built a step ahead; if it could not be, try again now.
      const current =
        state.next ?? build(state.filter, state.startedAt, state.number + 1, state.recent);
      if (!current) return { ...state, phase: 'setup', empty: true };
      const recent = [...state.recent, current.trackId].slice(-200);
      const n = state.number + 1;
      return {
        ...state,
        phase: 'round',
        number: n,
        current,
        next: build(state.filter, state.startedAt, n + 1, recent),
        recent,
        hintShown: false,
        last: null,
      };
    }
    case 'setup':
      return state.phase === 'reveal'
        ? { ...state, phase: 'setup', hintShown: false, last: null, current: null, next: null }
        : state;
  }
}
