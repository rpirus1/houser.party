import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { eligibleTracks, type DailyGame } from '../src/core/game';
import { PUBLISHED_REFERENCE_TRACKS, topReferenceTracks } from '../src/core/reference-tracks';
import { trackFileSchema } from '../src/core/content-schema';
import { buildDailyGames, loadCatalogue } from './build-daily-games';

/**
 * W2-15: subgenre pages publish only the top 10 reference tracks, but the daily game must keep
 * drawing from every eligible approved track (D17). Run against the real `content/`.
 */

const CONTENT = path.resolve(import.meta.dirname, '../content');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const trackFiles = readdirSync(path.join(CONTENT, 'tracks'))
  .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
  .map((f) => ({
    slug: f.slice(0, -'.yaml'.length),
    file: trackFileSchema.parse(parse(readFileSync(path.join(CONTENT, 'tracks', f), 'utf8')) ?? {}),
  }));

/** Track ids a subgenre page shows, across every file. */
const published = new Set(
  trackFiles.flatMap(({ file }) =>
    topReferenceTracks(file, PUBLISHED_REFERENCE_TRACKS).map((t) => t.id),
  ),
);

describe('the daily game is not limited to the published top 10', () => {
  const catalogue = loadCatalogue(CONTENT, true);
  const eligible = eligibleTracks(catalogue.tracks, catalogue.subgenres);
  const approvedTotal = trackFiles.reduce(
    (n, { file }) => n + file.tracks.filter((t) => t.status === 'approved').length,
    0,
  );

  it('loads every approved track, not a per-subgenre top 10', () => {
    expect(catalogue.problems).toEqual([]);
    expect(catalogue.tracks).toHaveLength(approvedTotal);
    // Precondition: the content really has more than a page's worth for some subgenre.
    expect(
      trackFiles.some(
        ({ file }) =>
          file.tracks.filter((t) => t.status === 'approved').length > PUBLISHED_REFERENCE_TRACKS,
      ),
    ).toBe(true);
    expect(catalogue.tracks.length).toBeGreaterThan(published.size);
  });

  it('keeps tracks below rank 10 eligible for the game', () => {
    const beyond = eligible.filter((e) => !published.has(e.track.id));
    expect(beyond.length).toBeGreaterThan(0);
    expect(eligible.length).toBeGreaterThan(published.size);
  });

  it('puts tracks that no page lists into the generated games', () => {
    const outDir = mkdtempSync(path.join(tmpdir(), 'houser-w215-'));
    dirs.push(outDir);
    const r = buildDailyGames({
      contentDir: CONTENT,
      outDir,
      from: '2027-01-01',
      days: 60,
      fixtures: false,
      includeDrafts: true,
    });
    expect(r.written).toBe(true);
    expect(r.source).not.toBe('fixtures');
    expect(r.eligibleInContent).toBe(eligible.length);

    const used = new Set<string>();
    for (const f of r.files.filter((f) => /\d{4}-\d{2}-\d{2}\.json$/.test(f))) {
      const game = JSON.parse(readFileSync(f, 'utf8')) as DailyGame;
      for (const round of game.rounds) used.add(round.trackId);
    }
    const unlisted = [...used].filter((id) => !published.has(id));
    expect(unlisted.length).toBeGreaterThan(0);
  });
});
