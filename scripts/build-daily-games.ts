/**
 * Writes the daily "Name this subgenre" games (D8) to static JSON:
 * `public/daily/YYYY-MM-DD.json` for each day plus `public/daily/index.json` (the date list).
 *
 *   pnpm tsx scripts/build-daily-games.ts               # runs as `prebuild`
 *   pnpm tsx scripts/build-daily-games.ts --fixtures    # fixture tracks if none are eligible yet
 *   ... [--from YYYY-MM-DD] [--days 60] [--content content] [--out public/daily]
 *
 * Tracks come from `content/tracks/*.yaml` (`status: approved`, then D17 in `src/core/game`), and
 * subgenres from `content/subgenres/*.md` (`reviewed`, plus drafts while `SHOW_DRAFTS` is on, D23).
 * With fewer than 5 eligible tracks it writes nothing and **exits 0 with a warning**, so
 * `pnpm build` and the deploy never fail while the catalogue is empty. Fixture tracks are used
 * only with `--fixtures`. Old outputs are removed first, so a stale fixture run never ships.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { formatZodError, subgenreSchema, trackFileSchema } from '../src/core/content-schema.ts';
import type { LabelSource } from '../src/core/dna.ts';
import { FIXTURE_TRACKS } from '../src/core/fixtures/tracks.ts';
import {
  GAME_VERSION,
  GameInputError,
  MIN_ELIGIBLE_TRACKS,
  addDays,
  eligibleTracks,
  generateRange,
  type GameSubgenre,
  type GameTrack,
  type GameWarningCode,
  type GeneratedDay,
} from '../src/core/game.ts';
import { SHOW_DRAFTS } from '../src/lib/site-config.ts';
import { parseFrontMatter } from './validate-content.ts';

export const DEFAULT_DAYS = 60;

export interface BuildOptions {
  readonly contentDir: string;
  readonly outDir: string;
  /** First day written. Defaults to yesterday (UTC), see {@link defaultFrom}. */
  readonly from: string;
  readonly days: number;
  /** Use fixture tracks when the content has fewer than 5 eligible tracks. */
  readonly fixtures: boolean;
  /** Include `draft` subgenres. Defaults to `SHOW_DRAFTS`. */
  readonly includeDrafts: boolean;
}

export interface BuildResult {
  readonly written: boolean;
  /** Where the tracks came from; `null` when nothing was written. */
  readonly source: 'content' | 'fixtures' | null;
  readonly eligibleInContent: number;
  readonly files: readonly string[];
  /** Human-readable lines for the console. */
  readonly warnings: readonly string[];
}

export interface Catalogue {
  readonly subgenres: GameSubgenre[];
  readonly tracks: GameTrack[];
  /** Files that could not be read or parsed (skipped; `pnpm validate-content` reports them). */
  readonly problems: string[];
}

const LABEL_SOURCES: ReadonlySet<string> = new Set<LabelSource>([
  'discogs',
  'curator',
  'community',
  'model',
]);

const isLabelSource = (s: string): s is LabelSource => LABEL_SOURCES.has(s);

const listFiles = (dir: string, ext: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(ext) && !f.startsWith('_'))
        .sort()
    : [];

/** Published subgenres and approved tracks from a content root. */
export function loadCatalogue(contentDir: string, includeDrafts: boolean): Catalogue {
  const problems: string[] = [];
  const subgenres: GameSubgenre[] = [];
  const subDir = path.join(contentDir, 'subgenres');
  for (const f of listFiles(subDir, '.md')) {
    const fm = parseFrontMatter(readFileSync(path.join(subDir, f), 'utf8'));
    if ('error' in fm) {
      problems.push(`subgenres/${f}: ${fm.error}`);
      continue;
    }
    const parsed = subgenreSchema.safeParse(fm.data);
    if (!parsed.success) {
      problems.push(`subgenres/${f}: ${formatZodError(parsed.error).join('; ')}`);
      continue;
    }
    const s = parsed.data;
    if (s.status !== 'reviewed' && !includeDrafts) continue;
    subgenres.push({
      slug: f.slice(0, -'.md'.length),
      dna: s.dna,
      cues: s.cues.map((c) => c.text),
      related: s.relations.related,
      often_confused: s.relations.often_confused,
    });
  }

  const tracks: GameTrack[] = [];
  const trackDir = path.join(contentDir, 'tracks');
  for (const f of listFiles(trackDir, '.yaml')) {
    let data: unknown;
    try {
      data = parseYaml(readFileSync(path.join(trackDir, f), 'utf8'));
    } catch (e) {
      problems.push(`tracks/${f}: invalid YAML (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    const parsed = trackFileSchema.safeParse(data ?? {});
    if (!parsed.success) {
      problems.push(`tracks/${f}: ${formatZodError(parsed.error).join('; ')}`);
      continue;
    }
    for (const t of parsed.data.tracks) {
      if (t.status !== 'approved') continue;
      tracks.push({
        id: t.id,
        title: t.title,
        artist: t.artist_display,
        providers: t.providers,
        labels: t.labels.map((l) => ({
          subgenre: l.subgenre,
          confidence: l.confidence,
          ...(isLabelSource(l.source) && { source: l.source }),
        })),
      });
    }
  }
  return { subgenres, tracks, problems };
}

/** Yesterday in UTC, so players in every time zone (UTC−12 … UTC+14) find their local day. */
export function defaultFrom(now: Date = new Date()): string {
  return addDays(now.toISOString().slice(0, 10), -1);
}

const OUTPUT_RE = /^(?:\d{4}-\d{2}-\d{2}|index)\.json$/;

/** Removes earlier outputs (only `YYYY-MM-DD.json` and `index.json`) from `outDir`. */
export function clearOutputs(outDir: string): void {
  if (!existsSync(outDir)) return;
  for (const f of readdirSync(outDir)) {
    if (OUTPUT_RE.test(f)) rmSync(path.join(outDir, f));
  }
}

/** One line per warning code: how many days it hit, with the first example. */
export function summariseWarnings(days: readonly GeneratedDay[]): string[] {
  const byCode = new Map<GameWarningCode, { days: Set<string>; first: string }>();
  for (const d of days) {
    for (const w of d.warnings) {
      const entry = byCode.get(w.code) ?? { days: new Set(), first: `${w.date}: ${w.message}` };
      entry.days.add(w.date);
      byCode.set(w.code, entry);
    }
  }
  return [...byCode].map(
    ([code, { days: hit, first }]) =>
      `${code} on ${hit.size} of ${days.length} day(s), e.g. ${first}`,
  );
}

export function buildDailyGames(options: BuildOptions): BuildResult {
  const { contentDir, outDir, from, days, fixtures, includeDrafts } = options;
  const catalogue = loadCatalogue(contentDir, includeDrafts);
  const warnings = catalogue.problems.map((p) => `skipped ${p}`);
  const eligibleInContent = eligibleTracks(catalogue.tracks, catalogue.subgenres).length;

  clearOutputs(outDir);

  let tracks = catalogue.tracks;
  let source: BuildResult['source'] = 'content';
  if (eligibleInContent < MIN_ELIGIBLE_TRACKS) {
    if (!fixtures) {
      warnings.push(
        `${eligibleInContent} eligible track(s) in content (need ${MIN_ELIGIBLE_TRACKS}): no daily games written. ` +
          'Approve tracks in content/tracks/*.yaml, or pass --fixtures for local development.',
      );
      return { written: false, source: null, eligibleInContent, files: [], warnings };
    }
    warnings.push(
      `${eligibleInContent} eligible track(s) in content: using FIXTURE tracks (--fixtures). Not for deploys.`,
    );
    tracks = [...FIXTURE_TRACKS];
    source = 'fixtures';
  }

  let generated: GeneratedDay[];
  try {
    generated = generateRange(from, days, { tracks, subgenres: catalogue.subgenres });
  } catch (e) {
    // Only a catalogue that is not ready (e.g. < 4 published subgenres) lands here.
    if (!(e instanceof GameInputError)) throw e;
    warnings.push(`no daily games written: ${e.message}`);
    return { written: false, source: null, eligibleInContent, files: [], warnings };
  }
  warnings.push(...summariseWarnings(generated));

  mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  for (const { game } of generated) {
    const file = path.join(outDir, `${game.date}.json`);
    writeFileSync(file, `${JSON.stringify(game)}\n`);
    files.push(file);
  }
  const index = path.join(outDir, 'index.json');
  const dates = generated.map((d) => d.game.date);
  writeFileSync(index, `${JSON.stringify({ version: GAME_VERSION, dates })}\n`);
  files.push(index);

  return { written: true, source, eligibleInContent, files, warnings };
}

/** Parses CLI flags. Throws on unknown flags or bad values. */
export function parseArgs(argv: readonly string[], now: Date = new Date()): BuildOptions {
  const opts = {
    contentDir: 'content',
    outDir: path.join('public', 'daily'),
    from: defaultFrom(now),
    days: DEFAULT_DAYS,
    fixtures: false,
    includeDrafts: SHOW_DRAFTS,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === '--fixtures') opts.fixtures = true;
    else if (flag === '--from') opts.from = addDays(value(), 0);
    else if (flag === '--days') {
      const raw = value();
      opts.days = Number(raw);
      if (!Number.isInteger(opts.days) || opts.days < 1) throw new Error(`bad --days "${raw}"`);
    } else if (flag === '--content') opts.contentDir = value();
    else if (flag === '--out') opts.outDir = value();
    else throw new Error(`unknown flag "${flag}"`);
  }
  return opts;
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const options = parseArgs(process.argv.slice(2));
  const result = buildDailyGames(options);
  for (const w of result.warnings) console.warn(`build-daily-games: warning: ${w}`);
  if (result.written) {
    console.log(
      `build-daily-games: wrote ${result.files.length - 1} day(s) from ${options.from} ` +
        `to ${options.outDir} (tracks: ${result.source})`,
    );
  }
}
