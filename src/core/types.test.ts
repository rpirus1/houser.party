import { describe, expect, it } from 'vitest';
import {
  DIMENSIONS,
  clampDna,
  isDna,
  mixEntries,
  normalizeMix,
  roundDna,
  uniformDna,
  type Dna,
} from './types';

const dna = (v: Partial<Dna> = {}): Dna => ({ ...uniformDna(5), ...v });

describe('DIMENSIONS', () => {
  it('lists the six BRIEF §8 dimensions in a fixed order', () => {
    expect(DIMENSIONS).toEqual(['tempo', 'groove', 'percussion', 'melody', 'vocals', 'energy']);
  });
});

describe('isDna', () => {
  it('accepts a full DNA inside 0–10', () => {
    expect(isDna(dna({ tempo: 0, energy: 10 }))).toBe(true);
  });

  it.each([
    ['null', null],
    ['a number', 5],
    ['a missing dimension', { tempo: 1, groove: 1, percussion: 1, melody: 1, vocals: 1 }],
    ['an out-of-range value', { ...uniformDna(5), vocals: 11 }],
    ['a negative value', { ...uniformDna(5), vocals: -0.1 }],
    ['NaN', { ...uniformDna(5), melody: Number.NaN }],
    ['a string value', { ...uniformDna(5), groove: '5' }],
  ])('rejects %s', (_label, value) => {
    expect(isDna(value)).toBe(false);
  });
});

describe('clampDna', () => {
  it('clamps each dimension into 0–10 and maps NaN to the midpoint', () => {
    expect(
      clampDna({
        tempo: -3,
        groove: 12,
        percussion: 4.25,
        melody: Number.NaN,
        vocals: 0,
        energy: 10,
      }),
    ).toEqual({ tempo: 0, groove: 10, percussion: 4.25, melody: 5, vocals: 0, energy: 10 });
  });
});

describe('roundDna', () => {
  it('rounds to one decimal by default', () => {
    expect(roundDna(dna({ tempo: 5.55, groove: 3.04, energy: 9.96 }))).toEqual(
      dna({ tempo: 5.6, groove: 3, energy: 10 }),
    );
  });

  it('accepts other precisions', () => {
    expect(roundDna(dna({ tempo: 5.555 }), 0).tempo).toBe(6);
    expect(roundDna(dna({ tempo: 5.555 }), 2).tempo).toBeCloseTo(5.56, 10);
  });
});

describe('normalizeMix', () => {
  it('scales shares so they sum to 1', () => {
    expect(normalizeMix({ 'afro-house': 3, 'organic-house': 1 })).toEqual({
      'afro-house': 0.75,
      'organic-house': 0.25,
    });
  });

  it('drops zero, negative and non-finite shares', () => {
    expect(normalizeMix({ a: 1, b: 0, c: -2, d: Number.NaN, e: Number.POSITIVE_INFINITY })).toEqual(
      { a: 1 },
    );
  });

  it('returns an empty mix when nothing positive is left', () => {
    expect(normalizeMix({})).toEqual({});
    expect(normalizeMix({ a: 0 })).toEqual({});
  });
});

describe('mixEntries', () => {
  it('sorts by share descending, then slug ascending for ties', () => {
    expect(mixEntries({ b: 0.25, c: 0.5, a: 0.25 })).toEqual([
      ['c', 0.5],
      ['a', 0.25],
      ['b', 0.25],
    ]);
  });
});
