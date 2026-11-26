import { describe, expect, it } from 'vitest';
import {
  EMPTY_EAR_PROFILE,
  EMPTY_TASTE,
  TASTE_DECAY,
  earAccuracy,
  earSummary,
  recordAnswer,
  tasteFromSignals,
  updateTaste,
} from './profile';
import { uniformDna, type Dna } from './types';

const LOW = uniformDna(2);
const HIGH = uniformDna(8);

const expectDnaClose = (actual: Dna | null, expected: Dna) => {
  expect(actual).not.toBeNull();
  for (const [dim, value] of Object.entries(expected)) {
    expect(actual?.[dim as keyof Dna]).toBeCloseTo(value, 10);
  }
};

describe('taste DNA', () => {
  it('starts empty', () => {
    expect(EMPTY_TASTE).toEqual({ dna: null, mix: {}, weight: 0, mixWeight: 0, count: 0 });
  });

  it('takes the first signal as is', () => {
    const state = updateTaste(EMPTY_TASTE, { kind: 'like', dna: LOW, mix: { 'deep-house': 1 } });
    expect(state).toEqual({
      dna: LOW,
      mix: { 'deep-house': 1 },
      weight: 1,
      mixWeight: 1,
      count: 1,
    });
  });

  it('is a decayed running mean: newer signals count more', () => {
    const state = tasteFromSignals([
      { kind: 'like', dna: LOW },
      { kind: 'id-go', dna: HIGH },
    ]);
    // old weight 1 decays to TASTE_DECAY, new signal weighs 1.
    const expected = (TASTE_DECAY * 2 + 8) / (TASTE_DECAY + 1);
    expectDnaClose(state.dna, uniformDna(expected));
    expect(state.dna?.energy).toBeGreaterThan(5);
    expect(state.weight).toBeCloseTo(TASTE_DECAY + 1, 10);
    expect(state.count).toBe(2);
  });

  it('equals a plain mean when decay is 1', () => {
    const state = tasteFromSignals(
      [
        { kind: 'like', dna: LOW },
        { kind: 'like', dna: HIGH },
        { kind: 'like', dna: HIGH },
      ],
      { decay: 1 },
    );
    expectDnaClose(state.dna, uniformDna(6));
  });

  it('weights signal kinds through options', () => {
    const state = tasteFromSignals(
      [
        { kind: 'like', dna: LOW },
        { kind: 'id-go', dna: HIGH },
      ],
      { decay: 1, weights: { like: 1, 'id-go': 3 } },
    );
    expectDnaClose(state.dna, uniformDna(6.5));
  });

  it('ignores a signal whose kind has zero weight', () => {
    const state = updateTaste(EMPTY_TASTE, { kind: 'like', dna: LOW }, { weights: { like: 0 } });
    expect(state).toBe(EMPTY_TASTE);
  });

  it('tracks the decayed subgenre mix separately from DNA', () => {
    const state = tasteFromSignals(
      [
        { kind: 'like', dna: LOW, mix: { 'deep-house': 1 } },
        { kind: 'like', dna: LOW },
        { kind: 'like', dna: HIGH, mix: { 'tech-house': 2, 'deep-house': 2 } },
      ],
      { decay: 1 },
    );
    expect(state.mixWeight).toBe(2);
    expect(state.mix['deep-house']).toBeCloseTo(0.75, 10);
    expect(state.mix['tech-house']).toBeCloseTo(0.25, 10);
    expect(state.weight).toBe(3);
  });

  it('treats an empty mix like no mix', () => {
    const state = updateTaste(EMPTY_TASTE, { kind: 'like', dna: LOW, mix: {} });
    expect(state.mix).toEqual({});
    expect(state.mixWeight).toBe(0);
  });

  it('handles all-zero DNA signals', () => {
    expect(tasteFromSignals([{ kind: 'like', dna: uniformDna(0) }]).dna).toEqual(uniformDna(0));
  });

  it('returns the empty state for no signals', () => {
    expect(tasteFromSignals([])).toEqual(EMPTY_TASTE);
  });

  it.each([0, -0.5, 1.5, Number.NaN])('rejects decay %s', (decay) => {
    expect(() => updateTaste(EMPTY_TASTE, { kind: 'like', dna: LOW }, { decay })).toThrow(
      RangeError,
    );
  });

  it('does not mutate the previous state', () => {
    const first = updateTaste(EMPTY_TASTE, { kind: 'like', dna: LOW, mix: { a: 1 } });
    const snapshot = structuredClone(first);
    updateTaste(first, { kind: 'like', dna: HIGH, mix: { b: 1 } });
    expect(first).toEqual(snapshot);
  });
});

describe('ear profile', () => {
  it('counts answers per subgenre', () => {
    let profile = EMPTY_EAR_PROFILE;
    profile = recordAnswer(profile, 'deep-house', true);
    profile = recordAnswer(profile, 'deep-house', false);
    profile = recordAnswer(profile, 'tech-house', true);
    expect(profile).toEqual({
      'deep-house': { correct: 1, total: 2 },
      'tech-house': { correct: 1, total: 1 },
    });
  });

  it('does not mutate the previous profile', () => {
    const before = recordAnswer(EMPTY_EAR_PROFILE, 'deep-house', true);
    recordAnswer(before, 'deep-house', true);
    expect(before).toEqual({ 'deep-house': { correct: 1, total: 1 } });
    expect(EMPTY_EAR_PROFILE).toEqual({});
  });

  it('reports accuracy, or null for an unseen subgenre', () => {
    const profile = { 'deep-house': { correct: 3, total: 4 } };
    expect(earAccuracy(profile, 'deep-house')).toBe(0.75);
    expect(earAccuracy(profile, 'afro-house')).toBeNull();
    expect(earAccuracy({ x: { correct: 0, total: 0 } }, 'x')).toBeNull();
  });

  it('summarises by accuracy, then attempts, then slug', () => {
    const profile = {
      'tech-house': { correct: 1, total: 2 },
      'deep-house': { correct: 2, total: 4 },
      'afro-house': { correct: 2, total: 4 },
      'lo-fi-house': { correct: 3, total: 3 },
      'organic-house': { correct: 0, total: 0 },
    };
    expect(earSummary(profile).map((e) => e.subgenre)).toEqual([
      'lo-fi-house',
      'afro-house',
      'deep-house',
      'tech-house',
    ]);
    expect(earSummary(profile)[0]).toEqual({
      subgenre: 'lo-fi-house',
      correct: 3,
      total: 3,
      accuracy: 1,
    });
  });

  it('can hide subgenres with too few attempts', () => {
    const profile = {
      'deep-house': { correct: 1, total: 1 },
      'tech-house': { correct: 2, total: 5 },
    };
    expect(earSummary(profile, { minAttempts: 3 }).map((e) => e.subgenre)).toEqual(['tech-house']);
  });
});
