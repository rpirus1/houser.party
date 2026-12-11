import { describe, expect, it } from 'vitest';
import type { DailyGame } from '../../core/game';
import type { ProgressStorage } from '../progress/storage';
import {
  RESUME_WINDOW_MS,
  SESSION_KEY,
  clearSavedSession,
  loadSavedSession,
  saveSession,
} from './saved-session';
import { initialSession, type Session } from './session';

const game: DailyGame = {
  date: '2026-12-11',
  version: 1,
  rounds: ['a', 'b', 'c'].map((answer, n) => ({
    trackId: `t${n}`,
    providers: {},
    answer,
    options: ['a', 'b', 'c', 'd'],
    difficulty: 'easy' as const,
    hint: null,
  })),
};

function memory(initial: string | null = null) {
  let value = initial;
  const s: ProgressStorage & { value: () => string | null } = {
    available: true,
    read: () => value,
    write: (v) => ((value = v), true),
    remove: () => ((value = null), true),
    value: () => value,
  };
  return s;
}

const T0 = Date.parse('2026-12-11T10:00:00Z');
const MIN = 60_000;

const round2: Session = {
  phase: 'round',
  index: 1,
  hintShown: true,
  results: [{ picked: 'a', correct: true, hintUsed: false }],
};
const reveal2: Session = {
  phase: 'reveal',
  index: 1,
  hintShown: true,
  results: [
    { picked: 'a', correct: true, hintUsed: false },
    { picked: 'c', correct: false, hintUsed: true },
  ],
};

describe('saved session', () => {
  it('uses the documented key', () => {
    expect(SESSION_KEY).toBe('houser:daily:session');
  });

  it('round-trips a round and a reveal', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    expect(loadSavedSession(st, game, T0 + MIN)).toEqual(round2);
    saveSession(st, game, reveal2, T0);
    expect(loadSavedSession(st, game, T0 + MIN)).toEqual(reveal2);
  });

  it('stores v, date, answers, session and savedAt', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    expect(JSON.parse(st.value() ?? '')).toEqual({
      v: 1,
      date: '2026-12-11',
      answers: ['a', 'b', 'c'],
      session: round2,
      savedAt: T0,
    });
  });

  it('does not save the intro or the score screen', () => {
    const st = memory();
    saveSession(st, game, initialSession, T0);
    saveSession(st, game, { ...reveal2, phase: 'done' }, T0);
    expect(st.value()).toBeNull();
  });

  it('resumes just under an hour after the last action, not at an hour', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    expect(loadSavedSession(st, game, T0 + RESUME_WINDOW_MS - 1)).toEqual(round2);
    expect(loadSavedSession(st, game, T0 + RESUME_WINDOW_MS)).toBeNull();
    expect(st.value()).toBeNull();
  });

  it('counts the hour from the last action: saving again moves the window', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    saveSession(st, game, reveal2, T0 + 50 * MIN);
    expect(loadSavedSession(st, game, T0 + 100 * MIN)).toEqual(reveal2);
  });

  it('discards a session from another date', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    expect(loadSavedSession(st, { ...game, date: '2026-12-12' }, T0 + MIN)).toBeNull();
    expect(st.value()).toBeNull();
  });

  it('discards a session when the day was rebuilt with other answers (D28)', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    const rebuilt = { ...game, rounds: game.rounds.map((r) => ({ ...r, answer: 'z' })) };
    expect(loadSavedSession(st, rebuilt, T0 + MIN)).toBeNull();
  });

  it('discards a time in the future (clock set back)', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    expect(loadSavedSession(st, game, T0 - MIN)).toBeNull();
  });

  it('returns null and keeps nothing when storage is empty', () => {
    expect(loadSavedSession(memory(), game, T0)).toBeNull();
  });

  it.each([
    ['not JSON', '{nope'],
    ['a number', '5'],
    ['an old version', JSON.stringify({ v: 2 })],
    ['a missing savedAt', JSON.stringify({ v: 1, date: game.date, answers: ['a', 'b', 'c'] })],
  ])('discards %s', (_n, raw) => {
    const st = memory(raw);
    expect(loadSavedSession(st, game, T0)).toBeNull();
    expect(st.value()).toBeNull();
  });

  const withSession = (session: unknown, extra: Record<string, unknown> = {}) =>
    memory(
      JSON.stringify({
        v: 1,
        date: game.date,
        answers: ['a', 'b', 'c'],
        savedAt: T0,
        session,
        ...extra,
      }),
    );

  it.each([
    ['an intro session', { ...round2, phase: 'intro' }],
    ['a done session', { ...round2, phase: 'done' }],
    ['an index past the end', { ...round2, index: 3 }],
    ['a negative index', { ...round2, index: -1 }],
    ['results that do not fit the round', { ...round2, results: [] }],
    ['results that do not fit the reveal', { ...reveal2, results: round2.results }],
    ['a result of the wrong shape', { ...round2, results: [{ picked: 1 }] }],
    ['a non-boolean hint flag', { ...round2, hintShown: 'yes' }],
    ['no session', null],
  ])('discards %s', (_n, session) => {
    expect(loadSavedSession(withSession(session), game, T0 + MIN)).toBeNull();
  });

  it('discards answers of the wrong length', () => {
    expect(loadSavedSession(withSession(round2, { answers: ['a', 'b'] }), game, T0)).toBeNull();
    expect(loadSavedSession(withSession(round2, { answers: 'abc' }), game, T0)).toBeNull();
  });

  it('clears', () => {
    const st = memory();
    saveSession(st, game, round2, T0);
    clearSavedSession(st);
    expect(st.value()).toBeNull();
  });
});
