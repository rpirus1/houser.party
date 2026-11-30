import { describe, expect, it } from 'vitest';
import {
  CURATOR_SOURCE,
  DEFAULT_CONFIDENCE,
  TARGET_APPROVED,
  clampConfidence,
  curatorLabel,
  dropRank,
  isGameEligible,
  isReorder,
  normalizeOrder,
  planAction,
  rankOf,
  reorderTracks,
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

  it('move keeps the status and relabels the curator label for the target, same confidence', () => {
    const p = planAction(
      track({
        status: 'approved',
        labels: [label('deep-house', 0.85), label('x', 1, 'discogs')],
        notes: 'n',
      }),
      'deep-house',
      { type: 'move', to: 'tech-house' },
    );
    expect(p.moveTo).toBe('tech-house');
    expect(p.status).toBe('approved');
    expect(p.notes).toBe('n');
    expect(p.labels).toEqual([label('tech-house', 0.85), label('x', 1, 'discogs')]);
  });

  it('move of a track without a curator label adds one with the default confidence', () => {
    const p = planAction(track({ labels: [label('x', 1, 'discogs')] }), 'deep-house', {
      type: 'move',
      to: 'tech-house',
    });
    expect(p.status).toBe('candidate');
    expect(p.labels).toEqual([label('x', 1, 'discogs'), label('tech-house', DEFAULT_CONFIDENCE)]);
  });

  it('move keeps an existing curator label for the target and drops the source one', () => {
    const p = planAction(
      track({ labels: [label('deep-house', 0.95), label('tech-house', 0.7)] }),
      'deep-house',
      { type: 'move', to: 'tech-house' },
    );
    expect(p.labels).toEqual([label('tech-house', 0.7)]);
  });

  it('move keeps the status of a rejected track', () => {
    expect(planAction(track({ status: 'rejected' }), 'a', { type: 'move', to: 'b' }).status).toBe(
      'rejected',
    );
  });

  it('reorder actions change no field', () => {
    const t = track({ status: 'approved', labels: [label('s', 0.9)], notes: 'x' });
    for (const action of [
      { type: 'reorder', toRank: 3 },
      { type: 'up' },
      { type: 'down' },
      { type: 'top' },
    ] as const) {
      expect(planAction(t, 's', action)).toEqual({
        status: 'approved',
        labels: [label('s', 0.9)],
        notes: 'x',
      });
      expect(isReorder(action)).toBe(true);
    }
    expect(isReorder({ type: 'reject' })).toBe(false);
  });
});

const row = (id: string, status: CurateTrack['status']) => ({ id, status });
const ids = (rows: readonly { id: string }[] | undefined) =>
  (rows ?? []).map((r) => r.id).join(',');
const sample = [
  row('c1', 'candidate'),
  row('a1', 'approved'),
  row('r1', 'rejected'),
  row('a2', 'approved'),
  row('c2', 'candidate'),
  row('a3', 'approved'),
  row('r2', 'rejected'),
];

describe('normalizeOrder', () => {
  it('puts approved first, then candidates, then rejected, keeping order inside each group', () => {
    expect(ids(normalizeOrder(sample))).toBe('a1,a2,a3,c1,c2,r1,r2');
  });

  it('keeps the rank of every approved track', () => {
    const before = sample.filter((t) => t.status === 'approved').map((t) => t.id);
    const after = normalizeOrder(sample).filter((t) => t.status === 'approved');
    expect(after.map((t) => t.id)).toEqual(before);
    expect(rankOf(normalizeOrder(sample), 'a2')).toBe(rankOf(sample, 'a2'));
  });

  it('is idempotent, does not mutate and returns the same objects', () => {
    const copy = [...sample];
    const once = normalizeOrder(sample);
    expect(sample).toEqual(copy);
    expect(normalizeOrder(once)).toEqual(once);
    expect(once[0]).toBe(sample[1]);
    expect(normalizeOrder([])).toEqual([]);
  });

  it('a track that just became approved lands at the end of the approved block', () => {
    const norm = normalizeOrder(sample); // a1,a2,a3,c1,c2,r1,r2
    const approve = (id: string) =>
      norm.map((t) => (t.id === id ? { ...t, status: 'approved' as const } : t));
    expect(ids(normalizeOrder(approve('c1')))).toBe('a1,a2,a3,c1,c2,r1,r2');
    expect(ids(normalizeOrder(approve('c2')))).toBe('a1,a2,a3,c2,c1,r1,r2');
    expect(ids(normalizeOrder(approve('r1')))).toBe('a1,a2,a3,r1,c1,c2,r2');
  });
});

describe('rankOf', () => {
  it('counts approved tracks only, from 1', () => {
    expect(rankOf(sample, 'a1')).toBe(1);
    expect(rankOf(sample, 'a3')).toBe(3);
    expect(rankOf(sample, 'c1')).toBeUndefined();
    expect(rankOf(sample, 'nope')).toBeUndefined();
  });
});

describe('reorderTracks', () => {
  const norm = normalizeOrder(sample); // a1,a2,a3,c1,c2,r1,r2

  it('reorder puts the track at the 1-based rank', () => {
    const r = reorderTracks(norm, 'a3', { type: 'reorder', toRank: 1 });
    expect(ids(r?.tracks)).toBe('a3,a1,a2,c1,c2,r1,r2');
    expect(r).toMatchObject({ from: 3, to: 1 });
    expect(ids(reorderTracks(norm, 'a1', { type: 'reorder', toRank: 3 })?.tracks)).toBe(
      'a2,a3,a1,c1,c2,r1,r2',
    );
    expect(ids(reorderTracks(norm, 'a1', { type: 'reorder', toRank: 2 })?.tracks)).toBe(
      'a2,a1,a3,c1,c2,r1,r2',
    );
  });

  it('clamps the rank to the approved list', () => {
    expect(reorderTracks(norm, 'a1', { type: 'reorder', toRank: 99 })?.to).toBe(3);
    expect(reorderTracks(norm, 'a3', { type: 'reorder', toRank: 0 })?.to).toBe(1);
    expect(reorderTracks(norm, 'a3', { type: 'reorder', toRank: -4 })?.to).toBe(1);
    expect(reorderTracks(norm, 'a2', { type: 'reorder', toRank: NaN })?.to).toBe(2);
    expect(reorderTracks(norm, 'a1', { type: 'reorder', toRank: 2.9 })?.to).toBe(2);
  });

  it('up, down and top move one place or to #1 and stop at the ends', () => {
    expect(ids(reorderTracks(norm, 'a2', { type: 'up' })?.tracks)).toBe('a2,a1,a3,c1,c2,r1,r2');
    expect(ids(reorderTracks(norm, 'a2', { type: 'down' })?.tracks)).toBe('a1,a3,a2,c1,c2,r1,r2');
    expect(ids(reorderTracks(norm, 'a3', { type: 'top' })?.tracks)).toBe('a3,a1,a2,c1,c2,r1,r2');
    expect(reorderTracks(norm, 'a1', { type: 'up' })).toMatchObject({ from: 1, to: 1 });
    expect(reorderTracks(norm, 'a3', { type: 'down' })).toMatchObject({ from: 3, to: 3 });
    expect(reorderTracks(norm, 'a1', { type: 'top' })).toMatchObject({ from: 1, to: 1 });
  });

  it('works on a list that is not normalized yet', () => {
    expect(ids(reorderTracks(sample, 'a3', { type: 'up' })?.tracks)).toBe('a1,a3,a2,c1,c2,r1,r2');
  });

  it('refuses a track that is not approved, or unknown', () => {
    expect(reorderTracks(norm, 'c1', { type: 'top' })).toBeUndefined();
    expect(reorderTracks(norm, 'r1', { type: 'up' })).toBeUndefined();
    expect(reorderTracks(norm, 'zzz', { type: 'up' })).toBeUndefined();
  });

  it('does not mutate its input', () => {
    const copy = [...norm];
    reorderTracks(norm, 'a3', { type: 'top' });
    expect(norm).toEqual(copy);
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

describe('dropRank', () => {
  const list = ['a', 'b', 'c', 'd'];

  it('gives the final rank for a drop before or after a row', () => {
    expect(dropRank(list, 'd', 'a', false)).toBe(1);
    expect(dropRank(list, 'd', 'b', false)).toBe(2);
    expect(dropRank(list, 'd', 'b', true)).toBe(3);
    expect(dropRank(list, 'a', 'd', true)).toBe(4);
    expect(dropRank(list, 'a', 'c', false)).toBe(2);
    expect(dropRank(list, 'a', 'c', true)).toBe(3);
  });

  it('is undefined when nothing would change, or an id is unknown', () => {
    expect(dropRank(list, 'b', 'b', true)).toBeUndefined();
    expect(dropRank(list, 'b', 'a', true)).toBeUndefined(); // already right after a
    expect(dropRank(list, 'b', 'c', false)).toBeUndefined(); // already right before c
    expect(dropRank(list, 'x', 'a', true)).toBeUndefined();
    expect(dropRank(list, 'a', 'x', true)).toBeUndefined();
  });

  it('agrees with reorderTracks', () => {
    const tracks = list.map((id) => ({ id, status: 'approved' as const }));
    const rank = dropRank(list, 'a', 'c', true);
    const res = reorderTracks(tracks, 'a', { type: 'reorder', toRank: rank ?? 0 });
    expect(res?.tracks.map((t) => t.id)).toEqual(['b', 'c', 'a', 'd']);
  });
});
