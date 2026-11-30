import { describe, expect, it } from 'vitest';
import {
  PRACTICE_OPTIONS,
  RECENT_WINDOW,
  buildRound,
  confusedPairs,
  pairId,
  parsePair,
  playablePairs,
  practiceSeed,
  type PracticeSubgenre,
  type PracticeTrack,
} from './practice';

const sub = (
  slug: string,
  often: string[] = [],
  related: string[] = [],
  cues: string[] = [`${slug} cue 1`, `${slug} cue 2`],
): PracticeSubgenre => ({ slug, often_confused: often, related, cues });

const SUBS: PracticeSubgenre[] = [
  sub('deep-house', ['tech-house'], ['soulful-house']),
  sub('tech-house', ['deep-house', 'minimal-house']),
  sub('minimal-house', ['tech-house']),
  sub('soulful-house', [], ['deep-house']),
  sub('afro-house'),
  sub('acid-house', [], [], []),
];

const tracks = (slug: string, n: number): PracticeTrack[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${slug}-${i + 1}`,
    title: `${slug} ${i + 1}`,
    artist: 'Artist',
    answer: slug,
    providers: { deezer_id: 1000 + i },
  }));

const TRACKS: PracticeTrack[] = [
  ...tracks('deep-house', 30),
  ...tracks('tech-house', 30),
  ...tracks('minimal-house', 5),
  ...tracks('soulful-house', 5),
  ...tracks('afro-house', 5),
  ...tracks('acid-house', 3),
];

const base = { tracks: TRACKS, subgenres: SUBS, filter: { kind: 'all' } as const };
const round = (seed: string, extra: Partial<Parameters<typeof buildRound>[0]> = {}) =>
  buildRound({ ...base, seed, recent: [], ...extra });

describe('pair helpers', () => {
  it('pairId sorts the slugs', () => {
    expect(pairId('tech-house', 'deep-house')).toBe('deep-house-vs-tech-house');
    expect(pairId('deep-house', 'tech-house')).toBe('deep-house-vs-tech-house');
  });

  it('parsePair reads either order and needs two known, different slugs', () => {
    const known = SUBS.map((s) => s.slug);
    expect(parsePair('deep-house-vs-tech-house', known)).toEqual({
      a: 'deep-house',
      b: 'tech-house',
    });
    expect(parsePair('tech-house-vs-deep-house', known)).toEqual({
      a: 'tech-house',
      b: 'deep-house',
    });
    expect(parsePair('deep-house-vs-deep-house', known)).toBeNull();
    expect(parsePair('deep-house-vs-nope', known)).toBeNull();
    expect(parsePair('deep-house', known)).toBeNull();
    expect(parsePair('', known)).toBeNull();
    expect(parsePair(null, known)).toBeNull();
    expect(parsePair(undefined, known)).toBeNull();
  });

  it('parsePair copes with slugs that contain "-vs-"', () => {
    expect(parsePair('a-vs-b-vs-c', ['a', 'b-vs-c'])).toEqual({ a: 'a', b: 'b-vs-c' });
    expect(parsePair('a-vs-b-vs-c', ['a-vs-b', 'c'])).toEqual({ a: 'a-vs-b', b: 'c' });
  });

  it('confusedPairs lists each often_confused pair once, sorted, even if only one side lists it', () => {
    const pairs = confusedPairs([
      sub('deep-house', ['tech-house']),
      sub('tech-house', ['deep-house', 'minimal-house']),
      sub('minimal-house', []),
      sub('afro-house', ['ghost-house']),
    ]);
    expect(pairs.map((p) => p.id)).toEqual([
      'deep-house-vs-tech-house',
      'minimal-house-vs-tech-house',
    ]);
  });

  it('playablePairs keeps only pairs where both sides have tracks', () => {
    const only = TRACKS.filter((t) => t.answer !== 'minimal-house');
    expect(playablePairs(SUBS, only).map((p) => p.id)).toEqual(['deep-house-vs-tech-house']);
    expect(playablePairs(SUBS, TRACKS).map((p) => p.id)).toEqual([
      'deep-house-vs-tech-house',
      'minimal-house-vs-tech-house',
    ]);
  });
});

describe('buildRound: all subgenres', () => {
  it('builds a round with 4 distinct known options that include the answer', () => {
    for (let i = 0; i < 40; i++) {
      const r = round(`s${i}`);
      expect(r).not.toBeNull();
      if (!r) continue;
      expect(r.options).toHaveLength(PRACTICE_OPTIONS);
      expect(new Set(r.options).size).toBe(PRACTICE_OPTIONS);
      expect(r.options).toContain(r.answer);
      for (const o of r.options) expect(SUBS.map((s) => s.slug)).toContain(o);
      const t = TRACKS.find((x) => x.id === r.trackId);
      expect(t?.answer).toBe(r.answer);
      expect(r.providers).toEqual(t?.providers);
      expect(r.title).toBe(t?.title);
    }
  });

  it('is deterministic for a seed and differs across seeds', () => {
    expect(round('same')).toEqual(round('same'));
    const ids = new Set(Array.from({ length: 30 }, (_, i) => round(`d${i}`)?.trackId));
    expect(ids.size).toBeGreaterThan(5);
  });

  it('does not depend on the input order of tracks or subgenres', () => {
    const a = round('order');
    const b = buildRound({
      ...base,
      tracks: [...TRACKS].reverse(),
      subgenres: [...SUBS].reverse(),
      seed: 'order',
      recent: [],
    });
    expect(b).toEqual(a);
  });

  it('puts a confusable subgenre among the distractors when there is one', () => {
    for (let i = 0; i < 30; i++) {
      const r = round(`c${i}`);
      if (r?.answer !== 'deep-house') continue;
      expect(r.options.some((o) => o === 'tech-house' || o === 'soulful-house')).toBe(true);
    }
  });

  it('gives a hint cue of the answer subgenre, or null when it has none', () => {
    for (let i = 0; i < 60; i++) {
      const r = round(`h${i}`);
      if (!r) continue;
      const cues = SUBS.find((s) => s.slug === r.answer)?.cues ?? [];
      if (cues.length === 0) expect(r.hint).toBeNull();
      else expect(cues).toContain(r.hint);
    }
  });

  it('never repeats a track within the recent window', () => {
    const recent: string[] = [];
    for (let i = 0; i < 120; i++) {
      const r = round(`n${i}`, { recent });
      expect(r).not.toBeNull();
      if (!r) return;
      expect(recent.slice(-RECENT_WINDOW)).not.toContain(r.trackId);
      recent.push(r.trackId);
    }
  });

  it('avoids asking the same subgenre twice in a row when others are available', () => {
    const recent: string[] = [];
    let last = '';
    for (let i = 0; i < 80; i++) {
      const r = round(`b${i}`, { recent });
      if (!r) return;
      expect(r.answer).not.toBe(last);
      last = r.answer;
      recent.push(r.trackId);
    }
  });

  it('with few tracks, the window shrinks so a round is still built and the oldest comes back first', () => {
    const few: PracticeTrack[] = [...tracks('deep-house', 3), ...tracks('tech-house', 1)];
    const subs = [sub('deep-house'), sub('tech-house'), sub('minimal-house'), sub('afro-house')];
    const recent: string[] = [];
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      const r = buildRound({
        tracks: few,
        subgenres: subs,
        filter: { kind: 'all' },
        seed: `f${i}`,
        recent,
      });
      expect(r).not.toBeNull();
      if (!r) return;
      // Never the immediately previous track while another exists.
      expect(r.trackId).not.toBe(recent[recent.length - 1]);
      recent.push(r.trackId);
      seen.push(r.trackId);
    }
    expect(new Set(seen).size).toBe(4);
  });

  it('a single track pool still builds a round (repeats are unavoidable)', () => {
    const one = tracks('deep-house', 1);
    const r = buildRound({
      tracks: one,
      subgenres: SUBS,
      filter: { kind: 'all' },
      seed: 'x',
      recent: ['deep-house-1'],
    });
    expect(r?.trackId).toBe('deep-house-1');
  });

  it('uses only eligible tracks: unknown subgenres and unknown answers never come up', () => {
    const odd: PracticeTrack[] = [
      ...tracks('deep-house', 3),
      { id: 'ghost-1', answer: 'ghost-house', providers: {} },
    ];
    for (let i = 0; i < 30; i++) {
      const r = buildRound({
        tracks: odd,
        subgenres: SUBS,
        filter: { kind: 'all' },
        seed: `g${i}`,
        recent: [],
      });
      expect(r?.answer).toBe('deep-house');
      expect(r?.trackId).not.toBe('ghost-1');
    }
  });

  it('returns null with no usable tracks', () => {
    expect(round('e', { tracks: [] })).toBeNull();
    expect(round('e', { tracks: [{ id: 'g', answer: 'ghost-house', providers: {} }] })).toBeNull();
    expect(round('e', { subgenres: [] })).toBeNull();
  });
});

describe('buildRound: pair filter', () => {
  const filter = { kind: 'pair', a: 'deep-house', b: 'tech-house' } as const;

  it('only offers the pair: answers and both options come from it', () => {
    for (let i = 0; i < 60; i++) {
      const r = round(`p${i}`, { filter });
      expect(r).not.toBeNull();
      if (!r) continue;
      expect(['deep-house', 'tech-house']).toContain(r.answer);
      expect([...r.options].sort()).toEqual(['deep-house', 'tech-house']);
    }
  });

  it('keeps no-repeat inside the pair', () => {
    const recent: string[] = [];
    for (let i = 0; i < 40; i++) {
      const r = round(`q${i}`, { filter, recent });
      if (!r) return;
      expect(recent.slice(-RECENT_WINDOW)).not.toContain(r.trackId);
      recent.push(r.trackId);
    }
  });

  it('alternates sides when it can, so a pair is not one-sided', () => {
    const recent: string[] = [];
    const answers = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const r = round(`r${i}`, { filter, recent });
      if (!r) return;
      answers.add(r.answer);
      recent.push(r.trackId);
    }
    expect(answers.size).toBe(2);
  });

  it('works when only one side has tracks', () => {
    const r = round('o', { filter, tracks: tracks('deep-house', 4) });
    expect(r?.answer).toBe('deep-house');
    expect([...(r?.options ?? [])].sort()).toEqual(['deep-house', 'tech-house']);
  });

  it('a pair with an unknown subgenre has no round', () => {
    expect(round('u', { filter: { kind: 'pair', a: 'deep-house', b: 'ghost-house' } })).toBeNull();
  });
});

describe('practiceSeed', () => {
  it('combines the session start time and the round number', () => {
    expect(practiceSeed(1_764_000_000_000, 3)).toBe('houser-practice:1764000000000:3');
    expect(practiceSeed(1, 0)).not.toBe(practiceSeed(1, 1));
    expect(practiceSeed(1, 0)).not.toBe(practiceSeed(2, 0));
  });
});
