import { describe, expect, it } from 'vitest';
import {
  CURATOR_SOURCE,
  DEFAULT_CONFIDENCE,
  TARGET_APPROVED,
  clampConfidence,
  curatorLabel,
  isGameEligible,
  planAction,
  summarize,
  type CurateTrack,
  type TrackLabel,
} from './curate';

const label = (subgenre: string, confidence: number, source = CURATOR_SOURCE): TrackLabel => ({
  subgenre,
  confidence,
  source,
});
const track = (over: Partial<CurateTrack> = {}): CurateTrack => ({
  id: 't1',
  status: 'candidate',
  labels: [],
  ...over,
});

describe('clampConfidence', () => {
  it('rounds to two decimals and clamps to 0..1', () => {
    expect(clampConfidence(0.8749)).toBe(0.87);
    expect(clampConfidence(1.4)).toBe(1);
    expect(clampConfidence(-2)).toBe(0);
  });
  it('falls back to the default for non-numbers', () => {
    expect(clampConfidence(Number.NaN)).toBe(DEFAULT_CONFIDENCE);
  });
});

describe('planAction', () => {
  it('approve adds a curator label at the default confidence', () => {
    const p = planAction(track(), 'deep-house', { type: 'approve' });
    expect(p.status).toBe('approved');
    expect(p.labels).toEqual([label('deep-house', 0.9)]);
    expect(p.moveTo).toBeUndefined();
  });

  it('approve uses the given confidence and keeps other labels in order', () => {
    const discogs = label('deep-house', 1, 'discogs');
    const p = planAction(track({ labels: [discogs] }), 'deep-house', {
      type: 'approve',
      confidence: 0.85,
    });
    expect(p.labels).toEqual([discogs, label('deep-house', 0.85)]);
  });

  it('approve updates an existing curator label instead of adding a second', () => {
    const p = planAction(track({ labels: [label('deep-house', 0.6)] }), 'deep-house', {
      type: 'approve',
      confidence: 0.95,
    });
    expect(p.labels).toEqual([label('deep-house', 0.95)]);
  });

  it('reject only changes the status', () => {
    const t = track({ labels: [label('deep-house', 0.9)], notes: 'x' });
    expect(planAction(t, 'deep-house', { type: 'reject' })).toEqual({
      status: 'rejected',
      labels: t.labels,
      notes: 'x',
    });
  });

  it('reset goes back to candidate and drops this subgenre curator label only', () => {
    const keep = label('tech-house', 0.3);
    const t = track({ status: 'approved', labels: [label('deep-house', 0.9), keep] });
    const p = planAction(t, 'deep-house', { type: 'reset' });
    expect(p.status).toBe('candidate');
    expect(p.labels).toEqual([keep]);
  });

  it('note trims, and blank text removes the notes', () => {
    expect(planAction(track(), 's', { type: 'note', notes: '  heard it  ' }).notes).toBe(
      'heard it',
    );
    expect(
      planAction(track({ notes: 'old' }), 's', { type: 'note', notes: '   ' }).notes,
    ).toBeUndefined();
    expect(
      planAction(track({ status: 'approved' }), 's', { type: 'note', notes: 'a' }).status,
    ).toBe('approved');
  });

  it('move relabels for the target as a candidate and drops the source curator label', () => {
    const p = planAction(
      track({ status: 'approved', labels: [label('deep-house', 0.9), label('x', 1, 'discogs')] }),
      'deep-house',
      { type: 'move', to: 'tech-house' },
    );
    expect(p.moveTo).toBe('tech-house');
    expect(p.status).toBe('candidate');
    expect(p.labels).toEqual([label('x', 1, 'discogs'), label('tech-house', 0.9)]);
  });

  it('move keeps an existing curator label for the target', () => {
    const p = planAction(track({ labels: [label('tech-house', 0.7)] }), 'deep-house', {
      type: 'move',
      to: 'tech-house',
    });
    expect(p.labels).toEqual([label('tech-house', 0.7)]);
  });
});

describe('curatorLabel', () => {
  it('finds only curator labels for that subgenre', () => {
    const ls = [label('a', 1, 'discogs'), label('a', 0.9), label('b', 0.9)];
    expect(curatorLabel(ls, 'a')).toEqual(label('a', 0.9));
    expect(curatorLabel(ls, 'c')).toBeUndefined();
  });
});

describe('summarize / isGameEligible (D17)', () => {
  it('counts statuses and eligible approved tracks', () => {
    const tracks = [
      track({ status: 'approved', labels: [label('deep-house', 0.9)] }),
      track({ status: 'approved', labels: [label('deep-house', 0.7)] }), // too low
      track({ status: 'approved', labels: [label('deep-house', 0.9), label('tech-house', 0.6)] }), // conflict
      track({ status: 'approved', labels: [label('tech-house', 0.9)] }), // answer is elsewhere
      track({ status: 'rejected', labels: [label('deep-house', 0.9)] }),
      track({}),
    ];
    expect(summarize(tracks, 'deep-house')).toEqual({
      candidate: 1,
      approved: 4,
      rejected: 1,
      eligible: 1,
      target: TARGET_APPROVED,
    });
  });

  it('respects known subgenres', () => {
    const t = track({ status: 'approved', labels: [label('nope', 0.9)] });
    expect(isGameEligible(t, 'nope', new Set(['deep-house']))).toBe(false);
    expect(isGameEligible(t, 'nope')).toBe(true);
  });

  it('a candidate is never eligible', () => {
    expect(isGameEligible(track({ labels: [label('deep-house', 0.9)] }), 'deep-house')).toBe(false);
  });
});
