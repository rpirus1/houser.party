import { describe, expect, it } from 'vitest';
import { CONFLICT_MIN_CONFIDENCE, CURATOR_MIN_CONFIDENCE, gameEligibility } from './eligibility';
import type { SubgenreLabel } from './dna';

const curator = (subgenre: string, confidence: number): SubgenreLabel => ({
  subgenre,
  confidence,
  source: 'curator',
});
const discogs = (subgenre: string, confidence = 1): SubgenreLabel => ({
  subgenre,
  confidence,
  source: 'discogs',
});

describe('gameEligibility (D17)', () => {
  it('uses the D17 thresholds', () => {
    expect(CURATOR_MIN_CONFIDENCE).toBe(0.8);
    expect(CONFLICT_MIN_CONFIDENCE).toBe(0.5);
  });

  it('accepts one confident curator label', () => {
    expect(gameEligibility([curator('afro-house', 0.9)])).toEqual({
      eligible: true,
      answer: 'afro-house',
      reasons: [],
      needsReview: false,
    });
  });

  it('accepts exactly 0.8', () => {
    expect(gameEligibility([curator('afro-house', 0.8)]).eligible).toBe(true);
  });

  it('rejects a track without curator labels, whatever other sources say', () => {
    expect(
      gameEligibility([discogs('afro-house'), { ...discogs('afro-house'), source: 'model' }]),
    ).toEqual({ eligible: false, answer: null, reasons: ['no-curator-label'], needsReview: false });
    expect(gameEligibility([]).reasons).toEqual(['no-curator-label']);
  });

  it('rejects a curator label below 0.8', () => {
    expect(gameEligibility([curator('afro-house', 0.79)])).toEqual({
      eligible: false,
      answer: null,
      reasons: ['low-confidence'],
      needsReview: false,
    });
  });

  it('allows a weak secondary curator label', () => {
    const result = gameEligibility([curator('afro-house', 0.9), curator('organic-house', 0.49)]);
    expect(result.eligible).toBe(true);
    expect(result.answer).toBe('afro-house');
  });

  it('rejects a conflicting secondary curator label', () => {
    expect(
      gameEligibility([curator('afro-house', 0.9), curator('organic-house', 0.5)]).reasons,
    ).toEqual(['conflicting-curator-label']);
  });

  it('treats a confidence tie between curator labels as a conflict', () => {
    const result = gameEligibility([curator('organic-house', 0.85), curator('afro-house', 0.85)]);
    expect(result.eligible).toBe(false);
    expect(result.reasons).toEqual(['conflicting-curator-label']);
  });

  it('collects every reason that applies', () => {
    expect(
      gameEligibility([curator('afro-house', 0.7), curator('organic-house', 0.6)]).reasons,
    ).toEqual(['low-confidence', 'conflicting-curator-label']);
  });

  it('rejects curator labels for unknown subgenres when a known set is given', () => {
    const known = new Set(['afro-house']);
    expect(gameEligibility([curator('vaporwave', 0.9)], { knownSubgenres: known })).toEqual({
      eligible: false,
      answer: null,
      reasons: ['unknown-subgenre'],
      needsReview: false,
    });
    expect(
      gameEligibility([curator('afro-house', 0.9), curator('vaporwave', 0.2)], {
        knownSubgenres: known,
      }).reasons,
    ).toEqual(['unknown-subgenre']);
  });

  it('ignores NaN confidences', () => {
    expect(gameEligibility([curator('afro-house', Number.NaN)]).reasons).toEqual([
      'no-curator-label',
    ]);
  });

  describe('Discogs disagreement', () => {
    it('flags for review when Discogs labels never mention the answer, without blocking it', () => {
      expect(gameEligibility([curator('afro-house', 0.9), discogs('tech-house')])).toEqual({
        eligible: true,
        answer: 'afro-house',
        reasons: [],
        needsReview: true,
      });
    });

    it('does not flag when Discogs lists the answer among others', () => {
      expect(
        gameEligibility([curator('afro-house', 0.9), discogs('tech-house'), discogs('afro-house')])
          .needsReview,
      ).toBe(false);
    });

    it('does not flag when Discogs has no labels', () => {
      expect(gameEligibility([curator('afro-house', 0.9)]).needsReview).toBe(false);
    });

    it('also flags ineligible tracks so curators can fix them', () => {
      const result = gameEligibility([curator('afro-house', 0.7), discogs('tech-house')]);
      expect(result.eligible).toBe(false);
      expect(result.needsReview).toBe(true);
    });
  });
});
