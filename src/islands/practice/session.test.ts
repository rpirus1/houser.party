import { describe, expect, it } from 'vitest';
import { RECENT_WINDOW, type PracticeSubgenre, type PracticeTrack } from '../../core/practice';
import {
  initialPractice,
  reducePractice,
  type PracticeAction,
  type PracticeContext,
  type PracticeSession,
} from './session';

const sub = (slug: string, often: string[] = []): PracticeSubgenre => ({
  slug,
  often_confused: often,
  related: [],
  cues: [`${slug} cue`],
});
const subgenres = [
  sub('deep-house', ['tech-house']),
  sub('tech-house', ['deep-house']),
  sub('afro-house'),
  sub('acid-house'),
];
const tracks: PracticeTrack[] = subgenres.flatMap((s) =>
  Array.from({ length: 12 }, (_, i) => ({ id: `${s.slug}-${i}`, answer: s.slug, providers: {} })),
);
const ctx: PracticeContext = { tracks, subgenres };

const run = (actions: PracticeAction[], from: PracticeSession = initialPractice) =>
  actions.reduce((s, a) => reducePractice(s, a, ctx), from);

const start = (filter: PracticeSession['filter'] = { kind: 'all' }): PracticeAction => ({
  type: 'start',
  filter,
  now: 1_000,
});

describe('practice session', () => {
  it('starts in setup and does nothing before start', () => {
    expect(initialPractice.phase).toBe('setup');
    expect(run([{ type: 'pick', slug: 'x' }, { type: 'next' }, { type: 'hint' }])).toEqual(
      initialPractice,
    );
  });

  it('start builds the current and the next round', () => {
    const s = run([start()]);
    expect(s.phase).toBe('round');
    expect(s.number).toBe(1);
    expect(s.current).not.toBeNull();
    expect(s.next).not.toBeNull();
    expect(s.next?.trackId).not.toBe(s.current?.trackId);
    expect(s.recent).toEqual([s.current?.trackId]);
  });

  it('is deterministic for a start time', () => {
    expect(run([start()])).toEqual(run([start()]));
    const other = run([{ type: 'start', filter: { kind: 'all' }, now: 2_000 }]);
    expect(other.current).not.toEqual(run([start()]).current);
  });

  it('a pick records one answer, once', () => {
    let s = run([start()]);
    const round = s.current;
    if (!round) throw new Error('no round');
    const wrong = round.options.find((o) => o !== round.answer) ?? '';
    s = run(
      [
        { type: 'pick', slug: wrong },
        { type: 'pick', slug: round.answer },
      ],
      s,
    );
    expect(s.phase).toBe('reveal');
    expect(s.answered).toBe(1);
    expect(s.correct).toBe(0);
    expect(s.last).toEqual({
      answer: round.answer,
      picked: wrong,
      correct: false,
      hintUsed: false,
    });
  });

  it('ignores a pick that is not one of the options', () => {
    const s = run([start(), { type: 'pick', slug: 'ghost-house' }]);
    expect(s.phase).toBe('round');
    expect(s.answered).toBe(0);
  });

  it('records a hint and counts a correct answer', () => {
    let s = run([start(), { type: 'hint' }]);
    expect(s.hintShown).toBe(true);
    const answer = s.current?.answer ?? '';
    s = run([{ type: 'pick', slug: answer }], s);
    expect(s.correct).toBe(1);
    expect(s.last?.hintUsed).toBe(true);
  });

  it('next moves to the pre-built round, resets the hint and keeps counting', () => {
    let s = run([start()]);
    const upcoming = s.next;
    s = run([{ type: 'pick', slug: s.current?.answer ?? '' }, { type: 'next' }], s);
    expect(s.phase).toBe('round');
    expect(s.number).toBe(2);
    expect(s.current).toEqual(upcoming);
    expect(s.hintShown).toBe(false);
    expect(s.last).toBeNull();
    expect(s.answered).toBe(1);
    expect(s.next?.trackId).not.toBe(s.current?.trackId);
  });

  it('is unlimited and never repeats a track inside the recent window', () => {
    let s = run([start()]);
    const played: string[] = [];
    for (let i = 0; i < 100; i++) {
      const id = s.current?.trackId ?? '';
      expect(played.slice(-RECENT_WINDOW)).not.toContain(id);
      played.push(id);
      s = run([{ type: 'pick', slug: s.current?.answer ?? '' }, { type: 'next' }], s);
    }
    expect(s.answered).toBe(100);
    expect(s.correct).toBe(100);
    expect(s.number).toBe(101);
  });

  it('a pair filter only plays the pair', () => {
    let s = run([start({ kind: 'pair', a: 'deep-house', b: 'tech-house' })]);
    for (let i = 0; i < 30; i++) {
      expect(['deep-house', 'tech-house']).toContain(s.current?.answer);
      expect([...(s.current?.options ?? [])].sort()).toEqual(['deep-house', 'tech-house']);
      s = run([{ type: 'pick', slug: s.current?.answer ?? '' }, { type: 'next' }], s);
    }
  });

  it('a filter with no tracks stays in setup and says so', () => {
    const s = run([start({ kind: 'pair', a: 'deep-house', b: 'ghost-house' })]);
    expect(s.phase).toBe('setup');
    expect(s.empty).toBe(true);
  });

  it('change filter returns to setup from the reveal, keeping the score, and a new start resets it', () => {
    let s = run([start()]);
    s = run([{ type: 'pick', slug: s.current?.answer ?? '' }], s);
    s = run([{ type: 'setup' }], s);
    expect(s.phase).toBe('setup');
    s = run([start({ kind: 'pair', a: 'deep-house', b: 'tech-house' })], s);
    expect(s.phase).toBe('round');
    expect(s.answered).toBe(0);
    expect(s.filter).toEqual({ kind: 'pair', a: 'deep-house', b: 'tech-house' });
  });

  it('setup is only reachable from the reveal (not mid-round)', () => {
    const s = run([start(), { type: 'setup' }]);
    expect(s.phase).toBe('round');
  });
});
