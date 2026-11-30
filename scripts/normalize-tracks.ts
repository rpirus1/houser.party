/**
 * One-off migration for the W2-16 file layout: in every `content/tracks/<slug>.yaml`, approved
 * tracks first (in their current order, which is the rank), then candidates, then rejected.
 * The curation tool applies the same rule on every write; this makes the first write's diff
 * small by doing the whole reorder once.
 *
 *   pnpm tsx scripts/normalize-tracks.ts            # rewrite content/tracks
 *   pnpm tsx scripts/normalize-tracks.ts --check    # exit 1 if a file is not in layout order
 *   pnpm tsx scripts/normalize-tracks.ts <dir>      # another directory
 *
 * Files whose name starts with `_` (parked subgenres) are skipped, like the curation tool does.
 * Rank must not change: the script refuses to write a file whose approved order or id set would
 * differ afterwards. Idempotent.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { normalizeText, openTrackDoc, readTracks } from '../src/lib/curate/yaml-edit.ts';

export interface NormalizeResult {
  text: string;
  changed: boolean;
}

/** Normalizes one file's text and verifies the rank contract; throws if it would be broken. */
export function normalizeFileText(text: string): NormalizeResult {
  const next = normalizeText(text);
  const before = readTracks(openTrackDoc(text));
  const after = readTracks(openTrackDoc(next));
  const approved = (ts: typeof before) =>
    ts.filter((t) => t.status === 'approved').map((t) => t.id);
  if (JSON.stringify(approved(before)) !== JSON.stringify(approved(after))) {
    throw new Error('approved order changed: refusing to write');
  }
  if (
    [...before.map((t) => t.id)].sort().join('\n') !== [...after.map((t) => t.id)].sort().join('\n')
  ) {
    throw new Error('track set changed: refusing to write');
  }
  return { text: next, changed: next !== text };
}

export function normalizeDir(
  dir: string,
  opts: { write: boolean },
): { file: string; changed: boolean }[] {
  return readdirSync(dir)
    .filter((n) => n.endsWith('.yaml') && !n.startsWith('_'))
    .sort()
    .map((file) => {
      const full = path.join(dir, file);
      const { text, changed } = normalizeFileText(readFileSync(full, 'utf8'));
      if (changed && opts.write) writeFileSync(full, text, 'utf8');
      return { file, changed };
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    options: { check: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = positionals[0] ? path.resolve(positionals[0]) : path.join(root, 'content', 'tracks');
  const results = normalizeDir(dir, { write: !values.check });
  const changed = results.filter((r) => r.changed);
  for (const r of results)
    console.log(`${r.changed ? (values.check ? 'out of order' : 'reordered') : 'ok'}  ${r.file}`);
  console.log(
    `${changed.length} of ${results.length} files ${values.check ? 'need' : 'were'} reordering`,
  );
  if (values.check && changed.length > 0) process.exit(1);
}
