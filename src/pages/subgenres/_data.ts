/**
 * Subgenre loading shared by `/subgenres/*` and `/learn`. The leading underscore keeps Astro from
 * routing this file.
 *
 * Only `reviewed` content is public. Drafts are let through (and badged, and `noindex`) while
 * `SHOW_DRAFTS` is true (`src/lib/site-config.ts`, D23); W2-12 turns it off for the custom domain.
 */
import { getCollection } from 'astro:content';
import { publishedOnly, type Subgenre } from '../../core/content-schema';
import { SHOW_DRAFTS } from '../../lib/site-config';

export interface SubgenreEntry {
  /** URL slug (file name). */
  id: string;
  data: Subgenre;
}

/** Entries that get a page: `reviewed` ones, plus drafts while `SHOW_DRAFTS` is on. */
export async function loadSubgenreEntries() {
  return publishedOnly(await getCollection('subgenres'), SHOW_DRAFTS);
}

/** Same, as plain objects: house first then neighbours, each group A–Z. */
export async function loadSubgenres(): Promise<SubgenreEntry[]> {
  return (await loadSubgenreEntries())
    .map((e) => ({ id: e.id, data: e.data }))
    .sort(
      (a, b) =>
        Number(a.data.family === 'neighbour') - Number(b.data.family === 'neighbour') ||
        a.data.name.localeCompare(b.data.name),
    );
}

/** True when any entry is a draft; such pages are `noindex`. */
export const hasDraft = (entries: readonly SubgenreEntry[]): boolean =>
  entries.some((e) => e.data.status === 'draft');
