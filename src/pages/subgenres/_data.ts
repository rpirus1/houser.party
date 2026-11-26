/**
 * Subgenre loading shared by `/subgenres/*` and `/learn`. The leading underscore keeps Astro from
 * routing this file.
 *
 * Only `reviewed` content is published. Drafts are let through (and badged) only when:
 *   - `astro dev` runs (so Ruslan can review the content through these pages), or
 *   - a build sets HOUSER_INCLUDE_DRAFTS=1 or HOUSER_DEV_PAGES=1 (the Playwright webServer does,
 *     because every file is still a draft). A deploy build sets neither, so drafts never ship.
 */
import { getCollection } from 'astro:content';
import { publishedOnly, type Subgenre } from '../../core/content-schema';

export const includeDrafts: boolean =
  import.meta.env.DEV ||
  process.env.HOUSER_INCLUDE_DRAFTS === '1' ||
  process.env.HOUSER_DEV_PAGES === '1';

export interface SubgenreEntry {
  /** URL slug (file name). */
  id: string;
  data: Subgenre;
}

/** Publishable subgenres, house first then neighbours, each group A–Z. */
export async function loadSubgenres(): Promise<SubgenreEntry[]> {
  const all = await getCollection('subgenres');
  return publishedOnly(all, includeDrafts)
    .map((e) => ({ id: e.id, data: e.data }))
    .sort(
      (a, b) =>
        Number(a.data.family === 'neighbour') - Number(b.data.family === 'neighbour') ||
        a.data.name.localeCompare(b.data.name),
    );
}
