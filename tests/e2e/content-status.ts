/**
 * The real status of each content file, so e2e tests check what the build should do with it:
 * drafts are badged and `noindex` (D23); reviewed pages are indexable, in the JSON-LD set and in
 * llms.txt. Parked files (`_` prefix) are ignored, as the loaders do.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
export type Kind = 'subgenres' | 'comparisons';

export function statusOf(kind: Kind, slug: string): 'draft' | 'reviewed' {
  const text = readFileSync(path.join(ROOT, 'content', kind, `${slug}.md`), 'utf8');
  return /^status:\s*reviewed\s*$/m.test(text) ? 'reviewed' : 'draft';
}

export function slugsOf(kind: Kind): string[] {
  return readdirSync(path.join(ROOT, 'content', kind))
    .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
    .map((f) => f.replace(/\.md$/, ''))
    .sort();
}
