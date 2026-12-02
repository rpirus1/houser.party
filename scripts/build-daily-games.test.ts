import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DailyGame } from '../src/core/game';
import {
  buildDailyGames,
  clearOutputs,
  defaultFrom,
  loadCatalogue,
  parseArgs,
  summariseWarnings,
  type BuildOptions,
} from './build-daily-games';

const CONTENT = path.resolve(import.meta.dirname, '../content');
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'houser-daily-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const options = (over: Partial<BuildOptions> = {}): BuildOptions => ({
  contentDir: CONTENT,
  outDir: path.join(tmp(), 'daily'),
  from: '2027-01-01',
  days: 60,
  fixtures: false,
  includeDrafts: true,
  ...over,
});

/** A content root with the real subgenres and one track file. */
/** The real subgenres, all marked draft (the real ones are reviewed since P-02.3). */
function draftsOnly(): string {
  const root = tmp();
  const dir = path.join(root, 'subgenres');
  cpSync(path.join(CONTENT, 'subgenres'), dir, { recursive: true });
  for (const f of readdirSync(dir)) {
    const file = path.join(dir, f);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^status: reviewed$/m, 'status: draft'));
  }
  return root;
}

function contentWithTracks(yaml: string): string {
  const root = tmp();
  cpSync(path.join(CONTENT, 'subgenres'), path.join(root, 'subgenres'), { recursive: true });
  mkdirSync(path.join(root, 'tracks'));
  writeFileSync(path.join(root, 'tracks', 'deep-house.yaml'), yaml);
  return root;
}

const trackYaml = (id: string, subgenre: string, status = 'approved', confidence = 0.9) => `
  - id: ${id}
    title: Title ${id}
    artist_display: Artist ${id}
    providers: { deezer_id: ${1000 + id.length} }
    labels:
      - { subgenre: ${subgenre}, confidence: ${confidence}, source: curator }
    status: ${status}`;

const readGame = (file: string): DailyGame => JSON.parse(readFileSync(file, 'utf8')) as DailyGame;

describe('with the real subgenres and no approved tracks', () => {
  const noTracks = () => contentWithTracks('tracks: []\n');

  it('writes nothing, warns, and clears stale outputs', () => {
    const opts = options({ contentDir: noTracks() });
    mkdirSync(opts.outDir, { recursive: true });
    writeFileSync(path.join(opts.outDir, '2026-01-01.json'), '{}');
    writeFileSync(path.join(opts.outDir, 'index.json'), '{}');
    writeFileSync(path.join(opts.outDir, 'keep.txt'), 'not ours');

    const r = buildDailyGames(opts);
    expect(r.written).toBe(false);
    expect(r.source).toBeNull();
    expect(r.eligibleInContent).toBe(0);
    expect(r.warnings.join('\n')).toMatch(/0 eligible track\(s\).*--fixtures/);
    expect(readdirSync(opts.outDir)).toEqual(['keep.txt']);
  });

  it('with --fixtures writes 60 days plus index.json', () => {
    const opts = options({ contentDir: noTracks(), fixtures: true });
    const r = buildDailyGames(opts);
    expect(r.written).toBe(true);
    expect(r.source).toBe('fixtures');
    expect(r.files).toHaveLength(61);
    expect(r.warnings.join('\n')).toContain('FIXTURE tracks');

    const index = JSON.parse(readFileSync(path.join(opts.outDir, 'index.json'), 'utf8')) as {
      version: number;
      dates: string[];
    };
    expect(index.version).toBe(1);
    expect(index.dates).toHaveLength(60);
    expect(index.dates[0]).toBe('2027-01-01');
    expect(index.dates[59]).toBe('2027-03-01');

    const game = readGame(path.join(opts.outDir, '2027-01-01.json'));
    expect(game.date).toBe('2027-01-01');
    expect(game.rounds).toHaveLength(5);
    // Hints are the real cue texts from content/, not the fixture placeholders.
    for (const r of game.rounds) expect(r.hint).not.toMatch(/^Fixture cue/);
  });

  it('is byte-for-byte deterministic', () => {
    const a = options({ fixtures: true, days: 5 });
    const b = options({ fixtures: true, days: 5 });
    buildDailyGames(a);
    buildDailyGames(b);
    for (const f of readdirSync(a.outDir)) {
      expect(readFileSync(path.join(a.outDir, f), 'utf8')).toBe(
        readFileSync(path.join(b.outDir, f), 'utf8'),
      );
    }
  });

  it('skips draft subgenres unless includeDrafts, and then writes nothing', () => {
    const drafts = draftsOnly();
    expect(loadCatalogue(drafts, false).subgenres).toEqual([]);
    const r = buildDailyGames(
      options({ contentDir: drafts, fixtures: true, includeDrafts: false }),
    );
    expect(r.written).toBe(false);
    expect(r.warnings.join('\n')).toContain('at least 4 subgenres');
  });
});

describe('with approved tracks in content', () => {
  const slugs = [
    'deep-house',
    'tech-house',
    'afro-house',
    'uk-garage',
    'organic-house',
    'nu-disco',
  ];

  it('uses approved, eligible tracks only and copies their metadata', () => {
    const yaml = `tracks:${slugs.map((s) => trackYaml(`t-${s}`, s)).join('')}${trackYaml(
      'cand',
      'deep-house',
      'candidate',
    )}${trackYaml('weak', 'deep-house', 'approved', 0.5)}\n`;
    const root = contentWithTracks(yaml);
    const cat = loadCatalogue(root, true);
    expect(cat.tracks.map((t) => t.id).sort()).toEqual(
      [...slugs.map((s) => `t-${s}`), 'weak'].sort(),
    );

    const opts = options({ contentDir: root, fixtures: true, days: 3 });
    const r = buildDailyGames(opts);
    expect(r.source).toBe('content');
    expect(r.eligibleInContent).toBe(6);
    const game = readGame(path.join(opts.outDir, '2027-01-01.json'));
    const ids = game.rounds.map((x) => x.trackId);
    expect(ids).not.toContain('cand');
    expect(ids).not.toContain('weak');
    const round = game.rounds[0];
    expect(round?.title).toBe(`Title ${round?.trackId}`);
    expect(round?.providers.deezer_id).toBeGreaterThan(1000);
    // 6 tracks for 3 days of 5 rounds: the sparse catalogue is reported.
    expect(r.warnings.join('\n')).toContain('repeat-window-relaxed');
  });

  it('reports unreadable track files and keeps going', () => {
    const root = contentWithTracks('tracks: [ {');
    writeFileSync(path.join(root, 'tracks', 'tech-house.yaml'), 'tracks:\n  - id: 1\n');
    const r = buildDailyGames(options({ contentDir: root }));
    expect(r.written).toBe(false);
    const text = r.warnings.join('\n');
    expect(text).toContain('skipped tracks/deep-house.yaml: invalid YAML');
    expect(text).toContain('skipped tracks/tech-house.yaml');
  });

  it('reports subgenre files without front-matter', () => {
    const root = contentWithTracks('tracks: []\n');
    writeFileSync(path.join(root, 'subgenres', 'broken.md'), 'no front-matter');
    writeFileSync(path.join(root, 'subgenres', 'bad-schema.md'), '---\nname: x\n---\n');
    const cat = loadCatalogue(root, true);
    expect(cat.problems).toHaveLength(2);
    expect(cat.subgenres).toHaveLength(15);
  });
});

describe('helpers', () => {
  it('defaultFrom is yesterday in UTC', () => {
    expect(defaultFrom(new Date('2027-01-01T00:30:00Z'))).toBe('2026-12-31');
    expect(defaultFrom(new Date('2027-01-01T23:59:00Z'))).toBe('2026-12-31');
  });

  it('parseArgs reads flags and rejects bad ones', () => {
    const now = new Date('2027-05-10T12:00:00Z');
    expect(parseArgs([], now)).toMatchObject({ from: '2027-05-09', days: 60, fixtures: false });
    expect(
      parseArgs(
        ['--fixtures', '--from', '2027-02-01', '--days', '7', '--content', 'c', '--out', 'o'],
        now,
      ),
    ).toMatchObject({ from: '2027-02-01', days: 7, fixtures: true, contentDir: 'c', outDir: 'o' });
    expect(() => parseArgs(['--days', '0'])).toThrow(/bad --days/);
    expect(() => parseArgs(['--from'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--from', '2027-02-30'])).toThrow(/invalid date/);
    expect(() => parseArgs(['--nope'])).toThrow(/unknown flag/);
  });

  it('clearOutputs ignores a missing directory', () => {
    expect(() => clearOutputs(path.join(tmp(), 'missing'))).not.toThrow();
    expect(existsSync(path.join(tmp(), 'missing'))).toBe(false);
  });

  it('summariseWarnings groups by code', () => {
    const game = { date: 'd', version: 1 as const, rounds: [] };
    const lines = summariseWarnings([
      {
        game: { ...game, date: '2027-01-01' },
        warnings: [{ date: '2027-01-01', code: 'balance-relaxed', message: 'm1' }],
      },
      {
        game: { ...game, date: '2027-01-02' },
        warnings: [
          { date: '2027-01-02', code: 'balance-relaxed', message: 'm2' },
          { date: '2027-01-02', code: 'duplicate-answer', message: 'm3' },
        ],
      },
    ]);
    expect(lines).toEqual([
      'balance-relaxed on 2 of 2 day(s), e.g. 2027-01-01: m1',
      'duplicate-answer on 1 of 2 day(s), e.g. 2027-01-02: m3',
    ]);
  });
});
