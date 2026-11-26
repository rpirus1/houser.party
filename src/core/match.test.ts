import { describe, expect, it } from 'vitest';
import { DNA_WEIGHT, dnaSimilarity, matchScore, mixOverlap, type MatchInput } from './match';
import { uniformDna, type Dna } from './types';

const DEEP: Dna = { tempo: 3, groove: 4, percussion: 3, melody: 5, vocals: 4, energy: 3 };
const TECH: Dna = { tempo: 7, groove: 6, percussion: 2, melody: 2, vocals: 2, energy: 8 };
const AFRO: Dna = { tempo: 5, groove: 7, percussion: 9, melody: 6, vocals: 5, energy: 6 };
/** DEEP mirrored around the midpoint: centred vector is exactly −DEEP's. */
const ANTI_DEEP: Dna = { tempo: 7, groove: 6, percussion: 7, melody: 5, vocals: 6, energy: 7 };

describe('dnaSimilarity', () => {
  it('is 1 for identical DNA', () => {
    expect(dnaSimilarity(TECH, TECH)).toBeCloseTo(1, 10);
  });

  it('is −1 for DNA mirrored around the midpoint', () => {
    expect(dnaSimilarity(DEEP, ANTI_DEEP)).toBeCloseTo(-1, 10);
  });

  it('is symmetric and stays within [−1, 1]', () => {
    const ab = dnaSimilarity(DEEP, AFRO);
    expect(ab).toBeCloseTo(dnaSimilarity(AFRO, DEEP), 12);
    expect(ab).toBeGreaterThanOrEqual(-1);
    expect(ab).toBeLessThanOrEqual(1);
  });

  it('ignores scale after centring (cosine, not distance)', () => {
    const mild: Dna = { tempo: 6, groove: 6, percussion: 6, melody: 6, vocals: 6, energy: 6 };
    expect(dnaSimilarity(mild, uniformDna(10))).toBeCloseTo(1, 10);
  });

  it('handles all-zero DNA (centred vector is all −5)', () => {
    expect(dnaSimilarity(uniformDna(0), uniformDna(0))).toBeCloseTo(1, 10);
    expect(dnaSimilarity(uniformDna(0), uniformDna(10))).toBeCloseTo(-1, 10);
  });

  it('treats an all-midpoint DNA as identical to itself and neutral to anything else', () => {
    expect(dnaSimilarity(uniformDna(5), uniformDna(5))).toBe(1);
    expect(dnaSimilarity(uniformDna(5), TECH)).toBe(0);
    expect(dnaSimilarity(TECH, uniformDna(5))).toBe(0);
  });
});

describe('mixOverlap', () => {
  it('is Σ min(share) over subgenres', () => {
    expect(
      mixOverlap(
        { 'deep-house': 0.6, 'tech-house': 0.4 },
        { 'deep-house': 0.3, 'afro-house': 0.7 },
      ),
    ).toBeCloseTo(0.3, 10);
  });

  it('is 1 for identical mixes and 0 for disjoint ones', () => {
    expect(mixOverlap({ a: 0.5, b: 0.5 }, { b: 0.5, a: 0.5 })).toBeCloseTo(1, 10);
    expect(mixOverlap({ a: 1 }, { b: 1 })).toBe(0);
  });

  it('normalises un-normalised input first', () => {
    expect(mixOverlap({ a: 2, b: 2 }, { a: 1 })).toBeCloseTo(0.5, 10);
  });

  it('is 0 when either mix is empty', () => {
    expect(mixOverlap({}, { a: 1 })).toBe(0);
    expect(mixOverlap({ a: 1 }, {})).toBe(0);
    expect(mixOverlap({}, {})).toBe(0);
  });
});

describe('matchScore', () => {
  const tech: MatchInput = { dna: TECH, mix: { 'tech-house': 0.8, 'deep-house': 0.2 } };
  const deep: MatchInput = { dna: DEEP, mix: { 'deep-house': 1 } };

  it('scores identical inputs 100', () => {
    const result = matchScore(tech, tech);
    expect(result.score).toBe(100);
    expect(result.dnaScore).toBeCloseTo(1, 10);
    expect(result.mixOverlap).toBeCloseTo(1, 10);
  });

  it('scores mirrored DNA with disjoint mixes 0', () => {
    const result = matchScore(
      { dna: DEEP, mix: { 'deep-house': 1 } },
      { dna: ANTI_DEEP, mix: { 'tech-house': 1 } },
    );
    expect(result.score).toBe(0);
  });

  it(`blends DNA (${DNA_WEIGHT}) and mix overlap (${1 - DNA_WEIGHT}) into an integer 0–100`, () => {
    const result = matchScore(tech, deep);
    const expected = 100 * (DNA_WEIGHT * result.dnaScore + (1 - DNA_WEIGHT) * 0.2);
    expect(result.mixOverlap).toBeCloseTo(0.2, 10);
    expect(result.score).toBe(Math.round(expected));
    expect(Number.isInteger(result.score)).toBe(true);
  });

  it('uses DNA alone when either side has no mix (e.g. a taste DNA)', () => {
    const noMix = matchScore({ dna: TECH }, deep);
    const emptyMix = matchScore({ dna: TECH, mix: {} }, deep);
    expect(noMix.mixOverlap).toBeNull();
    expect(emptyMix.mixOverlap).toBeNull();
    expect(noMix.score).toBe(Math.round(100 * noMix.dnaScore));
    expect(emptyMix.score).toBe(noMix.score);
  });

  it('is symmetric in score and deterministic in reasons', () => {
    expect(matchScore(tech, deep).score).toBe(matchScore(deep, tech).score);
    expect(matchScore(tech, deep)).toEqual(matchScore(tech, deep));
  });

  it('always starts with a summary reason', () => {
    expect(matchScore(tech, tech).reasons[0]).toEqual({
      kind: 'summary',
      text: 'Very close in sound',
    });
    expect(matchScore({ dna: DEEP }, { dna: ANTI_DEEP }).reasons).toEqual([
      { kind: 'summary', text: 'Different sound' },
      {
        kind: 'main-difference',
        dimension: 'tempo',
        a: 3,
        b: 7,
        text: 'Main difference: tempo (3.0 vs 7.0)',
      },
    ]);
  });

  it.each([
    [85, 'Very close in sound'],
    [65, 'Similar sound'],
    [45, 'Some common ground'],
    [20, 'Different sound'],
  ])('labels a score around %i as "%s"', (target, text) => {
    // a points along tempo; b is rotated by θ into groove, so the cosine is exactly cos θ.
    const cos = (2 * target) / 100 - 1;
    const sin = Math.sqrt(1 - cos * cos);
    const a: Dna = { ...uniformDna(5), tempo: 10 };
    const b: Dna = { ...uniformDna(5), tempo: 5 + 5 * cos, groove: 5 + 5 * sin };
    const result = matchScore({ dna: a }, { dna: b });
    expect(result.score).toBe(target);
    expect(result.reasons[0]).toEqual({ kind: 'summary', text });
  });

  it('names shared subgenres by overlap, ties broken by slug, at most two', () => {
    const a: MatchInput = {
      dna: AFRO,
      mix: { 'organic-house': 0.3, 'afro-house': 0.3, 'deep-house': 0.3, 'tech-house': 0.1 },
    };
    const b: MatchInput = {
      dna: AFRO,
      mix: { 'organic-house': 0.3, 'afro-house': 0.3, 'deep-house': 0.3, 'tech-house': 0.1 },
    };
    const shared = matchScore(a, b, { names: { 'afro-house': 'Afro house' } }).reasons.filter(
      (r) => r.kind === 'shared-subgenre',
    );
    expect(shared).toEqual([
      {
        kind: 'shared-subgenre',
        subgenre: 'afro-house',
        share: expect.closeTo(0.3, 10) as number,
        text: 'Both draw on Afro house',
      },
      {
        kind: 'shared-subgenre',
        subgenre: 'deep-house',
        share: expect.closeTo(0.3, 10) as number,
        text: 'Both draw on deep house',
      },
    ]);
  });

  it('skips subgenres whose shared share is too small to mention', () => {
    const reasons = matchScore(
      { dna: TECH, mix: { 'tech-house': 0.9, 'deep-house': 0.1 } },
      { dna: TECH, mix: { 'deep-house': 0.9, 'tech-house': 0.1 } },
    ).reasons;
    expect(reasons.some((r) => r.kind === 'shared-subgenre')).toBe(false);
  });

  it('names up to two shared distinctive traits, strongest first', () => {
    // Strength = mean |value − 5|: melody 3.5, energy 3.5, percussion 3, vocals 3, tempo 2.
    const reasons = matchScore({ dna: TECH }, { dna: { ...TECH, energy: 9, melody: 1 } }).reasons;
    expect(reasons.filter((r) => r.kind === 'shared-trait')).toEqual([
      {
        kind: 'shared-trait',
        dimension: 'melody',
        pole: 'low',
        text: 'Shared trait: loop-based',
      },
      {
        kind: 'shared-trait',
        dimension: 'energy',
        pole: 'high',
        text: 'Shared trait: peak-time energy',
      },
    ]);
  });

  it('breaks trait ties by dimension order', () => {
    const a: Dna = { tempo: 2, groove: 8, percussion: 2, melody: 5, vocals: 5, energy: 5 };
    const traits = matchScore({ dna: a }, { dna: a }).reasons.filter(
      (r) => r.kind === 'shared-trait',
    );
    expect(traits.map((r) => r.dimension)).toEqual(['tempo', 'groove']);
  });

  it('does not call a trait shared when the values are far apart', () => {
    const reasons = matchScore(
      { dna: { ...DEEP, energy: 0 } },
      { dna: { ...DEEP, energy: 3 } },
    ).reasons;
    expect(reasons.some((r) => r.kind === 'shared-trait' && r.dimension === 'energy')).toBe(false);
  });

  it('reports the biggest difference only when it is large, ties by dimension order', () => {
    const close = matchScore({ dna: DEEP }, { dna: { ...DEEP, vocals: 6 } }).reasons;
    expect(close.some((r) => r.kind === 'main-difference')).toBe(false);

    const tied = matchScore(
      { dna: uniformDna(5) },
      { dna: { ...uniformDna(5), vocals: 9, groove: 1 } },
    ).reasons;
    expect(tied.find((r) => r.kind === 'main-difference')).toEqual({
      kind: 'main-difference',
      dimension: 'groove',
      a: 5,
      b: 1,
      text: 'Main difference: groove (5.0 vs 1.0)',
    });
  });

  it('orders reasons: summary, shared subgenres, shared traits, main difference', () => {
    const kinds = matchScore(
      { dna: TECH, mix: { 'tech-house': 1 } },
      { dna: { ...TECH, vocals: 8 }, mix: { 'tech-house': 1 } },
    ).reasons.map((r) => r.kind);
    expect(kinds).toEqual([
      'summary',
      'shared-subgenre',
      'shared-trait',
      'shared-trait',
      'main-difference',
    ]);
  });
});
