import { describe, expect, it } from 'vitest';
import type { Subgenre } from '../core/content-schema';
import {
  DESCRIPTION_MAX,
  absoluteUrl,
  breadcrumbList,
  definedTerm,
  definedTermSet,
  faqPage,
  firstSentence,
  serializeJsonLd,
  subgenreDescription,
  subgenrePageTitle,
  truncate,
} from './seo';

const dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };
const sg: Subgenre = {
  name: 'Deep House',
  family: 'house',
  dna,
  bpm_min: 118,
  bpm_max: 124,
  era: '1980s onward',
  summary: 'Deep house is warm and mellow, usually 118-124 BPM. Think Larry Heard.',
  cues: [{ text: 'Soft chords.' }, { text: 'Round bass.' }, { text: 'Quiet drums.' }],
  relations: { related: [], often_confused: [], evolved_from: [] },
  anchors: { artists: [], labels: [] },
  discogs_styles: [],
  sources: [
    { title: 'a', url: 'https://example.com/a' },
    { title: 'b', url: 'https://example.com/b' },
  ],
  status: 'draft',
};

describe('truncate', () => {
  it('keeps short text', () => expect(truncate('hello  world', 50)).toBe('hello world'));
  it('cuts at a word and adds an ellipsis', () => {
    const out = truncate('one two three four five six seven eight', 20);
    expect(out.length).toBeLessThanOrEqual(20);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });
});

describe('firstSentence', () => {
  it('returns the first sentence', () => expect(firstSentence('A is B. C is D.')).toBe('A is B.'));
  it('returns the whole text without a full stop', () =>
    expect(firstSentence('A is B')).toBe('A is B'));
});

describe('titles and descriptions', () => {
  it('builds a unique title with BPM', () => {
    expect(subgenrePageTitle(sg)).toContain('Deep House');
    expect(subgenrePageTitle(sg)).toContain('118-124 BPM');
    expect(subgenrePageTitle({ ...sg, name: 'Tech House' })).not.toBe(subgenrePageTitle(sg));
  });
  it('keeps the description within the limit', () => {
    const long = { ...sg, summary: 'word '.repeat(80) };
    expect(subgenreDescription(long).length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(subgenreDescription(sg)).toBe(sg.summary);
  });
});

describe('json-ld', () => {
  it('absoluteUrl uses the site when given, else keeps the path', () => {
    expect(absoluteUrl('/learn', 'https://houser.example')).toBe('https://houser.example/learn');
    expect(absoluteUrl('/learn')).toBe('/learn');
  });
  it('builds a BreadcrumbList with 1-based positions', () => {
    const b = breadcrumbList(
      [
        { name: 'Home', path: '/' },
        { name: 'Subgenres', path: '/subgenres' },
      ],
      'https://h.example',
    ) as { itemListElement: { position: number; item: string }[] };
    expect(b.itemListElement.map((i) => i.position)).toEqual([1, 2]);
    expect(b.itemListElement[1]?.item).toBe('https://h.example/subgenres');
  });
  it('links a reviewed DefinedTerm to the DefinedTermSet on the index', () => {
    const reviewed: Subgenre = { ...sg, status: 'reviewed' };
    const t = definedTerm('deep-house', reviewed, 'https://h.example') as Record<string, string>;
    const set = definedTermSet(
      [{ id: 'deep-house', data: reviewed }],
      'https://h.example',
    ) as Record<string, string>;
    expect(t['inDefinedTermSet']).toBe(set['@id']);
    expect(t['@type']).toBe('DefinedTerm');
  });
  it('keeps drafts out of the DefinedTermSet and does not link them to it', () => {
    expect(definedTermSet([{ id: 'deep-house', data: sg }])).toBeNull();
    const mixed = definedTermSet([
      { id: 'deep-house', data: sg },
      { id: 'tech-house', data: { ...sg, name: 'Tech House', status: 'reviewed' } },
    ]) as { hasDefinedTerm: { name: string }[] };
    expect(mixed.hasDefinedTerm.map((t) => t.name)).toEqual(['Tech House']);
    expect(definedTerm('deep-house', sg)).not.toHaveProperty('inDefinedTermSet');
  });
  it('builds FAQPage questions whose cue answer joins every cue', () => {
    const f = faqPage(sg) as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(f.mainEntity).toHaveLength(3);
    expect(f.mainEntity[2]?.acceptedAnswer.text).toBe('Soft chords. Round bass. Quiet drums.');
  });
  it('escapes < so content cannot close the script tag', () => {
    expect(serializeJsonLd({ a: '</script>' })).not.toContain('</script>');
  });
});
