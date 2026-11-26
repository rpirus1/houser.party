import { describe, expect, it } from 'vitest';
import { averageDna, averageMix, labelsToMix, mixToDna, primarySubgenre, trackDna } from './dna';
import { uniformDna, type Dna } from './types';

const DEEP: Dna = { tempo: 3, groove: 4, percussion: 3, melody: 5, vocals: 4, energy: 3 };
const TECH: Dna = { tempo: 7, groove: 6, percussion: 2, melody: 2, vocals: 2, energy: 8 };
const AFRO: Dna = { tempo: 5, groove: 7, percussion: 9, melody: 6, vocals: 5, energy: 6 };
const SUBGENRES = { 'deep-house': DEEP, 'tech-house': TECH, 'afro-house': AFRO };

const expectDnaClose = (actual: Dna | null, expected: Dna) => {
  expect(actual).not.toBeNull();
  for (const [dim, value] of Object.entries(expected)) {
    expect(actual?.[dim as keyof Dna]).toBeCloseTo(value, 10);
  }
};

describe('labelsToMix', () => {
  it('normalises confidences into shares', () => {
    expect(
      labelsToMix([
        { subgenre: 'deep-house', confidence: 0.9 },
        { subgenre: 'tech-house', confidence: 0.3 },
      ]),
    ).toEqual({ 'deep-house': 0.75, 'tech-house': 0.25 });
  });

  it('keeps the highest confidence when a subgenre is labelled by several sources', () => {
    expect(
      labelsToMix([
        { subgenre: 'deep-house', confidence: 0.6, source: 'discogs' },
        { subgenre: 'deep-house', confidence: 0.9, source: 'curator' },
        { subgenre: 'tech-house', confidence: 0.9, source: 'model' },
      ]),
    ).toEqual({ 'deep-house': 0.5, 'tech-house': 0.5 });
  });

  it('skips unknown subgenres when a known set is given', () => {
    expect(
      labelsToMix(
        [
          { subgenre: 'deep-house', confidence: 0.5 },
          { subgenre: 'vaporwave', confidence: 0.9 },
        ],
        new Set(['deep-house']),
      ),
    ).toEqual({ 'deep-house': 1 });
  });

  it('ignores zero, negative and NaN confidences', () => {
    expect(
      labelsToMix([
        { subgenre: 'a', confidence: 0 },
        { subgenre: 'b', confidence: -1 },
        { subgenre: 'c', confidence: Number.NaN },
      ]),
    ).toEqual({});
  });

  it('returns an empty mix for no labels', () => {
    expect(labelsToMix([])).toEqual({});
  });
});

describe('primarySubgenre', () => {
  it('returns the largest share', () => {
    expect(primarySubgenre({ 'deep-house': 0.3, 'tech-house': 0.7 })).toBe('tech-house');
  });

  it('breaks confidence ties by slug so the result is deterministic', () => {
    expect(primarySubgenre({ 'tech-house': 0.5, 'deep-house': 0.5 })).toBe('deep-house');
  });

  it('returns null for an empty mix', () => {
    expect(primarySubgenre({})).toBeNull();
  });
});

describe('mixToDna', () => {
  it('returns the subgenre DNA for a single-subgenre mix', () => {
    expect(mixToDna({ 'deep-house': 1 }, SUBGENRES)).toEqual(DEEP);
  });

  it('is the share-weighted mean of subgenre DNAs', () => {
    expectDnaClose(mixToDna({ 'deep-house': 0.75, 'tech-house': 0.25 }, SUBGENRES), {
      tempo: 4,
      groove: 4.5,
      percussion: 2.75,
      melody: 4.25,
      vocals: 3.5,
      energy: 4.25,
    });
  });

  it('renormalises over known subgenres when some are unknown', () => {
    expect(mixToDna({ 'deep-house': 0.5, vaporwave: 0.5 }, SUBGENRES)).toEqual(DEEP);
  });

  it('accepts shares that do not sum to 1', () => {
    expectDnaClose(mixToDna({ 'deep-house': 2, 'tech-house': 2 }, SUBGENRES), {
      tempo: 5,
      groove: 5,
      percussion: 2.5,
      melody: 3.5,
      vocals: 3,
      energy: 5.5,
    });
  });

  it('returns null for an empty or all-unknown mix', () => {
    expect(mixToDna({}, SUBGENRES)).toBeNull();
    expect(mixToDna({ vaporwave: 1 }, SUBGENRES)).toBeNull();
  });

  it('handles an all-zero subgenre DNA', () => {
    expect(mixToDna({ silent: 1 }, { silent: uniformDna(0) })).toEqual(uniformDna(0));
  });
});

describe('trackDna', () => {
  it('is the confidence-weighted subgenre DNA', () => {
    expectDnaClose(
      trackDna(
        [
          { subgenre: 'deep-house', confidence: 0.9 },
          { subgenre: 'tech-house', confidence: 0.3 },
        ],
        SUBGENRES,
      ),
      { tempo: 4, groove: 4.5, percussion: 2.75, melody: 4.25, vocals: 3.5, energy: 4.25 },
    );
  });

  it('overrides tempo with the real BPM', () => {
    const result = trackDna([{ subgenre: 'deep-house', confidence: 1 }], SUBGENRES, 124);
    expect(result).toEqual({ ...DEEP, tempo: expect.closeTo(5.6, 10) as number });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
    ['NaN', Number.NaN],
  ])('falls back to subgenre tempo when BPM is missing (%s)', (_label, bpm) => {
    expect(trackDna([{ subgenre: 'deep-house', confidence: 1 }], SUBGENRES, bpm)).toEqual(DEEP);
  });

  it('weights tied confidences equally', () => {
    expectDnaClose(
      trackDna(
        [
          { subgenre: 'deep-house', confidence: 0.8 },
          { subgenre: 'tech-house', confidence: 0.8 },
        ],
        SUBGENRES,
      ),
      { tempo: 5, groove: 5, percussion: 2.5, melody: 3.5, vocals: 3, energy: 5.5 },
    );
  });

  it('ignores labels for unknown subgenres', () => {
    expect(
      trackDna(
        [
          { subgenre: 'deep-house', confidence: 0.4 },
          { subgenre: 'vaporwave', confidence: 1 },
        ],
        SUBGENRES,
      ),
    ).toEqual(DEEP);
  });

  it('returns null without any usable label, even when BPM is known', () => {
    expect(trackDna([], SUBGENRES, 124)).toBeNull();
    expect(trackDna([{ subgenre: 'vaporwave', confidence: 1 }], SUBGENRES)).toBeNull();
  });
});

describe('averageDna', () => {
  it('weights each DNA (default weight 1)', () => {
    expectDnaClose(averageDna([{ dna: DEEP }, { dna: TECH, weight: 3 }]), {
      tempo: 6,
      groove: 5.5,
      percussion: 2.25,
      melody: 2.75,
      vocals: 2.5,
      energy: 6.75,
    });
  });

  it('returns the only DNA unchanged', () => {
    expect(averageDna([{ dna: AFRO }])).toEqual(AFRO);
  });

  it('skips zero, negative and NaN weights', () => {
    expect(
      averageDna([
        { dna: DEEP, weight: 2 },
        { dna: TECH, weight: 0 },
        { dna: TECH, weight: -1 },
        { dna: TECH, weight: Number.NaN },
      ]),
    ).toEqual(DEEP);
  });

  it('returns null for an empty list or when every weight is unusable', () => {
    expect(averageDna([])).toBeNull();
    expect(averageDna([{ dna: DEEP, weight: 0 }])).toBeNull();
  });

  it('averages all-zero DNAs to all-zero', () => {
    expect(averageDna([{ dna: uniformDna(0) }, { dna: uniformDna(0) }])).toEqual(uniformDna(0));
  });
});

describe('averageMix', () => {
  it('is the weighted mean of normalised mixes', () => {
    const result = averageMix([
      { mix: { 'deep-house': 1 } },
      { mix: { 'deep-house': 1, 'tech-house': 1 }, weight: 2 },
    ]);
    expect(result['deep-house']).toBeCloseTo(2 / 3, 10);
    expect(result['tech-house']).toBeCloseTo(1 / 3, 10);
  });

  it('ignores empty mixes and unusable weights', () => {
    expect(
      averageMix([
        { mix: {} },
        { mix: { 'afro-house': 1 } },
        { mix: { 'tech-house': 1 }, weight: 0 },
      ]),
    ).toEqual({ 'afro-house': 1 });
  });

  it('returns an empty mix when nothing is usable', () => {
    expect(averageMix([])).toEqual({});
    expect(averageMix([{ mix: {} }])).toEqual({});
  });
});
