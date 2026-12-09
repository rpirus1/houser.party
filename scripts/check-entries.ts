/**
 * Fails (exit 1) when an existing track entry changed between two copies of `content/tracks`
 * (P-01d: the find-candidates workflow runs it before committing).
 *
 *   pnpm tsx scripts/check-entries.ts <before-dir> <after-dir>
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { changedEntries } from './lib/entries.ts';

const [beforeDir, afterDir] = process.argv.slice(2);
if (!beforeDir || !afterDir) {
  console.error('usage: check-entries.ts <before-dir> <after-dir>');
  process.exit(2);
}
let failed = false;
for (const f of readdirSync(beforeDir).filter((n) => n.endsWith('.yaml'))) {
  const after = path.join(afterDir, f);
  if (!existsSync(after)) {
    console.error(`${f}: file is gone`);
    failed = true;
    continue;
  }
  const bad = changedEntries(
    readFileSync(path.join(beforeDir, f), 'utf8'),
    readFileSync(after, 'utf8'),
  );
  if (bad.length > 0) {
    console.error(`${f}: changed entries: ${bad.join(', ')}`);
    failed = true;
  }
}
console.log(failed ? 'existing entries CHANGED' : 'existing entries intact');
process.exit(failed ? 1 : 0);
