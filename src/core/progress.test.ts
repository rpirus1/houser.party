import { describe, expect, it } from 'vitest';
import { earAccuracy } from './profile';
import {
  EMPTY_PROGRESS,
  MAX_DAYS,
  MAX_LIKES,
  PROGRESS_VERSION,
  daysSinceFirstPlay,
  firstPlayBucket,
  isLiked,
  like,
  parseProgress,
  recordDay,
  recordPracticeRound,
  streak,
  streakBucket,
  unlike,
  type DnaLookup,
  type RoundRecord,
} from './progress';
import { DIMENSIONS, uniformDna } from './types';

const dnaOf: DnaLookup = (slug) =>
  slug === 'deep-house' ? uniformDna(2) : slug === 'tech-house' ? uniformDna(8) : undefined;

const round = (answer: string, correct: boolean, hint = false): RoundRecord => ({
  answer,
  picked: correct ? answer : 'tech-house',
  correct,
  hint,
});

const fiveRounds = (correct: number): RoundRecord[] =>
  Array.from({ length: 5 }, (_, i) => round('deep-house', i < correct));

describe('recordDay', () => {
  it('stores the day, its score, and feeds the ear profile', () => {
    const s = recordDay(EMPTY_PROGRESS, '2026-11-30', [
      round('deep-house', true),
      round('deep-house', false, true),
      round('tech-house', true),
    ]);
    expect(s.days['2026-11-30']?.score).toBe(2);
    expect(s.days['2026-11-30']?.rounds).toHaveLength(3);
    expect(s.firstPlayed).toBe('2026-11-30');
    expect(s.ear['deep-house']).toEqual({ correct: 1, total: 2 });
    expect(earAccuracy(s.ear, 'tech-house')).toBe(1);
  });

  it('does not change the input state', () => {
    const before = JSON.stringify(EMPTY_PROGRESS);
    recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(3));
    expect(JSON.stringify(EMPTY_PROGRESS)).toBe(before);
  });

  it('ignores a second record for the same day (no double counting)', () => {
    const once = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(3));
    const twice = recordDay(once, '2026-11-30', fiveRounds(5));
    expect(twice).toBe(once);
  });

  it('ignores a bad date or an empty game', () => {
    expect(recordDay(EMPTY_PROGRESS, 'tomorrow', fiveRounds(3))).toBe(EMPTY_PROGRESS);
    expect(recordDay(EMPTY_PROGRESS, '2026-02-30', fiveRounds(3))).toBe(EMPTY_PROGRESS);
    expect(recordDay(EMPTY_PROGRESS, '2026-11-30', [])).toBe(EMPTY_PROGRESS);
  });

  it('keeps the earliest first-played date', () => {
    const a = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(1));
    const b = recordDay(a, '2026-11-28', fiveRounds(1));
    expect(b.firstPlayed).toBe('2026-11-28');
  });

  it(`keeps only the latest ${MAX_DAYS} days`, () => {
    let s = EMPTY_PROGRESS;
    let date = '2025-01-01';
    const first = date;
    for (let i = 0; i < MAX_DAYS + 5; i++) {
      s = recordDay(s, date, fiveRounds(1));
      const d = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000);
      date = d.toISOString().slice(0, 10);
    }
    expect(Object.keys(s.days)).toHaveLength(MAX_DAYS);
    expect(s.days[first]).toBeUndefined();
    // The ear profile keeps counting past the cap.
    expect(s.ear['deep-house']?.total).toBe((MAX_DAYS + 5) * 5);
  });
});

describe('recordPracticeRound', () => {
  it('counts for the ear profile, not for days or streak', () => {
    const s = recordPracticeRound(
      EMPTY_PROGRESS,
      { answer: 'deep-house', correct: true },
      '2026-11-30',
    );
    expect(s.ear['deep-house']).toEqual({ correct: 1, total: 1 });
    expect(s.days).toEqual({});
    expect(streak(s, '2026-11-30')).toEqual({ current: 0, best: 0 });
    expect(s.firstPlayed).toBe('2026-11-30');
  });

  it('accumulates across rounds', () => {
    let s = EMPTY_PROGRESS;
    s = recordPracticeRound(s, { answer: 'deep-house', correct: true }, '2026-11-30');
    s = recordPracticeRound(s, { answer: 'deep-house', correct: false }, '2026-11-30');
    expect(s.ear['deep-house']).toEqual({ correct: 1, total: 2 });
  });

  it('does not move an earlier first-played date', () => {
    const a = recordDay(EMPTY_PROGRESS, '2026-11-20', fiveRounds(1));
    const b = recordPracticeRound(a, { answer: 'deep-house', correct: true }, '2026-11-30');
    expect(b.firstPlayed).toBe('2026-11-20');
  });
});

describe('streak', () => {
  const played = (...dates: string[]) =>
    dates.reduce((s, d) => recordDay(s, d, fiveRounds(2)), EMPTY_PROGRESS);

  it('is zero with no days', () => {
    expect(streak(EMPTY_PROGRESS, '2026-11-30')).toEqual({ current: 0, best: 0 });
  });

  it('counts consecutive local dates ending today', () => {
    const s = played('2026-11-28', '2026-11-29', '2026-11-30');
    expect(streak(s, '2026-11-30')).toEqual({ current: 3, best: 3 });
  });

  it('is still alive when today is not played yet but yesterday was', () => {
    const s = played('2026-11-28', '2026-11-29');
    expect(streak(s, '2026-11-30').current).toBe(2);
  });

  it('resets after a missed day', () => {
    const s = played('2026-11-26', '2026-11-27', '2026-11-28');
    // 29th missed, today is the 30th.
    expect(streak(s, '2026-11-30')).toEqual({ current: 0, best: 3 });
    // Playing today starts a new run of 1.
    const t = recordDay(s, '2026-11-30', fiveRounds(1));
    expect(streak(t, '2026-11-30')).toEqual({ current: 1, best: 3 });
  });

  it('a gap inside the history splits runs', () => {
    const s = played('2026-11-01', '2026-11-02', '2026-11-04', '2026-11-05', '2026-11-06');
    expect(streak(s, '2026-11-06')).toEqual({ current: 3, best: 3 });
    expect(streak(s, '2026-11-02').current).toBe(2);
  });

  it('crosses month, year and leap-day boundaries', () => {
    expect(streak(played('2026-12-30', '2026-12-31', '2027-01-01'), '2027-01-01').current).toBe(3);
    expect(streak(played('2028-02-28', '2028-02-29', '2028-03-01'), '2028-03-01').current).toBe(3);
    expect(streak(played('2027-02-28', '2027-03-01'), '2027-03-01').current).toBe(2);
  });

  it('a future-dated day (device clock moved back) does not extend the streak', () => {
    const s = played('2026-12-05');
    expect(streak(s, '2026-11-30').current).toBe(0);
  });

  it('plays on the dates of the device, so a 23:30 game and a 00:10 game are two days', () => {
    // Two different local dates are two completed days regardless of the clock time.
    const s = played('2026-11-29', '2026-11-30');
    expect(streak(s, '2026-11-30').current).toBe(2);
  });
});

describe('likes and taste (D14)', () => {
  it('a like adds a taste signal for the track subgenre and never touches the ear profile', () => {
    const s = like(EMPTY_PROGRESS, { trackId: 't1', subgenre: 'deep-house' }, dnaOf, '2026-11-30');
    expect(isLiked(s, 't1')).toBe(true);
    expect(s.taste.count).toBe(1);
    expect(s.taste.dna).toEqual(uniformDna(2));
    expect(s.taste.mix).toEqual({ 'deep-house': 1 });
    expect(s.ear).toEqual({});
    expect(s.days).toEqual({});
    expect(s.firstPlayed).toBe('2026-11-30');
  });

  it('accuracy never feeds taste', () => {
    const s = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(5));
    expect(s.taste.count).toBe(0);
    expect(s.taste.dna).toBeNull();
  });

  it('liking the same track twice is a no-op', () => {
    const a = like(EMPTY_PROGRESS, { trackId: 't1', subgenre: 'deep-house' }, dnaOf, '2026-11-30');
    expect(like(a, { trackId: 't1', subgenre: 'deep-house' }, dnaOf, '2026-11-30')).toBe(a);
  });

  it('later likes weigh more (decay) and unlike rebuilds taste from the rest', () => {
    let s = like(EMPTY_PROGRESS, { trackId: 't1', subgenre: 'deep-house' }, dnaOf, '2026-11-30');
    s = like(s, { trackId: 't2', subgenre: 'tech-house' }, dnaOf, '2026-11-30');
    const mid = (s.taste.dna ?? uniformDna(0)).tempo;
    expect(mid).toBeGreaterThan(5); // closer to the newer, higher one
    expect(s.taste.count).toBe(2);

    const back = unlike(s, 't2', dnaOf);
    expect(isLiked(back, 't2')).toBe(false);
    expect(back.taste.count).toBe(1);
    for (const d of DIMENSIONS) expect(back.taste.dna?.[d]).toBeCloseTo(2);

    const none = unlike(back, 't1', dnaOf);
    expect(none.taste).toEqual(EMPTY_PROGRESS.taste);
    expect(none.likes).toEqual([]);
  });

  it('unlike of a track that is not liked is a no-op', () => {
    expect(unlike(EMPTY_PROGRESS, 'nope', dnaOf)).toBe(EMPTY_PROGRESS);
  });

  it('a like for a subgenre with no known DNA is kept but adds no taste signal', () => {
    const s = like(
      EMPTY_PROGRESS,
      { trackId: 't9', subgenre: 'removed-style' },
      dnaOf,
      '2026-11-30',
    );
    expect(isLiked(s, 't9')).toBe(true);
    expect(s.taste.count).toBe(0);
  });

  it(`keeps at most ${MAX_LIKES} likes, dropping the oldest`, () => {
    let s = EMPTY_PROGRESS;
    for (let i = 0; i < MAX_LIKES + 3; i++) {
      s = like(s, { trackId: `t${i}`, subgenre: 'deep-house' }, dnaOf, '2026-11-30');
    }
    expect(s.likes).toHaveLength(MAX_LIKES);
    expect(isLiked(s, 't0')).toBe(false);
    expect(isLiked(s, `t${MAX_LIKES + 2}`)).toBe(true);
  });
});

describe('days since first play', () => {
  it('is 0 before anything is played and on the first day', () => {
    expect(daysSinceFirstPlay(EMPTY_PROGRESS, '2026-11-30')).toBe(0);
    const s = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(1));
    expect(daysSinceFirstPlay(s, '2026-11-30')).toBe(0);
    expect(daysSinceFirstPlay(s, '2026-12-07')).toBe(7);
  });

  it('never goes negative when the clock moved back', () => {
    const s = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(1));
    expect(daysSinceFirstPlay(s, '2026-11-01')).toBe(0);
  });

  it('buckets coarsely: 0, 1, 2-6, 7-29, 30+', () => {
    expect(firstPlayBucket(0)).toBe('0');
    expect(firstPlayBucket(1)).toBe('1');
    expect(firstPlayBucket(2)).toBe('2-6');
    expect(firstPlayBucket(6)).toBe('2-6');
    expect(firstPlayBucket(7)).toBe('7-29');
    expect(firstPlayBucket(29)).toBe('7-29');
    expect(firstPlayBucket(30)).toBe('30+');
    expect(firstPlayBucket(900)).toBe('30+');
    expect(firstPlayBucket(-3)).toBe('0');
    expect(firstPlayBucket(Number.NaN)).toBe('0');
  });
});

describe('parseProgress: versions, migration, corrupt data', () => {
  const v1 = {
    version: 1,
    firstPlayed: '2026-11-28',
    days: {
      '2026-11-28': {
        score: 1,
        // v1 rounds had no `hint` field.
        rounds: [
          { answer: 'deep-house', picked: 'deep-house', correct: true },
          { answer: 'tech-house', picked: 'deep-house', correct: false },
        ],
      },
    },
    ear: { 'deep-house': { correct: 1, total: 1 }, 'tech-house': { correct: 0, total: 1 } },
  };

  it('upgrades v1 to the current version without losing days or ear stats', () => {
    const r = parseProgress(v1);
    expect(r.status).toBe('migrated');
    expect(r.state.version).toBe(PROGRESS_VERSION);
    expect(r.state.firstPlayed).toBe('2026-11-28');
    expect(r.state.days['2026-11-28']?.score).toBe(1);
    expect(r.state.days['2026-11-28']?.rounds[0]).toEqual({
      answer: 'deep-house',
      picked: 'deep-house',
      correct: true,
      hint: false,
    });
    expect(r.state.ear['tech-house']).toEqual({ correct: 0, total: 1 });
    expect(r.state.likes).toEqual([]);
    expect(r.state.taste).toEqual(EMPTY_PROGRESS.taste);
  });

  it('a migrated state is valid current data (round trip through JSON)', () => {
    const once = parseProgress(v1).state;
    const again = parseProgress(JSON.parse(JSON.stringify(once)));
    expect(again.status).toBe('ok');
    expect(again.state).toEqual(once);
  });

  it('round-trips a full current state', () => {
    let s = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(4));
    s = like(s, { trackId: 't1', subgenre: 'tech-house' }, dnaOf, '2026-11-30');
    const r = parseProgress(JSON.parse(JSON.stringify(s)));
    expect(r.status).toBe('ok');
    expect(r.state).toEqual(s);
  });

  it('missing data (null / undefined) is an empty start, not a reset', () => {
    expect(parseProgress(null)).toEqual({ state: EMPTY_PROGRESS, status: 'empty' });
    expect(parseProgress(undefined)).toEqual({ state: EMPTY_PROGRESS, status: 'empty' });
  });

  it.each([
    ['a string', 'hello'],
    ['an array', []],
    ['a number', 42],
    ['no version', { days: {}, ear: {} }],
    ['an unknown future version', { version: 99, days: {} }],
    ['version 0', { version: 0 }],
    ['a fractional version', { version: 1.5 }],
  ])('resets safely on %s', (_name, raw) => {
    expect(parseProgress(raw)).toEqual({ state: EMPTY_PROGRESS, status: 'reset' });
  });

  it('resets when a current-version field is corrupt', () => {
    const good = recordDay(EMPTY_PROGRESS, '2026-11-30', fiveRounds(2));
    const bad: unknown[] = [
      { ...good, days: { 'not-a-date': good.days['2026-11-30'] } },
      { ...good, days: { '2026-11-30': { score: 'x', rounds: [] } } },
      { ...good, days: { '2026-11-30': { score: 2, rounds: [{ answer: 1 }] } } },
      { ...good, ear: { 'deep-house': { correct: 5, total: 2 } } },
      { ...good, ear: { 'deep-house': { correct: -1, total: 2 } } },
      { ...good, ear: [] },
      { ...good, firstPlayed: 'yesterday' },
      { ...good, likes: [{ trackId: 5, subgenre: 'x' }] },
      { ...good, likes: 'all of them' },
      { ...good, taste: { dna: { tempo: 99 }, mix: {}, weight: 1, mixWeight: 0, count: 1 } },
      { ...good, taste: null },
    ];
    for (const raw of bad) {
      expect(parseProgress(raw)).toEqual({ state: EMPTY_PROGRESS, status: 'reset' });
    }
  });

  it('trims an over-long history from storage instead of rejecting it', () => {
    const days: Record<string, unknown> = {};
    let date = '2024-01-01';
    for (let i = 0; i < MAX_DAYS + 10; i++) {
      days[date] = {
        score: 1,
        rounds: [{ answer: 'deep-house', picked: 'deep-house', correct: true, hint: false }],
      };
      date = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    }
    const r = parseProgress({
      version: 2,
      firstPlayed: '2024-01-01',
      days,
      ear: {},
      taste: EMPTY_PROGRESS.taste,
      likes: [],
    });
    expect(r.status).toBe('ok');
    expect(Object.keys(r.state.days)).toHaveLength(MAX_DAYS);
  });
});

describe('streakBucket (MET-01)', () => {
  it('maps a current streak to a coarse bucket', () => {
    expect([0, 1, 2, 3, 6, 7, 13, 14, 29, 30, 365].map(streakBucket)).toEqual([
      '1',
      '1',
      '2',
      '3-6',
      '3-6',
      '7-13',
      '7-13',
      '14-29',
      '14-29',
      '30+',
      '30+',
    ]);
    expect(streakBucket(Number.NaN)).toBe('1');
  });
});
