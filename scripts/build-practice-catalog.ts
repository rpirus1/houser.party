/**
 * Writes the practice catalogue (W2-07): `public/practice/catalog.json`, the tracks `/practice` may
 * offer, as static JSON like the daily games (D8).
 *
 *   pnpm tsx scripts/build-practice-catalog.ts               # runs as `prebuild`
 *   pnpm tsx scripts/build-practice-catalog.ts --fixtures    # fixture tracks if none are eligible yet
 *   ... [--content content] [--out public/practice]
 *
 * Only **game-eligible** tracks are listed (D17: `status: approved`, a curator label with
 * confidence ≥ 0.8 and no conflicting curator label), so practice never asks about a track the
 * daily game would not. Each entry has the id, the answer subgenre and the provider ids the
 * preview lookup needs; tracks with no provider id are left out, since practice is about listening
 * (fixture tracks, used only with `--fixtures`, have none). Audio is never listed or stored (D12).
 *
 * With fewer than 5 usable tracks it writes nothing and **exits 0 with a warning**, so
 * `pnpm build` never fails while the catalogue is empty. Old output is removed first, so a stale
 * fixture run never ships.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURE_TRACKS } from '../src/core/fixtures/tracks.ts';
import { MIN_ELIGIBLE_TRACKS, eligibleTracks, type GameTrack } from '../src/core/game.ts';
import { SHOW_DRAFTS } from '../src/lib/site-config.ts';
import { loadCatalogue } from './build-daily-games.ts';

export const CATALOG_VERSION = 1;
export const CATALOG_FILE = 'catalog.json';

export interface PracticeBuildOptions {
  readonly contentDir: string;
  readonly outDir: string;
  /** Use fixture tracks when the content has too few usable tracks. */
  readonly fixtures: boolean;
  /** Include `draft` subgenres. Defaults to `SHOW_DRAFTS`. */
  readonly includeDrafts: boolean;
}

export interface CatalogEntry {
  readonly id: string;
  readonly title?: string;
  readonly artist?: string;
  readonly answer: string;
  readonly providers: { readonly deezer_id?: number; readonly itunes_id?: number };
}

export interface PracticeBuildResult {
  readonly written: boolean;
  readonly source: 'content' | 'fixtures' | null;
  readonly tracks: number;
  /** Eligible tracks left out because they have no Deezer or iTunes id. */
  readonly withoutAudio: number;
  readonly file: string | null;
  readonly warnings: readonly string[];
}

/** Catalogue entries for the eligible tracks, sorted by id. */
export function toEntries(
  eligible: readonly { readonly track: GameTrack; readonly answer: string }[],
  options: { readonly requireProvider: boolean },
): { entries: CatalogEntry[]; withoutAudio: number } {
  let withoutAudio = 0;
  const entries: CatalogEntry[] = [];
  for (const { track, answer } of eligible) {
    const deezer = track.providers?.deezer_id;
    const itunes = track.providers?.itunes_id;
    if (options.requireProvider && deezer === undefined && itunes === undefined) {
      withoutAudio++;
      continue;
    }
    entries.push({
      id: track.id,
      ...(track.title !== undefined && { title: track.title }),
      ...(track.artist !== undefined && { artist: track.artist }),
      answer,
      providers: {
        ...(deezer !== undefined && { deezer_id: deezer }),
        ...(itunes !== undefined && { itunes_id: itunes }),
      },
    });
  }
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { entries, withoutAudio };
}

export function buildPracticeCatalog(options: PracticeBuildOptions): PracticeBuildResult {
  const { contentDir, outDir, fixtures, includeDrafts } = options;
  const catalogue = loadCatalogue(contentDir, includeDrafts);
  const warnings = catalogue.problems.map((p) => `skipped ${p}`);
  const file = path.join(outDir, CATALOG_FILE);

  // Remove an earlier output first, so a failed or skipped build never ships a stale one.
  if (existsSync(file)) rmSync(file);

  let source: PracticeBuildResult['source'] = 'content';
  let { entries, withoutAudio } = toEntries(eligibleTracks(catalogue.tracks, catalogue.subgenres), {
    requireProvider: true,
  });

  if (entries.length < MIN_ELIGIBLE_TRACKS) {
    if (!fixtures) {
      warnings.push(
        `${entries.length} usable track(s) in content (need ${MIN_ELIGIBLE_TRACKS}): no practice catalogue written. ` +
          'Approve tracks in content/tracks/*.yaml, or pass --fixtures for local development.',
      );
      return { written: false, source: null, tracks: 0, withoutAudio, file: null, warnings };
    }
    warnings.push(
      `${entries.length} usable track(s) in content: using FIXTURE tracks (--fixtures). Not for deploys.`,
    );
    ({ entries, withoutAudio } = toEntries(eligibleTracks(FIXTURE_TRACKS, catalogue.subgenres), {
      requireProvider: false,
    }));
    source = 'fixtures';
    if (entries.length < MIN_ELIGIBLE_TRACKS) {
      warnings.push('the fixture tracks do not match the published subgenres: nothing written.');
      return { written: false, source: null, tracks: 0, withoutAudio, file: null, warnings };
    }
  }
  if (withoutAudio > 0) {
    warnings.push(`${withoutAudio} eligible track(s) left out: no Deezer or iTunes id.`);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, `${JSON.stringify({ version: CATALOG_VERSION, tracks: entries })}\n`);
  return { written: true, source, tracks: entries.length, withoutAudio, file, warnings };
}

/** Parses CLI flags. Throws on unknown flags or bad values. */
export function parseArgs(argv: readonly string[]): PracticeBuildOptions {
  const opts = {
    contentDir: 'content',
    outDir: path.join('public', 'practice'),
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
    else if (flag === '--content') opts.contentDir = value();
    else if (flag === '--out') opts.outDir = value();
    else throw new Error(`unknown flag "${flag}"`);
  }
  return opts;
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const result = buildPracticeCatalog(parseArgs(process.argv.slice(2)));
  for (const w of result.warnings) console.warn(`build-practice-catalog: warning: ${w}`);
  if (result.written) {
    console.log(
      `build-practice-catalog: wrote ${result.tracks} track(s) to ${result.file} (tracks: ${result.source})`,
    );
  }
}
