import { describe, expect, it } from 'vitest';
import {
  checkComparisonGraph,
  checkContentGraph,
  checkSubgenreGraph,
  checkTrackGraph,
  comparisonSchema,
  formatZodError,
  listDrafts,
  publishedOnly,
  subgenreSchema,
  trackFileSchema,
  type Comparison,
  type ContentSet,
  type Subgenre,
  type TrackFile,
} from './content-schema';

type Overrides = Partial<Omit<Subgenre, 'relations'>> & {
  relations?: Partial<Subgenre['relations']>;
};

function subgenre(over: Overrides = {}): Subgenre {
  const { relations, ...rest } = over;
  return {
    name: 'Test',
    family: 'house',
    dna: { tempo: 5, groove: 5, percussion: 5, melody: 5, vocals: 5, energy: 5 },
    bpm_min: 120,
    bpm_max: 124,
    era: '2000s',
    summary: 'A short summary.',
    cues: [{ text: 'one' }, { text: 'two' }, { text: 'three' }],
    relations: { related: [], often_confused: [], evolved_from: [], ...relations },
    anchors: { artists: [], labels: [] },
    discogs_styles: [],
    sources: [
      { title: 'a', url: 'https://example.com/a' },
      { title: 'b', url: 'https://example.com/b' },
    ],
    status: 'draft',
    ...rest,
  };
}

function setOf(
  sg: Record<string, Subgenre>,
  comparisons: Record<string, Comparison> = {},
  tracks: Record<string, TrackFile> = {},
): ContentSet {
  return {
    subgenres: new Map(Object.entries(sg)),
    comparisons: new Map(Object.entries(comparisons)),
    tracks: new Map(Object.entries(tracks)),
  };
}

/** Three styles that all list each other: a valid graph. */
function triangle(): Record<string, Subgenre> {
  const rel = (x: string, y: string) => ({ related: [x, y], often_confused: [x, y] });
  return {
    a: subgenre({ relations: rel('b', 'c') }),
    b: subgenre({ relations: rel('a', 'c') }),
    c: subgenre({ relations: rel('a', 'b') }),
  };
}

const messages = (issues: { message: string }[]) => issues.map((i) => i.message).join('\n');

describe('subgenreSchema', () => {
  it('accepts a tagline up to 45 characters and rejects a longer one', () => {
    expect(
      subgenreSchema.safeParse(subgenre({ tagline: 'Sunset, hand drums, nowhere to be.' })).success,
    ).toBe(true);
    const r = subgenreSchema.safeParse(subgenre({ tagline: 'x'.repeat(46) }));
    expect(r.success).toBe(false);
    if (!r.success) expect(JSON.stringify(formatZodError(r.error))).toMatch(/tagline/);
  });

  it('accepts a valid subgenre and fills relation defaults', () => {
    const r = subgenreSchema.safeParse({ ...subgenre(), relations: {} });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.relations.often_confused).toEqual([]);
  });

  it('rejects DNA outside 0-10 with a readable path', () => {
    const bad = subgenre({ dna: { ...subgenre().dna, tempo: 11 } });
    const r = subgenreSchema.safeParse(bad);
    expect(r.success).toBe(false);
    if (!r.success) expect(formatZodError(r.error).join('\n')).toMatch(/^dna\.tempo: /);
  });

  it('rejects non-integer DNA, bad family and bad slugs', () => {
    expect(
      subgenreSchema.safeParse(subgenre({ dna: { ...subgenre().dna, groove: 2.5 } })).success,
    ).toBe(false);
    expect(subgenreSchema.safeParse({ ...subgenre(), family: 'techno' }).success).toBe(false);
    expect(
      subgenreSchema.safeParse(subgenre({ relations: { related: ['Not A Slug'] } })).success,
    ).toBe(false);
  });

  it('rejects a summary over 60 words', () => {
    const long = Array.from({ length: 61 }, (_, i) => `w${i}`).join(' ');
    expect(subgenreSchema.safeParse(subgenre({ summary: long })).success).toBe(false);
    const ok = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    expect(subgenreSchema.safeParse(subgenre({ summary: ok })).success).toBe(true);
  });

  it('requires 3-5 cues, 2+ sources and bpm_min <= bpm_max', () => {
    expect(subgenreSchema.safeParse(subgenre({ cues: [{ text: 'x' }] })).success).toBe(false);
    const six = Array.from({ length: 6 }, () => ({ text: 'x' }));
    expect(subgenreSchema.safeParse(subgenre({ cues: six })).success).toBe(false);
    expect(subgenreSchema.safeParse(subgenre({ sources: [] })).success).toBe(false);
    expect(subgenreSchema.safeParse(subgenre({ bpm_min: 130, bpm_max: 120 })).success).toBe(false);
  });

  it('limits cue timestamps to the 30 s preview', () => {
    const cues = [{ text: 'x', at: 31 }, { text: 'y' }, { text: 'z' }];
    expect(subgenreSchema.safeParse(subgenre({ cues })).success).toBe(false);
  });

  it('rejects an unknown status', () => {
    expect(subgenreSchema.safeParse({ ...subgenre(), status: 'published' }).success).toBe(false);
  });
});

describe('comparisonSchema', () => {
  const base = {
    subgenre_a: 'a',
    subgenre_b: 'b',
    title: 'A vs B',
    summary: 'Short.',
    cues: [{ text: 'x', side: 'a' }, { text: 'y' }],
    status: 'draft',
  };

  it('accepts an optional tagline', () => {
    expect(
      comparisonSchema.safeParse({ ...base, tagline: 'Different rooms, same club.' }).success,
    ).toBe(true);
    expect(comparisonSchema.safeParse({ ...base, tagline: 'x'.repeat(46) }).success).toBe(false);
  });

  it('accepts a valid comparison and defaults cue side to both', () => {
    const r = comparisonSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.cues[1]?.side).toBe('both');
  });

  it('rejects comparing a style with itself', () => {
    expect(comparisonSchema.safeParse({ ...base, subgenre_b: 'a' }).success).toBe(false);
  });
});

describe('trackFileSchema', () => {
  const track = { id: 't1', title: 'T', artist_display: 'A', status: 'candidate' };

  it('accepts a minimal track and fills defaults', () => {
    const r = trackFileSchema.safeParse({ tracks: [track] });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.tracks[0]?.labels).toEqual([]);
  });

  it('rejects confidence outside 0-1, bad ISRC and unknown status', () => {
    const label = { subgenre: 'a', confidence: 1.2, source: 'curator' };
    const parse = (t: object) => trackFileSchema.safeParse({ tracks: [{ ...track, ...t }] });
    expect(parse({ labels: [label] }).success).toBe(false);
    expect(parse({ providers: { isrc: 'nope' } }).success).toBe(false);
    expect(parse({ status: 'maybe' }).success).toBe(false);
  });

  it('treats a file without tracks as empty', () => {
    expect(trackFileSchema.parse({}).tracks).toEqual([]);
  });
});

describe('publishedOnly', () => {
  const entries = [
    { id: 'a', data: { status: 'reviewed' as const } },
    { id: 'b', data: { status: 'draft' as const } },
  ];

  it('drops drafts by default (production)', () => {
    expect(publishedOnly(entries).map((e) => e.id)).toEqual(['a']);
  });

  it('keeps drafts when includeDrafts is true (dev)', () => {
    expect(publishedOnly(entries, true).map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('checkSubgenreGraph', () => {
  it('passes a symmetric graph with enough often_confused', () => {
    expect(checkSubgenreGraph(setOf(triangle()))).toEqual([]);
  });

  it('flags a relation to an unknown slug', () => {
    const sg = triangle();
    sg.a = subgenre({ relations: { related: ['b', 'c', 'zzz'], often_confused: ['b', 'c'] } });
    expect(messages(checkSubgenreGraph(setOf(sg)))).toContain('unknown subgenre "zzz"');
  });

  it('flags asymmetric related', () => {
    const sg = triangle();
    sg.c = subgenre({ relations: { related: ['a'], often_confused: ['a', 'b'] } });
    const out = checkSubgenreGraph(setOf(sg));
    expect(messages(out)).toContain('relations.related is not symmetric');
  });

  it('flags asymmetric often_confused', () => {
    const sg = triangle();
    sg.c = subgenre({ relations: { related: ['a', 'b'], often_confused: ['a'] } });
    const text = messages(checkSubgenreGraph(setOf(sg)));
    expect(text).toContain('relations.often_confused is not symmetric');
    expect(text).toContain('needs at least 2 often_confused');
  });

  it('flags fewer than 2 often_confused', () => {
    const sg = {
      a: subgenre({ relations: { often_confused: ['b'] } }),
      b: subgenre({ relations: { often_confused: ['a'] } }),
    };
    const out = checkSubgenreGraph(setOf(sg));
    expect(out.map((i) => i.file).sort()).toEqual(['subgenres/a.md', 'subgenres/b.md']);
  });

  it('flags self references and duplicates', () => {
    const sg = triangle();
    sg.a = subgenre({ relations: { related: ['a', 'b', 'b', 'c'], often_confused: ['b', 'c'] } });
    const text = messages(checkSubgenreGraph(setOf(sg)));
    expect(text).toContain('points at itself');
    expect(text).toContain('lists the same slug twice');
  });

  it('flags mutual evolved_from, but allows a one-way lineage', () => {
    const sg = triangle();
    sg.a = subgenre({ relations: { ...sg.a?.relations, evolved_from: ['b'] } });
    expect(messages(checkSubgenreGraph(setOf(sg)))).toBe('');
    sg.b = subgenre({ relations: { ...sg.b?.relations, evolved_from: ['a'] } });
    expect(messages(checkSubgenreGraph(setOf(sg)))).toContain('circular');
  });
});

const cmp = (a: string, b: string, extra: Partial<Comparison> = {}): Comparison => ({
  subgenre_a: a,
  subgenre_b: b,
  title: 't',
  summary: 's',
  cues: [
    { text: 'x', side: 'a' },
    { text: 'y', side: 'b' },
  ],
  status: 'draft',
  ...extra,
});

describe('checkComparisonGraph', () => {
  it('passes when both styles exist and the file name matches', () => {
    expect(checkComparisonGraph(setOf(triangle(), { 'a-vs-b': cmp('a', 'b') }))).toEqual([]);
  });

  it('flags unknown styles and a mismatched file name', () => {
    const out = checkComparisonGraph(
      setOf(triangle(), { 'a-vs-z': cmp('a', 'z'), 'b-vs-a': cmp('a', 'b') }),
    );
    const text = messages(out);
    expect(text).toContain('subgenre_b references unknown subgenre "z"');
    expect(text).toContain('file name should be "a-vs-b.md"');
  });
});

describe('checkTrackGraph', () => {
  const file = (id: string, label = 'a'): TrackFile => ({
    tracks: [
      {
        id,
        title: 't',
        artist_display: 'x',
        providers: {},
        labels: [{ subgenre: label, confidence: 0.9, source: 'curator' }],
        status: 'candidate',
      },
    ],
  });

  it('passes valid tracks', () => {
    const set = setOf(triangle(), {}, { a: file('t1'), b: file('t2', 'b') });
    expect(checkTrackGraph(set)).toEqual([]);
  });

  it('flags a file with no subgenre, unknown label slug and duplicate ids', () => {
    const set = setOf(triangle(), {}, { a: file('t1', 'nope'), b: file('t1'), ghost: file('t3') });
    const text = messages(checkTrackGraph(set));
    expect(text).toContain('no subgenre "ghost"');
    expect(text).toContain('unknown subgenre "nope"');
    expect(text).toContain('duplicate track id "t1"');
  });

  it('flags comparison tracks that do not exist', () => {
    const c = cmp('a', 'b', { track_a: 't1', track_b: 'missing' });
    const out = checkTrackGraph(setOf(triangle(), { 'a-vs-b': c }, { a: file('t1') }));
    expect(messages(out)).toBe('track_b references unknown track id "missing"');
  });
});

describe('checkContentGraph / listDrafts', () => {
  it('combines all checks; an empty set is valid', () => {
    expect(checkContentGraph(setOf({}))).toEqual([]);
    const sg = triangle();
    sg.a = subgenre({ relations: { related: ['zzz', 'b', 'c'], often_confused: ['b', 'c'] } });
    expect(checkContentGraph(setOf(sg))).not.toEqual([]);
  });

  it('lists drafts, sorted, and skips reviewed files', () => {
    const sg = triangle();
    sg.b = subgenre({ ...sg.b, status: 'reviewed' });
    expect(listDrafts(setOf(sg, { 'a-vs-b': cmp('a', 'b') }))).toEqual([
      'comparisons/a-vs-b.md',
      'subgenres/a.md',
      'subgenres/c.md',
    ]);
  });
});
