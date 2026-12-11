import { describe, expect, it } from 'vitest';
import { MAX_FLAG_BODY_BYTES, groupFlags, parseFlag, type FlagRow } from './flag';

const KNOWN = ['deep-house', 'tech-house', 'afro-house'];
const good = {
  track: 'nora-en-pure-come-with-me-original-mix',
  labelled: 'deep-house',
  suggested: 'tech-house',
  source: 'daily',
  date: '2026-12-11',
};
const parse = (o: unknown) => parseFlag(JSON.stringify(o), KNOWN);

describe('parseFlag', () => {
  it('accepts a valid flag, from the daily or practice', () => {
    expect(parse(good)).toEqual({ ok: true, flag: good });
    expect(parse({ ...good, source: 'practice' })).toMatchObject({ ok: true });
  });

  it('accepts "other" as the suggestion', () => {
    expect(parse({ ...good, suggested: 'other' })).toMatchObject({ ok: true });
  });

  it.each([
    ['unknown labelled', { ...good, labelled: 'polka' }],
    ['"other" as labelled', { ...good, labelled: 'other' }],
    ['unknown suggested', { ...good, suggested: 'polka' }],
    ['suggested equals labelled', { ...good, suggested: 'deep-house' }],
    ['bad track id', { ...good, track: 'Has Spaces' }],
    ['track id with a slash', { ...good, track: '../x' }],
    ['empty track id', { ...good, track: '' }],
    ['over-long track id', { ...good, track: 'a'.repeat(121) }],
    ['bad source', { ...good, source: 'home' }],
    ['bad date shape', { ...good, date: '11-12-2026' }],
    ['impossible date', { ...good, date: '2026-02-30' }],
    ['missing date', { ...good, date: undefined }],
    ['non-string track', { ...good, track: 7 }],
    ['an extra prop', { ...good, ip: '1.2.3.4' }],
  ])('rejects %s', (_name, body) => {
    expect(parse(body)).toMatchObject({ ok: false });
  });

  it('rejects non-objects and invalid JSON', () => {
    expect(parseFlag('[]', KNOWN)).toMatchObject({ ok: false });
    expect(parseFlag('null', KNOWN)).toMatchObject({ ok: false });
    expect(parseFlag('{nope', KNOWN)).toMatchObject({ ok: false });
  });

  it('rejects a body over 1 KB and a missing body', () => {
    const big = JSON.stringify({ ...good, pad: 'x'.repeat(MAX_FLAG_BODY_BYTES) });
    expect(parseFlag(big, KNOWN)).toEqual({ ok: false, error: 'body too large' });
    expect(parseFlag(null, KNOWN)).toEqual({ ok: false, error: 'body too large' });
  });

  it('counts bytes, not characters', () => {
    const wide = JSON.stringify({ ...good, pad: 'é'.repeat(600) });
    expect(parseFlag(wide, KNOWN)).toEqual({ ok: false, error: 'body too large' });
  });
});

const row = (over: Partial<FlagRow> = {}): FlagRow => ({
  track_id: 't1',
  labelled: 'deep-house',
  suggested: 'tech-house',
  game_date: '2026-12-10',
  created_at: '2026-12-10 09:00:00',
  ...over,
});

describe('groupFlags', () => {
  it('is empty for no rows', () => {
    expect(groupFlags([])).toEqual([]);
  });

  it('groups by track with counted suggestions, most chosen first', () => {
    const rows = [
      row({ suggested: 'tech-house' }),
      row({ suggested: 'other', created_at: '2026-12-11 10:00:00' }),
      row({ suggested: 'tech-house', created_at: '2026-12-12 10:00:00' }),
    ];
    expect(groupFlags(rows)).toEqual([
      {
        track: 't1',
        labelled: 'deep-house',
        suggestions: [
          { suggested: 'tech-house', count: 2 },
          { suggested: 'other', count: 1 },
        ],
        total: 3,
        first: '2026-12-10',
        last: '2026-12-12',
      },
    ]);
  });

  it('orders by total, then by most recent, then by id; ties on suggestion by name', () => {
    const groups = groupFlags([
      row({ track_id: 'a', created_at: '2026-12-01 00:00:00' }),
      row({ track_id: 'b', created_at: '2026-12-05 00:00:00' }),
      row({ track_id: 'c', created_at: '2026-12-02 00:00:00' }),
      row({ track_id: 'c', suggested: 'afro-house', created_at: '2026-12-02 00:00:00' }),
    ]);
    expect(groups.map((g) => g.track)).toEqual(['c', 'b', 'a']);
    expect(groups[0]?.suggestions.map((s) => s.suggested)).toEqual(['afro-house', 'tech-house']);
  });

  it('keeps one track labelled two ways as two entries', () => {
    const groups = groupFlags([row(), row({ labelled: 'tech-house', suggested: 'other' })]);
    expect(groups).toHaveLength(2);
  });

  it('falls back to the game date when created_at is empty', () => {
    const [g] = groupFlags([row({ created_at: '' })]);
    expect(g?.first).toBe('2026-12-10');
  });
});
