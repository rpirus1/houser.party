import { describe, expect, it } from 'vitest';
import { TEMPO_BPM_MAX, TEMPO_BPM_MIN, bpmToTempo } from './tempo';

describe('bpmToTempo', () => {
  it('maps the 110–135 BPM range linearly onto 0–10', () => {
    expect(TEMPO_BPM_MIN).toBe(110);
    expect(TEMPO_BPM_MAX).toBe(135);
    expect(bpmToTempo(110)).toBe(0);
    expect(bpmToTempo(122.5)).toBe(5);
    expect(bpmToTempo(135)).toBe(10);
    expect(bpmToTempo(124)).toBeCloseTo(5.6, 10);
  });

  it('does not round', () => {
    expect(bpmToTempo(123)).toBeCloseTo(5.2, 10);
    expect(bpmToTempo(121.3)).toBeCloseTo(4.52, 10);
  });

  it('clamps BPMs outside the range', () => {
    expect(bpmToTempo(98)).toBe(0);
    expect(bpmToTempo(174)).toBe(10);
  });

  it.each([
    ['0', 0],
    ['NaN', Number.NaN],
    ['negative', -120],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['null', null],
    ['undefined', undefined],
  ])('returns null for a missing BPM (%s)', (_label, bpm) => {
    expect(bpmToTempo(bpm)).toBeNull();
  });
});
