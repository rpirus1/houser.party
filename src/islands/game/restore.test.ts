import { describe, expect, it } from 'vitest';
import type { DailyGame } from '../../core/game';
import type { DayRecord } from '../../core/progress';
import { restoreSession, toRecords } from './restore';

const game: DailyGame = {
  date: '2026-11-30',
  version: 1,
  rounds: ['deep-house', 'tech-house', 'afro-house'].map((answer, n) => ({
    trackId: `t${n}`,
    providers: {},
    answer,
    options: [answer, 'a', 'b', 'c'],
    difficulty: 'easy' as const,
    hint: null,
  })),
};

describe('toRecords', () => {
  it('pairs each result with the round answer', () => {
    expect(
      toRecords(game, [
        { picked: 'deep-house', correct: true, hintUsed: false },
        { picked: 'a', correct: false, hintUsed: true },
      ]),
    ).toEqual([
      { answer: 'deep-house', picked: 'deep-house', correct: true, hint: false },
      { answer: 'tech-house', picked: 'a', correct: false, hint: true },
    ]);
  });
});

describe('restoreSession', () => {
  const day: DayRecord = {
    score: 2,
    rounds: [
      { answer: 'deep-house', picked: 'deep-house', correct: true, hint: false },
      { answer: 'tech-house', picked: 'a', correct: false, hint: true },
      { answer: 'afro-house', picked: 'afro-house', correct: true, hint: false },
    ],
  };

  it('opens a recorded day on the result screen with its results', () => {
    const s = restoreSession(game, day);
    expect(s?.phase).toBe('done');
    expect(s?.index).toBe(2);
    expect(s?.results).toEqual([
      { picked: 'deep-house', correct: true, hintUsed: false },
      { picked: 'a', correct: false, hintUsed: true },
      { picked: 'afro-house', correct: true, hintUsed: false },
    ]);
  });

  it('is null for a day that was not played', () => {
    expect(restoreSession(game, undefined)).toBeNull();
  });

  it('is null when the stored answers no longer match the game file', () => {
    expect(restoreSession(game, { ...day, rounds: day.rounds.slice(0, 2) })).toBeNull();
    const other = {
      ...day,
      rounds: day.rounds.map((r, i) => (i === 1 ? { ...r, answer: 'x' } : r)),
    };
    expect(restoreSession(game, other)).toBeNull();
  });
});
