import { describe, expect, it } from 'vitest';
import type { Comparison, Track, TrackFile } from './content-schema';
import {
  bodySections,
  buildPairSlug,
  comparisonFaqPage,
  cueSeek,
  formatCueTime,
  groupCues,
  parsePairSlug,
  resolveComparisonTracks,
} from './compare';

const track = (id: string, over: Partial<Track> = {}): Track => ({
  id,
  title: `Title ${id}`,
  artist_display: `Artist ${id}`,
  providers: { deezer_id: id.length * 100 + id.charCodeAt(id.length - 1) },
  labels: [],
  status: 'approved',
  ...over,
});
const file = (...tracks: Track[]): TrackFile => ({ tracks });

const comparison = (over: Partial<Comparison> = {}): Comparison => ({
  subgenre_a: 'deep-house',
  subgenre_b: 'tech-house',
  title: 'Deep house vs tech house',
  summary: 'Chords versus bass.',
  cues: [
    { text: 'one', side: 'a' },
    { text: 'two', side: 'b' },
  ],
  status: 'draft',
  ...over,
});

describe('pair slug', () => {
  it('builds `<a>-vs-<b>`', () => {
    expect(buildPairSlug('deep-house', 'tech-house')).toBe('deep-house-vs-tech-house');
  });

  it('parses it back, including slugs that contain hyphens', () => {
    expect(parsePairSlug('chicago-house-vs-lo-fi-house')).toEqual({
      a: 'chicago-house',
      b: 'lo-fi-house',
    });
  });

  it('round-trips', () => {
    const slug = buildPairSlug('afro-house', 'organic-house');
    expect(parsePairSlug(slug)).toEqual({ a: 'afro-house', b: 'organic-house' });
  });

  it('rejects anything that is not exactly two slugs around one separator', () => {
    for (const bad of [
      '',
      'deep-house',
      '-vs-tech-house',
      'deep-house-vs-',
      'a-vs-b-vs-c',
      'Deep-House-vs-tech-house',
      'deep house-vs-tech-house',
      'a-vs-a',
    ]) {
      expect(parsePairSlug(bad), bad).toBeNull();
    }
  });
});

describe('resolveComparisonTracks', () => {
  const files = new Map<string, TrackFile>([
    ['deep-house', file(track('dh1'), track('dh2'), track('dh3'))],
    ['tech-house', file(track('th1'), track('th2'))],
  ]);

  it('uses the tracks the comparison names', () => {
    const r = resolveComparisonTracks(comparison({ track_a: 'dh2', track_b: 'th2' }), files);
    expect(r.a).toMatchObject({
      id: 'dh2',
      chosen: true,
      title: 'Title dh2',
      artist: 'Artist dh2',
    });
    expect(r.b).toMatchObject({ id: 'th2', chosen: true });
    expect(r.a?.previewKey).toMatch(/^dz:\d+$/);
  });

  it('falls back to the top-ranked approved track when a side is not set', () => {
    const r = resolveComparisonTracks(comparison({ track_a: 'dh3' }), files);
    expect(r.a?.id).toBe('dh3');
    expect(r.b).toMatchObject({ id: 'th1', chosen: false });
  });

  it('falls back when the named track is not approved, unknown, or has no provider id', () => {
    const f = new Map<string, TrackFile>([
      ['deep-house', file(track('dh1', { status: 'candidate' }), track('dh2'))],
      ['tech-house', file(track('th1', { providers: {} }), track('th2'))],
    ]);
    const r = resolveComparisonTracks(comparison({ track_a: 'dh1', track_b: 'th1' }), f);
    expect(r.a).toMatchObject({ id: 'dh2', chosen: false });
    expect(r.b).toMatchObject({ id: 'th2', chosen: false });
    const unknown = resolveComparisonTracks(comparison({ track_a: 'nope' }), f);
    expect(unknown.a).toMatchObject({ id: 'dh2', chosen: false });
  });

  it('accepts a named track that lives in another subgenre file', () => {
    const r = resolveComparisonTracks(comparison({ track_a: 'th2' }), files);
    expect(r.a).toMatchObject({ id: 'th2', chosen: true });
  });

  it('is null for a side with no playable track at all', () => {
    const r = resolveComparisonTracks(comparison(), new Map([['deep-house', file(track('dh1'))]]));
    expect(r.a?.id).toBe('dh1');
    expect(r.b).toBeNull();
  });

  it('puts both providers in the preview key', () => {
    const f = new Map<string, TrackFile>([
      ['deep-house', file(track('dh1', { providers: { deezer_id: 5, itunes_id: 9 } }))],
    ]);
    expect(resolveComparisonTracks(comparison(), f).a?.previewKey).toBe('dz:5|it:9');
  });
});

describe('groupCues', () => {
  it('groups by side and keeps file order', () => {
    const g = groupCues([
      { text: 'a1', side: 'a' },
      { text: 'b1', side: 'b' },
      { text: 'x', side: 'both' },
      { text: 'a2', side: 'a', at: 10 },
    ]);
    expect(g.a.map((c) => c.text)).toEqual(['a1', 'a2']);
    expect(g.b.map((c) => c.text)).toEqual(['b1']);
    expect(g.both.map((c) => c.text)).toEqual(['x']);
  });

  it('returns empty groups for no cues', () => {
    expect(groupCues([])).toEqual({ a: [], b: [], both: [] });
  });
});

describe('cue seeking', () => {
  it('formats loosely, as "from ~m:ss"', () => {
    expect(formatCueTime(10)).toBe('from ~0:10');
    expect(formatCueTime(0)).toBe('from ~0:00');
    expect(formatCueTime(9.6)).toBe('from ~0:10');
    expect(formatCueTime(29.99)).toBe('from ~0:30');
  });

  it('plain cues have no seek target', () => {
    expect(cueSeek({ text: 'x', side: 'a' }, 'b')).toBeNull();
  });

  it('a one-sided cue seeks on its own side, whatever is playing', () => {
    expect(cueSeek({ text: 'x', side: 'a', at: 12 }, 'b')).toEqual({ side: 'a', at: 12 });
    expect(cueSeek({ text: 'x', side: 'b', at: 3 }, 'a')).toEqual({ side: 'b', at: 3 });
  });

  it('a shared cue seeks on the side that is selected', () => {
    expect(cueSeek({ text: 'x', side: 'both', at: 7 }, 'b')).toEqual({ side: 'b', at: 7 });
  });

  it('treats at: 0 as a real time', () => {
    expect(cueSeek({ text: 'x', side: 'a', at: 0 }, 'a')).toEqual({ side: 'a', at: 0 });
  });
});

describe('bodySections', () => {
  const md = `
## How to tell them apart

Listen for **chords**. See [the guide](https://example.com) and \`code\`.

Second paragraph.

## Where they overlap

Both are *related*.

### Not a top level heading

text

## Empty heading

`;

  it('splits on level-2 headings and strips markdown', () => {
    const s = bodySections(md);
    expect(s.map((x) => x.heading)).toEqual([
      'How to tell them apart',
      'Where they overlap',
      'Empty heading',
    ]);
    expect(s[0]?.text).toBe('Listen for chords. See the guide and code. Second paragraph.');
    expect(s[1]?.text).toBe('Both are related. Not a top level heading text');
    expect(s[2]?.text).toBe('');
  });

  it('is empty for no body', () => {
    expect(bodySections('')).toEqual([]);
    expect(bodySections(undefined)).toEqual([]);
  });
});

describe('comparisonFaqPage', () => {
  const sections = bodySections(
    [
      '## How to tell them apart',
      'Chords decide it.',
      '## Where they overlap',
      'Both use a steady kick.',
      '## Quick test',
      'Listen for a chord in the first 10 seconds.',
      '## Something unexpected',
      'Skipped: no natural question.',
      '## Empty one',
    ].join('\n\n'),
  );
  const faq = comparisonFaqPage({
    nameA: 'Deep house',
    nameB: 'Tech house',
    summary: 'The summary answer.',
    sections,
  }) as {
    '@context': string;
    '@type': string;
    mainEntity: {
      '@type': string;
      name: string;
      acceptedAnswer: { '@type': string; text: string };
    }[];
  };

  it('is a schema.org FAQPage of Question / Answer pairs', () => {
    expect(faq['@context']).toBe('https://schema.org');
    expect(faq['@type']).toBe('FAQPage');
    expect(faq.mainEntity.length).toBeGreaterThan(0);
    for (const q of faq.mainEntity) {
      expect(q['@type']).toBe('Question');
      expect(q.name.length).toBeGreaterThan(0);
      expect(q.acceptedAnswer['@type']).toBe('Answer');
      expect(q.acceptedAnswer.text.length).toBeGreaterThan(0);
    }
  });

  it('opens with "How do you tell A from B?" answered by the summary', () => {
    expect(faq.mainEntity[0]).toMatchObject({
      name: 'How do you tell Deep house from Tech house?',
      acceptedAnswer: { text: 'The summary answer.' },
    });
  });

  it('adds one question per body section that reads naturally, skipping the rest', () => {
    expect(faq.mainEntity.map((q) => q.name)).toEqual([
      'How do you tell Deep house from Tech house?',
      'What is the difference between Deep house and Tech house?',
      'Where do Deep house and Tech house overlap?',
      'What is a quick test to tell Deep house from Tech house?',
    ]);
    expect(faq.mainEntity[1]?.acceptedAnswer.text).toBe('Chords decide it.');
  });

  it('works with no body sections', () => {
    const only = comparisonFaqPage({ nameA: 'A', nameB: 'B', summary: 's', sections: [] }) as {
      mainEntity: unknown[];
    };
    expect(only.mainEntity).toHaveLength(1);
  });
});
