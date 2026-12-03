import { describe, expect, it } from 'vitest';
import type { Subgenre } from '../core/content-schema';
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  TITLE_MAX,
  absoluteUrl,
  breadcrumbList,
  canonicalPath,
  canonicalUrl,
  comparisonPageTitle,
  describe as buildDescription,
  isDraftContentPath,
  isNoindexHtml,
  llmsTxt,
  pageTitle,
  robotsTxt,
  definedTerm,
  definedTermSet,
  faqPage,
  firstSentence,
  serializeJsonLd,
  siteJsonLd,
  subgenreDescription,
  subgenrePageTitle,
  truncate,
} from './seo';

describe('siteJsonLd (D58)', () => {
  const [site, org] = siteJsonLd('https://houser.party', {
    description: 'Learn house subgenres by ear.',
    owner: 'Ruslan Pirus',
    email: 'feedback@houser.party',
    sameAs: ['https://www.instagram.com/houser.party/'],
  }) as [Record<string, unknown>, Record<string, unknown>];

  it('describes the website, published by the organization', () => {
    expect(site).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': 'https://houser.party/#website',
      name: 'Houser',
      url: 'https://houser.party/',
      description: 'Learn house subgenres by ear.',
      inLanguage: 'en',
      publisher: { '@id': 'https://houser.party/#organization' },
    });
  });

  it('describes Houser with its logo, contact, founder and social profiles', () => {
    expect(org).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': 'https://houser.party/#organization',
      name: 'Houser',
      url: 'https://houser.party/',
      logo: 'https://houser.party/icons/icon-512.png',
      email: 'feedback@houser.party',
      founder: { '@type': 'Person', name: 'Ruslan Pirus' },
      sameAs: ['https://www.instagram.com/houser.party/'],
    });
  });
});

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
    expect(subgenreDescription(sg).startsWith(sg.summary)).toBe(true);
  });
  it('pads a short summary up to the minimum length with the listening cues', () => {
    const cues = [
      { text: 'Soft, jazzy chords drift over a round, rolling bass line.' },
      { text: 'Drums stay quiet and swing gently behind the keys.' },
    ];
    const d = subgenreDescription({ ...sg, cues });
    expect(d.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
    expect(d.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });
  it('titles fit 60 characters even for a long name', () => {
    const t = subgenrePageTitle({ ...sg, name: 'Progressive House (Classic Era Edition)' });
    expect(t.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(t.endsWith(' · Houser')).toBe(true);
    expect(
      comparisonPageTitle('Minimal / Deep Tech', 'Progressive House').length,
    ).toBeLessThanOrEqual(TITLE_MAX);
  });
});

describe('pageTitle', () => {
  it('adds the suffix once', () => {
    expect(pageTitle('Learn')).toBe('Learn · Houser');
    expect(pageTitle('Learn · Houser')).toBe('Learn · Houser');
  });
  it('replaces an older separator', () => {
    expect(pageTitle('Learn | Houser')).toBe('Learn · Houser');
  });
  it('leaves a title that already names Houser alone', () => {
    expect(pageTitle('I scored 3/5 on Houser Daily')).toBe('I scored 3/5 on Houser Daily');
  });
  it('cuts a long head, never the suffix', () => {
    const t = pageTitle('word '.repeat(30));
    expect(t.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(t.endsWith('… · Houser')).toBe(true);
  });
});

describe('describe', () => {
  it('returns the first part when it already fits', () => {
    const a = 'a'.repeat(130);
    expect(buildDescription([a, 'extra'])).toBe(a);
  });
  it('appends parts until the minimum, then trims to the maximum', () => {
    const out = buildDescription(['Short start.', 'word '.repeat(60)]);
    expect(out.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
    expect(out.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(out.startsWith('Short start. word')).toBe(true);
  });
  it('ignores empty parts', () => {
    expect(buildDescription(['', '  ', 'Hello.'])).toBe('Hello.');
  });
});

describe('canonical URLs', () => {
  it('uses the slash form, without query or hash', () => {
    expect(canonicalPath('/learn')).toBe('/learn/');
    expect(canonicalPath('/learn/')).toBe('/learn/');
    expect(canonicalPath('learn?x=1#top')).toBe('/learn/');
    expect(canonicalPath('/')).toBe('/');
    expect(canonicalPath('')).toBe('/');
    expect(canonicalPath('/subgenres//deep-house')).toBe('/subgenres/deep-house/');
  });
  it('leaves file-like paths alone', () => {
    expect(canonicalPath('/robots.txt')).toBe('/robots.txt');
    expect(canonicalPath('/og/daily-score-4.png')).toBe('/og/daily-score-4.png');
  });
  it('is absolute when a site is given', () => {
    expect(canonicalUrl('/learn', 'https://houser.party')).toBe('https://houser.party/learn/');
    expect(canonicalUrl('/learn', new URL('https://houser.party/'))).toBe(
      'https://houser.party/learn/',
    );
    expect(canonicalUrl('/')).toBe('/');
  });
});

describe('robotsTxt', () => {
  it('disallows everything and lists no sitemap when indexing is off', () => {
    const t = robotsTxt({ allowIndexing: false, siteUrl: 'https://x.workers.dev' });
    expect(t).toContain('User-agent: *\nDisallow: /\n');
    expect(t).not.toContain('Sitemap');
    expect(t).not.toContain('Allow:');
  });
  it('allows the site, blocks /dev/, /admin/ and /api/ and links the sitemap when indexing is on', () => {
    const t = robotsTxt({ allowIndexing: true, siteUrl: 'https://houser.party' });
    expect(t).toContain('Allow: /\n');
    expect(t).toContain('Disallow: /dev/\n');
    expect(t).toContain('Disallow: /admin/\n');
    expect(t).toContain('Disallow: /api/\n');
    expect(t).not.toMatch(/^Disallow: \/$/m);
    expect(t).toContain('Sitemap: https://houser.party/sitemap-index.xml\n');
  });
  it('welcomes search, AI answers and AI training explicitly (D58)', () => {
    const t = robotsTxt({ allowIndexing: true, siteUrl: 'https://houser.party' });
    expect(t).toContain(
      'User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n',
    );
    expect(robotsTxt({ allowIndexing: false, siteUrl: 'https://x' })).not.toContain('Content');
  });
});

describe('isNoindexHtml', () => {
  it('finds the robots meta tag', () => {
    expect(isNoindexHtml('<head><meta name="robots" content="noindex"></head>')).toBe(true);
    expect(isNoindexHtml('<meta content="noindex, nofollow" name="robots">')).toBe(true);
  });
  it('ignores pages without it', () => {
    expect(isNoindexHtml('<head><meta name="description" content="noindex"></head>')).toBe(false);
    expect(isNoindexHtml('<head><title>x</title></head>')).toBe(false);
  });
});

describe('llmsTxt', () => {
  const input = {
    siteUrl: 'https://houser.party',
    subgenres: [
      { id: 'deep-house', name: 'Deep House', summary: 'Deep house is warm. It is slow.' },
    ],
    comparisons: [
      {
        id: 'deep-house-vs-tech-house',
        title: 'Deep house vs tech house',
        summary: 'Two kinds of groove.',
      },
    ],
  };
  it('lists published pages with absolute slash URLs and one-line summaries', () => {
    const t = llmsTxt(input);
    expect(t.startsWith('# Houser\n')).toBe(true);
    expect(t).toContain(
      '- [Deep House](https://houser.party/subgenres/deep-house/): Deep house is warm.',
    );
    expect(t).toContain(
      '- [Deep house vs tech house](https://houser.party/compare/deep-house-vs-tech-house/): Two kinds of groove.',
    );
  });
  it('omits a section with nothing in it', () => {
    const t = llmsTxt({ ...input, comparisons: [] });
    expect(t).not.toContain('## Comparisons');
    expect(t).toContain('## Subgenres');
    expect(llmsTxt({ ...input, subgenres: [], comparisons: [] })).not.toContain('## Subgenres');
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
    expect(b.itemListElement[1]?.item).toBe('https://h.example/subgenres/');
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

describe('isDraftContentPath', () => {
  it('matches content pages only', () => {
    for (const p of ['/learn/', '/subgenres/', '/subgenres/deep-house/', '/compare/a-vs-b/']) {
      expect(isDraftContentPath(p), p).toBe(true);
    }
    for (const p of ['/', '/daily/share/3/', '/offline/', '/404.html', '/about/']) {
      expect(isDraftContentPath(p), p).toBe(false);
    }
  });
});
