import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CATALOG_FILE,
  buildPracticeCatalog,
  parseArgs,
  toEntries,
  type PracticeBuildOptions,
} from './build-practice-catalog';

const CONTENT = path.resolve(import.meta.dirname, '../content');
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'houser-practice-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const options = (over: Partial<PracticeBuildOptions> = {}): PracticeBuildOptions => ({
  contentDir: CONTENT,
  outDir: path.join(tmp(), 'practice'),
  fixtures: false,
  includeDrafts: true,
  ...over,
});

/** A content root with the real subgenres and one track file. */
function contentWithTracks(yaml: string): string {
  const root = tmp();
  cpSync(path.join(CONTENT, 'subgenres'), path.join(root, 'subgenres'), { recursive: true });
  mkdirSync(path.join(root, 'tracks'));
  writeFileSync(path.join(root, 'tracks', 'deep-house.yaml'), yaml);
  return root;
}

const track = (
  id: string,
  opts: {
    status?: string;
    confidence?: number;
    providers?: string;
    subgenre?: string;
    extra?: string;
  } = {},
) => `
  - id: ${id}
    title: Title ${id}
    artist_display: Artist ${id}
    providers: ${opts.providers ?? '{ deezer_id: 1000 }'}
    labels:
      - { subgenre: ${opts.subgenre ?? 'deep-house'}, confidence: ${opts.confidence ?? 0.9}, source: curator }${opts.extra ?? ''}
    status: ${opts.status ?? 'approved'}
`;

const file = (...tracks: string[]) => `tracks:${tracks.join('')}`;
const read = (r: { file: string | null }) =>
  JSON.parse(readFileSync(r.file ?? '', 'utf8')) as {
    version: number;
    tracks: { id: string; answer: string; providers: Record<string, number>; title?: string }[];
  };

describe('buildPracticeCatalog', () => {
  it('lists only game-eligible tracks, with answer and provider ids', () => {
    const root = contentWithTracks(
      file(
        ...['a', 'b', 'c', 'd', 'e'].map((id) => track(`ok-${id}`)),
        track('low-confidence', { confidence: 0.6 }),
        track('candidate', { status: 'candidate' }),
        track('rejected', { status: 'rejected' }),
        track('conflict', {
          extra: `\n      - { subgenre: tech-house, confidence: 0.8, source: curator }`,
        }),
      ),
    );
    const r = buildPracticeCatalog(options({ contentDir: root }));
    expect(r.written).toBe(true);
    const doc = read(r);
    expect(doc.version).toBe(1);
    expect(doc.tracks.map((t) => t.id)).toEqual(['ok-a', 'ok-b', 'ok-c', 'ok-d', 'ok-e']);
    expect(doc.tracks[0]).toEqual({
      id: 'ok-a',
      title: 'Title ok-a',
      artist: 'Artist ok-a',
      answer: 'deep-house',
      providers: { deezer_id: 1000 },
    });
  });

  it('leaves out eligible tracks that have no provider id, and says so', () => {
    const root = contentWithTracks(
      file(
        ...['a', 'b', 'c', 'd', 'e'].map((id) => track(`ok-${id}`)),
        track('no-audio', { providers: '{}' }),
        track('itunes-only', { providers: '{ itunes_id: 5 }' }),
      ),
    );
    const r = buildPracticeCatalog(options({ contentDir: root }));
    const ids = read(r).tracks.map((t) => t.id);
    expect(ids).not.toContain('no-audio');
    expect(ids).toContain('itunes-only');
    expect(r.withoutAudio).toBe(1);
    expect(r.warnings.join(' ')).toContain('no Deezer or iTunes id');
  });

  it('never writes audio, preview URLs or ISRCs', () => {
    const root = contentWithTracks(
      file(
        ...['a', 'b', 'c', 'd', 'e'].map((id) =>
          track(`ok-${id}`, { providers: '{ deezer_id: 5, isrc: USXXX1234567 }' }),
        ),
      ),
    );
    const text = readFileSync(
      buildPracticeCatalog(options({ contentDir: root })).file ?? '',
      'utf8',
    );
    expect(text).not.toMatch(/isrc|preview|http/i);
  });

  it('with too few tracks writes nothing, exits cleanly, and removes an old catalogue', () => {
    const out = path.join(tmp(), 'practice');
    mkdirSync(out);
    writeFileSync(path.join(out, CATALOG_FILE), '{"stale":true}');
    const root = contentWithTracks(file(track('only-one')));
    const r = buildPracticeCatalog(options({ contentDir: root, outDir: out }));
    expect(r.written).toBe(false);
    expect(existsSync(path.join(out, CATALOG_FILE))).toBe(false);
    expect(r.warnings.join(' ')).toContain('no practice catalogue written');
  });

  it('uses fixture tracks only with --fixtures', () => {
    const root = contentWithTracks(file(track('only-one')));
    expect(buildPracticeCatalog(options({ contentDir: root })).written).toBe(false);
    const r = buildPracticeCatalog(options({ contentDir: root, fixtures: true }));
    expect(r.written).toBe(true);
    expect(r.source).toBe('fixtures');
    expect(read(r).tracks.every((t) => t.id.startsWith('fixture-'))).toBe(true);
  });

  it('writes the real content catalogue deterministically', () => {
    const a = buildPracticeCatalog(options());
    const b = buildPracticeCatalog(options());
    if (!a.written) return; // content may be empty in a fresh clone
    expect(readFileSync(a.file ?? '', 'utf8')).toBe(readFileSync(b.file ?? '', 'utf8'));
  });
});

describe('toEntries', () => {
  it('sorts by id', () => {
    const { entries } = toEntries(
      [
        { track: { id: 'b', labels: [], providers: { deezer_id: 1 } }, answer: 'x' },
        { track: { id: 'a', labels: [], providers: { deezer_id: 2 } }, answer: 'y' },
      ],
      { requireProvider: true },
    );
    expect(entries.map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('parseArgs', () => {
  it('has sensible defaults and reads flags', () => {
    expect(parseArgs([])).toMatchObject({ contentDir: 'content', fixtures: false });
    expect(parseArgs(['--fixtures', '--content', 'c', '--out', 'o'])).toMatchObject({
      fixtures: true,
      contentDir: 'c',
      outDir: 'o',
    });
  });
  it('rejects unknown flags and missing values', () => {
    expect(() => parseArgs(['--nope'])).toThrow(/unknown flag/);
    expect(() => parseArgs(['--out'])).toThrow(/needs a value/);
  });
});
