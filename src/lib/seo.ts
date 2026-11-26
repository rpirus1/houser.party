/**
 * SEO / GEO helpers for the subgenre pages: titles, descriptions and JSON-LD (BRIEF §12).
 * Pure: no I/O, no framework imports, so it is unit-testable.
 *
 * URLs: pass `site` (Astro.site) to get absolute URLs. Without it (no `site` in astro.config yet)
 * paths stay root-relative, which is still valid JSON-LD but weaker for crawlers.
 */
import type { Subgenre } from '../core/content-schema';

export const SITE_NAME = 'Houser';
/** Google truncates around 155–160 characters. */
export const DESCRIPTION_MAX = 158;

export type JsonLd = Record<string, unknown>;

// ------------------------------------------------------------------ helpers

export function absoluteUrl(path: string, site?: URL | string): string {
  return site ? new URL(path, site).href : path;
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

export function subgenrePageTitle(sg: Pick<Subgenre, 'name' | 'bpm_min' | 'bpm_max'>): string {
  return `${sg.name}: ${bpmLabel(sg)} BPM, sound and how to recognise it | ${SITE_NAME}`;
}

export function subgenreDescription(
  sg: Pick<Subgenre, 'name' | 'summary' | 'bpm_min' | 'bpm_max'>,
): string {
  // Summary opens with the definition (content rule), which already names the BPM.
  return truncate(sg.summary, DESCRIPTION_MAX);
}

export const SUBGENRE_INDEX = {
  path: '/subgenres',
  title: `House music subgenres: sound, BPM and how to tell them apart | ${SITE_NAME}`,
  description:
    'Every house subgenre and its neighbours at a glance: BPM, era, a sound DNA chart and listening cues to tell them apart by ear.',
} as const;

export const LEARN = {
  path: '/learn',
  title: `Learn house music by ear: subgenres, BPM and sound DNA | ${SITE_NAME}`,
  description:
    'A short guide to hearing the difference between house subgenres: what to listen for, what the six sound DNA dimensions mean, and where to start.',
} as const;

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
      item: absoluteUrl(c.path, site),
    })),
  };
}

export const subgenrePath = (slug: string): string => `/subgenres/${slug}`;

/** `DefinedTerm` for one subgenre, a member of the `DefinedTermSet` on the index. */
export function definedTerm(slug: string, sg: Subgenre, site?: URL | string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    '@id': `${absoluteUrl(subgenrePath(slug), site)}#term`,
    name: sg.name,
    description: sg.summary,
    url: absoluteUrl(subgenrePath(slug), site),
    // Drafts are not in the set (see `definedTermSet`).
    ...(sg.status === 'reviewed'
      ? { inDefinedTermSet: absoluteUrl(`${SUBGENRE_INDEX.path}#set`, site) }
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
    '@id': `${absoluteUrl(SUBGENRE_INDEX.path, site)}#set`,
    name: 'House music subgenres',
    url: absoluteUrl(SUBGENRE_INDEX.path, site),
    hasDefinedTerm: published.map((e) => ({
      '@type': 'DefinedTerm',
      name: e.data.name,
      description: e.data.summary,
      url: absoluteUrl(subgenrePath(e.id), site),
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
