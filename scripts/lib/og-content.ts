/**
 * Content for the OG cards (W2-08): the same files, `_` parking and draft rule as
 * `build-daily-games` (reviewed only, plus drafts while `SHOW_DRAFTS` is on, D23), but keeping
 * the fields a card shows. A comparison whose subgenre has no page is dropped, exactly as
 * `src/pages/compare/_data.ts` does, so a card exists only for a page that exists.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ZodType } from 'astro/zod';
import {
  comparisonSchema,
  subgenreSchema,
  type Comparison,
  type Subgenre,
} from '../../src/core/content-schema.ts';
import { SHOW_DRAFTS } from '../../src/lib/site-config.ts';
import { parseFrontMatter } from '../validate-content.ts';

export interface CardSubgenre extends Pick<
  Subgenre,
  'name' | 'dna' | 'bpm_min' | 'bpm_max' | 'era' | 'summary'
> {
  slug: string;
}

export interface CardComparison extends Pick<Comparison, 'title' | 'summary'> {
  /** `<a>-vs-<b>`, the page slug. */
  slug: string;
  a: CardSubgenre;
  b: CardSubgenre;
}

function loadDir<T extends { status: string }>(
  dir: string,
  schema: ZodType<T>,
  includeDrafts: boolean,
): [string, T][] {
  if (!existsSync(dir)) return [];
  const out: [string, T][] = [];
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith('.md') || f.startsWith('_')) continue;
    const fm = parseFrontMatter(readFileSync(path.join(dir, f), 'utf8'));
    if ('error' in fm) throw new Error(`${dir}/${f}: ${fm.error}`);
    const parsed = schema.safeParse(fm.data);
    if (!parsed.success) throw new Error(`${dir}/${f}: ${parsed.error.message}`);
    if (parsed.data.status !== 'reviewed' && !includeDrafts) continue;
    out.push([f.slice(0, -'.md'.length), parsed.data]);
  }
  return out;
}

export interface OgContent {
  subgenres: CardSubgenre[];
  comparisons: CardComparison[];
}

/** Throws on an unreadable file: `pnpm validate-content` runs first in `pnpm check`, and a card build must not silently skip a page. */
export function loadOgContent(contentDir: string, includeDrafts = SHOW_DRAFTS): OgContent {
  const subgenres = loadDir(path.join(contentDir, 'subgenres'), subgenreSchema, includeDrafts).map(
    ([slug, s]): CardSubgenre => ({
      slug,
      name: s.name,
      dna: s.dna,
      bpm_min: s.bpm_min,
      bpm_max: s.bpm_max,
      era: s.era,
      summary: s.summary,
    }),
  );
  const bySlug = new Map(subgenres.map((s) => [s.slug, s]));
  const comparisons = loadDir(
    path.join(contentDir, 'comparisons'),
    comparisonSchema,
    includeDrafts,
  ).flatMap(([slug, c]): CardComparison[] => {
    const a = bySlug.get(c.subgenre_a);
    const b = bySlug.get(c.subgenre_b);
    return a && b ? [{ slug, title: c.title, summary: c.summary, a, b }] : [];
  });
  return { subgenres, comparisons };
}
