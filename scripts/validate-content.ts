/**
 * Validates everything under `content/`: zod schemas, then graph checks across files.
 *
 *   pnpm validate-content            # validates ./content
 *   pnpm validate-content <dir>      # validates another content root (used by tests)
 *
 * Exits 1 if anything is invalid. Draft files are listed but are not an error.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { ZodType } from 'astro/zod';
import {
  checkContentGraph,
  comparisonSchema,
  formatZodError,
  listDrafts,
  subgenreSchema,
  trackFileSchema,
  type Comparison,
  type ContentSet,
  type Issue,
  type Subgenre,
  type TrackFile,
} from '../src/core/content-schema.ts';

export interface ValidationResult {
  issues: Issue[];
  drafts: string[];
  counts: { subgenres: number; comparisons: number; tracks: number };
}

/** Files and folders starting with `_` are ignored (same rule as the Astro glob loader). */
function listFiles(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(ext) && !f.startsWith('_'))
    .sort();
}

const LF = String.fromCharCode(10);
const CRLF = String.fromCharCode(13, 10);

/** Splits `---\nyaml\n---\nbody` into parsed front-matter. Returns an error string on failure. */
export function parseFrontMatter(raw: string): { data: unknown } | { error: string } {
  const bom = String.fromCharCode(0xfeff);
  const text = (raw.startsWith(bom) ? raw.slice(1) : raw).split(CRLF).join(LF);
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!m) return { error: 'missing YAML front-matter (file must start with a "---" block)' };
  try {
    return { data: parseYaml(m[1] ?? '') };
  } catch (e) {
    return { error: `invalid YAML: ${e instanceof Error ? e.message : String(e)}` };
  }
}

function parseWith<T>(
  schema: ZodType<T>,
  data: unknown,
  file: string,
  issues: Issue[],
): T | undefined {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  for (const message of formatZodError(r.error)) issues.push({ file, message });
  return undefined;
}

export function validateContentDir(root: string): ValidationResult {
  const issues: Issue[] = [];

  const loadMarkdown = <T>(folder: string, schema: ZodType<T>): Map<string, T> => {
    const out = new Map<string, T>();
    for (const f of listFiles(path.join(root, folder), '.md')) {
      const rel = `${folder}/${f}`;
      const fm = parseFrontMatter(readFileSync(path.join(root, rel), 'utf8'));
      if ('error' in fm) {
        issues.push({ file: rel, message: fm.error });
        continue;
      }
      const parsed = parseWith(schema, fm.data, rel, issues);
      if (parsed) out.set(f.slice(0, -'.md'.length), parsed);
    }
    return out;
  };

  const subgenres = loadMarkdown<Subgenre>('subgenres', subgenreSchema);
  const comparisons = loadMarkdown<Comparison>('comparisons', comparisonSchema);

  const tracks = new Map<string, TrackFile>();
  for (const f of listFiles(path.join(root, 'tracks'), '.yaml')) {
    const rel = `tracks/${f}`;
    let data: unknown;
    try {
      data = parseYaml(readFileSync(path.join(root, rel), 'utf8'));
    } catch (e) {
      issues.push({
        file: rel,
        message: `invalid YAML: ${e instanceof Error ? e.message : String(e)}`,
      });
      continue;
    }
    const parsed = parseWith(trackFileSchema, data ?? {}, rel, issues);
    if (parsed) tracks.set(f.slice(0, -'.yaml'.length), parsed);
  }

  const set: ContentSet = { subgenres, comparisons, tracks };
  issues.push(...checkContentGraph(set));

  return {
    issues,
    drafts: listDrafts(set),
    counts: { subgenres: subgenres.size, comparisons: comparisons.size, tracks: tracks.size },
  };
}

export function formatReport(result: ValidationResult): string {
  const lines: string[] = [];
  const byFile = new Map<string, string[]>();
  for (const i of result.issues) byFile.set(i.file, [...(byFile.get(i.file) ?? []), i.message]);
  for (const [file, messages] of [...byFile].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(file);
    for (const m of messages) lines.push(`  - ${m}`);
  }
  const { subgenres, comparisons, tracks } = result.counts;
  lines.push(
    result.issues.length === 0
      ? `content OK: ${subgenres} subgenres, ${comparisons} comparisons, ${tracks} track files`
      : `content INVALID: ${result.issues.length} problem(s)`,
  );
  if (result.drafts.length > 0) {
    lines.push(
      `${result.drafts.length} file(s) still draft (not published): ${result.drafts.join(', ')}`,
    );
  }
  return lines.join('\n');
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const root = path.resolve(process.argv[2] ?? 'content');
  const result = validateContentDir(root);
  const report = formatReport(result);
  if (result.issues.length > 0) {
    console.error(report);
    process.exit(1);
  }
  console.log(report);
}
