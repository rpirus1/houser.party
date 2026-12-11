import { describe, expect, it } from 'vitest';
import type { DailyGame } from '../../core/game';
import { hintsUsed, initialSession, reduce, score, type Action, type Session } from './session';

const game: DailyGame = {
  date: '2026-11-27',
  version: 1,
  rounds: [0, 1, 2].map((n) => ({
    trackId: `t${n}`,
    providers: {},
    answer: 'a',
    options: ['a', 'b', 'c', 'd'],
    difficulty: 'easy' as const,
    hint: n === 1 ? null : `hint ${n}`,
  })),
};

const run = (actions: Action[], from: Session = initialSession) =>
  actions.reduce((s, a) => reduce(s, a, game), from);

describe('session', () => {
  it('walks intro → round → reveal → … → done', () => {
    let s = run([{ type: 'start' }]);
    expect(s.phase).toBe('round');
    s = run([{ type: 'pick', slug: 'a' }], s);
    expect(s.phase).toBe('reveal');
    s = run([{ type: 'next' }], s);
    expect(s).toMatchObject({ phase: 'round', index: 1, hintShown: false });
    s = run(
      [
        { type: 'pick', slug: 'b' },
        { type: 'next' },
        { type: 'pick', slug: 'a' },
        { type: 'next' },
      ],
      s,
    );
    expect(s.phase).toBe('done');
    expect(s.index).toBe(2);
    expect(s.results.map((r) => r.correct)).toEqual([true, false, true]);
    expect(score(s.results)).toBe(2);
  });

  it('records hint usage for that round only', () => {
    const s = run([
      { type: 'start' },
      { type: 'hint' },
      { type: 'pick', slug: 'b' },
      { type: 'next' },
      { type: 'pick', slug: 'a' },
    ]);
    expect(s.results.map((r) => r.hintUsed)).toEqual([true, false]);
    expect(hintsUsed(s.results)).toBe(1);
  });

  it('ignores a hint when the round has none', () => {
    const s = run([
      { type: 'start' },
      { type: 'pick', slug: 'a' },
      { type: 'next' },
      { type: 'hint' },
    ]);
    expect(s.hintShown).toBe(false);
  });

  it('allows one answer per round and only listed options', () => {
    const s = run([{ type: 'start' }, { type: 'pick', slug: 'zzz' }]);
    expect(s.phase).toBe('round');
    const picked = run(
      [
        { type: 'pick', slug: 'a' },
        { type: 'pick', slug: 'b' },
      ],
      s,
    );
    expect(picked.results).toHaveLength(1);
  });

  it('ignores actions in the wrong phase', () => {
    expect(run([{ type: 'next' }, { type: 'pick', slug: 'a' }, { type: 'hint' }])).toEqual(
      initialSession,
    );
    const done = run([
      { type: 'start' },
      { type: 'pick', slug: 'a' },
      { type: 'next' },
      { type: 'pick', slug: 'a' },
      { type: 'next' },
      { type: 'pick', slug: 'a' },
      { type: 'next' },
    ]);
    expect(run([{ type: 'next' }, { type: 'start' }], done)).toEqual(done);
  });
});

describe('restore', () => {
  it('replaces the intro with a paused session, and only the intro', () => {
    const paused: Session = { phase: 'reveal', index: 1, hintShown: false, results: [] };
    expect(reduce(initialSession, { type: 'restore', session: paused }, game)).toBe(paused);
    const playing = run([{ type: 'start' }]);
    expect(reduce(playing, { type: 'restore', session: paused }, game)).toBe(playing);
  });
});
