/**
 * SEO / GEO helpers: titles, descriptions, canonical URLs, robots.txt, llms.txt and JSON-LD
 * (BRIEF §12). Pure: no I/O, no framework imports, so it is unit-testable.
 *
 * URLs: the canonical form has a trailing slash, which is what Cloudflare serves (D40). Pass
 * `site` (`Astro.site`) to get absolute URLs; without it paths stay root-relative.
 */
import type { Subgenre } from '../core/content-schema';

export const SITE_NAME = 'Houser';
/** Google truncates around 155–160 characters. */
export const DESCRIPTION_MAX = 158;
/** Shorter descriptions are padded from the page content (see `describe`). */
export const DESCRIPTION_MIN = 120;
/** Google shows about 60 characters of a title. */
export const TITLE_MAX = 60;
/** Every title ends with this, unless it already says "Houser". */
export const TITLE_SUFFIX = ` · ${SITE_NAME}`;

export type JsonLd = Record<string, unknown>;

// ------------------------------------------------------------------ helpers

export function absoluteUrl(path: string, site?: URL | string): string {
  return site ? new URL(path, site).href : path;
}

/**
 * The one URL form of a page: leading and trailing slash, no query, no hash. File-like paths
 * (`/robots.txt`, `/og/x.png`) get no slash. Cloudflare serves `/learn/` and 307-redirects
 * `/learn` to it, so the slash form is what canonicals, the sitemap and JSON-LD use (D40).
 */
export function canonicalPath(path: string): string {
  const segments = (path.split(/[?#]/)[0] ?? '').split('/').filter(Boolean);
  const last = segments[segments.length - 1];
  if (last === undefined) return '/';
  return `/${segments.join('/')}${/\.[a-z0-9]+$/i.test(last) ? '' : '/'}`;
}

/** `canonicalPath`, made absolute against `site` when given. */
export function canonicalUrl(path: string, site?: URL | string): string {
  return absoluteUrl(canonicalPath(path), site);
}

/** Cuts at a word boundary and adds an ellipsis only when something was removed. */
export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

/** First sentence of a summary (ends at ". " / "! " / "? " or the end of the text). */
export function firstSentence(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const m = /^.*?[.!?](?=\s|$)/.exec(clean);
  return m ? m[0] : clean;
}

export function bpmLabel(sg: Pick<Subgenre, 'bpm_min' | 'bpm_max'>): string {
  return sg.bpm_min === sg.bpm_max ? `${sg.bpm_min}` : `${sg.bpm_min}-${sg.bpm_max}`;
}

/** Serialises JSON-LD for an inline `<script>`; `<` is escaped so content cannot close the tag. */
export function serializeJsonLd(data: JsonLd | readonly JsonLd[]): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

// ------------------------------------------------------------ titles & meta

/**
 * The final `<title>`: the head, then " · Houser", at most 60 characters. Idempotent, and it
 * replaces an older " | Houser" / " — Houser" tail. A title that already says "Houser" (a share
 * page, the offline page) is kept as it is. A head too long for the limit is cut at a word.
 */
export function pageTitle(title: string): string {
  const flat = title.replace(/\s+/g, ' ').trim();
  const head = flat.replace(/\s*[|·—–-]\s*Houser$/i, '').trim();
  if (/houser/i.test(head)) return truncate(flat, TITLE_MAX);
  const full = `${head}${TITLE_SUFFIX}`;
  return full.length <= TITLE_MAX
    ? full
    : `${truncate(head, TITLE_MAX - TITLE_SUFFIX.length)}${TITLE_SUFFIX}`;
}

/** The richest candidate whose full title fits untruncated; else the last one, cut. */
function fitTitle(candidates: readonly string[]): string {
  const titles = candidates.map(pageTitle);
  return titles.find((t) => !t.includes('…')) ?? titles[titles.length - 1] ?? SITE_NAME;
}

/**
 * Description of 120–158 characters: the parts are joined, in order, until the minimum is
 * reached, then cut at a word. Parts are answer-first content (a summary, then cues).
 */
export function describe(parts: readonly string[]): string {
  let out = '';
  for (const part of parts) {
    const clean = part.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    out = out ? `${out} ${clean}` : clean;
    if (out.length >= DESCRIPTION_MIN) break;
  }
  return truncate(out, DESCRIPTION_MAX);
}

export function subgenrePageTitle(sg: Pick<Subgenre, 'name' | 'bpm_min' | 'bpm_max'>): string {
  const lead = `${sg.name}: ${bpmLabel(sg)} BPM`;
  return fitTitle([
    `${lead}, sound and how to recognise it`,
    `${lead} and how to recognise it`,
    `${lead}, how to recognise it`,
    lead,
  ]);
}

export function comparisonPageTitle(nameA: string, nameB: string): string {
  const lead = `${nameA} vs ${nameB}`;
  return fitTitle([
    `${lead}: how to tell them apart by ear`,
    `${lead}: how to tell them apart`,
    lead,
  ]);
}

export function subgenreDescription(
  sg: Pick<Subgenre, 'name' | 'summary' | 'cues' | 'bpm_min' | 'bpm_max'>,
): string {
  // The summary opens with the definition (content rule), which already names the BPM. It is
  // longer than the minimum in practice; the cues pad a short one.
  return describe([sg.summary, ...sg.cues.map((c) => c.text)]);
}

export const SUBGENRE_INDEX = {
  path: '/subgenres/',
  title: pageTitle('House subgenres: BPM and how to tell them apart'),
  description:
    'Every house subgenre and its neighbours at a glance: BPM, era, a sound DNA chart and listening cues to tell them apart by ear.',
} as const;

export const LEARN = {
  path: '/learn/',
  title: pageTitle('Learn house music by ear: subgenres and sound DNA'),
  description:
    'A short guide to hearing the difference between house subgenres: what to listen for, what the six sound DNA dimensions mean, and where to start.',
} as const;

// ---------------------------------------------------- crawlers: robots, llms, noindex

/**
 * `/robots.txt`. With indexing off (any origin but the custom domain, see `indexingAllowed`)
 * everything is disallowed and no sitemap is listed. With it on: allow the site, keep `/dev/`,
 * `/admin/` and `/api/` out, and link the sitemap.
 *
 * Every crawler is welcome, AI ones included (D58: Ruslan wants Houser found and quoted). The
 * `Content-Signal` line says so explicitly for search, AI answers and AI training (Cloudflare's
 * Content Signals format; crawlers that do not know it ignore the line).
 */
export function robotsTxt(opts: { allowIndexing: boolean; siteUrl: string }): string {
  if (!opts.allowIndexing) return 'User-agent: *\nDisallow: /\n';
  const site = opts.siteUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Content-Signal: search=yes, ai-input=yes, ai-train=yes',
    'Allow: /',
    'Disallow: /dev/',
    'Disallow: /admin/',
    'Disallow: /api/',
    '',
    `Sitemap: ${site}/sitemap-index.xml`,
    '',
  ].join('\n');
}

/** True when built HTML carries `<meta name="robots" content="…noindex…">`. */
export function isNoindexHtml(html: string): boolean {
  return (html.match(/<meta\b[^>]*>/gi) ?? []).some(
    (tag) => /\bname=["']?robots\b/i.test(tag) && /\bcontent=["'][^"']*noindex/i.test(tag),
  );
}

export interface LlmsInput {
  siteUrl: string;
  /** Published subgenres only. */
  subgenres: readonly { id: string; name: string; summary: string }[];
  /** Published comparisons only. */
  comparisons: readonly { id: string; title: string; summary: string }[];
}

const LLMS_INTRO =
  'Houser teaches house-music subgenres by ear. Each subgenre has an answer-first summary, a six-dimension "sound DNA" chart, listening cues and reference tracks; A/B comparisons cover subgenres that are easy to mix up, and a daily game trains the ear. 30-second previews come from Deezer and Apple\'s iTunes Search API; no audio is hosted here.';

/**
 * `/llms.txt`: a short markdown index for language models (BRIEF §12). Published content only; a
 * section with nothing in it is left out.
 */
export function llmsTxt(input: LlmsInput): string {
  const url = (path: string) => canonicalUrl(path, input.siteUrl);
  const link = (name: string, path: string, text: string) => `- [${name}](${url(path)}): ${text}`;
  const sections = [
    '# Houser',
    `> ${LLMS_INTRO}`,
    ...(input.subgenres.length > 0
      ? [
          [
            '## Subgenres',
            ...input.subgenres.map((s) =>
              link(s.name, subgenrePath(s.id), firstSentence(s.summary)),
            ),
          ].join('\n'),
        ]
      : []),
    ...(input.comparisons.length > 0
      ? [
          [
            '## Comparisons',
            ...input.comparisons.map((c) =>
              link(c.title, `/compare/${c.id}`, firstSentence(c.summary)),
            ),
          ].join('\n'),
        ]
      : []),
    [
      '## About',
      link('Daily game', '/daily', 'five 30-second previews a day; name the subgenre by ear.'),
      link(
        'About',
        '/about',
        'what Houser is, how sound DNA works, data sources and how content is reviewed.',
      ),
      link(
        'Privacy',
        '/privacy',
        'what the site handles: no accounts, no cookies, no tracking pixels.',
      ),
    ].join('\n'),
  ];
  return `${sections.join('\n\n')}\n`;
}

// ------------------------------------------------------------------- JSON-LD

export interface Crumb {
  name: string;
  path: string;
}

export function breadcrumbList(crumbs: readonly Crumb[], site?: URL | string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: canonicalUrl(c.path, site),
    })),
  };
}

/**
 * The home page's `WebSite` and `Organization` (D58): who publishes Houser, its logo, contact and
 * social profiles (`sameAs`), so search engines and AI answers can tie the site to its accounts.
 */
export function siteJsonLd(
  site: URL | string | undefined,
  info: { description: string; owner: string; email: string; sameAs: readonly string[] },
): JsonLd[] {
  const home = canonicalUrl('/', site);
  const orgId = `${home}#organization`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${home}#website`,
      name: SITE_NAME,
      url: home,
      description: info.description,
      inLanguage: 'en',
      publisher: { '@id': orgId },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': orgId,
      name: SITE_NAME,
      url: home,
      logo: absoluteUrl('/icons/icon-512.png', site),
      email: info.email,
      founder: { '@type': 'Person', name: info.owner },
      sameAs: [...info.sameAs],
    },
  ];
}

export const subgenrePath = (slug: string): string => `/subgenres/${slug}/`;

/** `DefinedTerm` for one subgenre, a member of the `DefinedTermSet` on the index. */
export function definedTerm(slug: string, sg: Subgenre, site?: URL | string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    '@id': `${canonicalUrl(subgenrePath(slug), site)}#term`,
    name: sg.name,
    description: sg.summary,
    url: canonicalUrl(subgenrePath(slug), site),
    // Drafts are not in the set (see `definedTermSet`).
    ...(sg.status === 'reviewed'
      ? { inDefinedTermSet: `${canonicalUrl(SUBGENRE_INDEX.path, site)}#set` }
      : {}),
  };
}

/**
 * The set lists `reviewed` entries only; drafts are never part of it. Returns null when there is
 * nothing to list, so no empty set is emitted.
 */
export function definedTermSet(
  entries: readonly { id: string; data: Subgenre }[],
  site?: URL | string,
): JsonLd | null {
  const published = entries.filter((e) => e.data.status === 'reviewed');
  if (published.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    '@id': `${canonicalUrl(SUBGENRE_INDEX.path, site)}#set`,
    name: 'House music subgenres',
    url: canonicalUrl(SUBGENRE_INDEX.path, site),
    hasDefinedTerm: published.map((e) => ({
      '@type': 'DefinedTerm',
      name: e.data.name,
      description: e.data.summary,
      url: canonicalUrl(subgenrePath(e.id), site),
    })),
  };
}

/**
 * FAQPage built from the visible page text: the definition, the BPM/era line and the listening
 * cues (Google requires the answers to be visible on the page).
 */
export function faqPage(sg: Subgenre): JsonLd {
  const q = (name: string, text: string) => ({
    '@type': 'Question',
    name,
    acceptedAnswer: { '@type': 'Answer', text },
  });
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      q(`What is ${sg.name}?`, sg.summary),
      q(
        `What BPM is ${sg.name}?`,
        `${sg.name} usually runs at ${bpmLabel(sg)} BPM. Era: ${sg.era}.`,
      ),
      q(`How do you recognise ${sg.name} by ear?`, sg.cues.map((c) => c.text).join(' ')),
    ],
  };
}

/**
 * Pages whose `noindex` comes from draft content (subgenre, compare and learn pages). The
 * Lighthouse build (`HOUSER_SEO_AUDIT=1`) audits them as if published; share, offline and 404
 * pages keep their `noindex` because that is deliberate, not a draft.
 */
export const isDraftContentPath = (path: string): boolean =>
  /^\/(subgenres|compare|learn)(\/|$)/.test(path);
