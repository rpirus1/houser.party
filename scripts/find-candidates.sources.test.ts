import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { check, resolveConfig } from 'prettier';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, parseDocument } from 'yaml';
import { trackFileSchema } from '../src/core/content-schema';
import { changedEntries } from './lib/entries';
import { run } from './find-candidates';
import { normalizeDir } from './normalize-tracks';
import type { DeezerApi, DeezerTopTrack } from './lib/candidates';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function contentCopy(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'houser-find-src-'));
  dirs.push(dir);
  cpSync(path.resolve(import.meta.dirname, '../content/_example/valid'), dir, { recursive: true });
  return dir;
}

const mk = (id: number, title: string, artist: string, extra: object = {}): DeezerTopTrack => ({
  id,
  title,
  artist: { name: artist },
  duration: 300,
  preview: 'p',
  readable: true,
  ...extra,
});
const detailOf = (t: DeezerTopTrack) => ({
  id: t.id,
  title: t.title,
  isrc: `GBAYE${String(t.id).padStart(7, '0')}`,
  duration: 300,
  preview: 'p',
  readable: true,
  bpm: 120,
  artist: { name: t.artist?.name ?? '' },
});

/** Fixture Deezer: no network. */
function fakeApi(opts: {
  top?: DeezerTopTrack[];
  playlists?: Record<number, DeezerTopTrack[]>;
  albums?: Record<number, DeezerTopTrack[]>;
  search?: Record<string, DeezerTopTrack[]>;
}): DeezerApi & { calls: string[] } {
  const all = new Map<number, DeezerTopTrack>();
  for (const t of [
    ...(opts.top ?? []),
    ...Object.values(opts.playlists ?? {}).flat(),
    ...Object.values(opts.albums ?? {}).flat(),
    ...Object.values(opts.search ?? {}).flat(),
  ])
    all.set(t.id, t);
  const calls: string[] = [];
  return {
    calls,
    searchArtists: async (name) => (calls.push(`artist:${name}`), [{ id: 1, name, nb_fan: 1 }]),
    artistTop: async () => opts.top ?? [],
    track: async (id) => (all.has(id) ? detailOf(all.get(id) as DeezerTopTrack) : null),
    playlist: async (id) =>
      opts.playlists?.[id]
        ? { id, title: `List ${id}`, tracks: opts.playlists[id] as DeezerTopTrack[] }
        : null,
    album: async (id) =>
      opts.albums?.[id]
        ? {
            kind: 'album',
            id,
            title: `Album ${id}`,
            tracks: opts.albums[id] as DeezerTopTrack[],
          }
        : null,
    searchTracks: async (q) => (calls.push(`search:${q}`), opts.search?.[q] ?? []),
  };
}

const slug = 'example-a';
const fileOf = (dir: string) => path.join(dir, 'tracks', `${slug}.yaml`);
const idsIn = (dir: string) =>
  (parseYaml(readFileSync(fileOf(dir), 'utf8')) as { tracks: { id: string }[] }).tracks.map(
    (t) => t.id,
  );

describe('playlists mode', () => {
  const sources = (dir: string, ids: number[], albumIds: number[] = []) =>
    writeFileSync(
      path.join(dir, 'tracks', '_sources.yaml'),
      `${slug}:\n` +
        (ids.length
          ? `  deezer_playlists:\n${ids.map((i) => `    - { id: ${i}, title: List ${i} }\n`).join('')}`
          : '') +
        (albumIds.length
          ? `  deezer_albums:\n${albumIds.map((i) => `    - { id: ${i}, title: Album ${i} }\n`).join('')}`
          : ''),
    );

  it('interleaves the playlist pool with the artist pool and notes where each came from', async () => {
    const dir = contentCopy();
    sources(dir, [500]);
    const api = fakeApi({
      top: [
        mk(11, 'Artist One', 'Example Artist One'),
        mk(12, 'Artist Two', 'Example Artist One'),
        mk(13, 'Artist Three', 'Example Artist One'),
      ],
      playlists: {
        500: [
          mk(21, 'Playlist One', 'P One'),
          mk(22, 'Playlist Two', 'P Two'),
          mk(23, 'Playlist Three', 'P Three'),
        ],
      },
    });
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'playlists',
      add: 4,
      limit: 99,
      dryRun: false,
      api,
    });
    expect(r.report?.added).toBe(4);
    const tracks = trackFileSchema.parse(parseYaml(readFileSync(fileOf(dir), 'utf8'))).tracks;
    const added = tracks.filter((t) => t.id !== 'example-track-1');
    // Alternating sources: neither pool dominates.
    expect(
      added.map((t) => ((t.notes ?? '').startsWith('From Deezer playlist') ? 'P' : 'A')).join(''),
    ).toMatch(/^(AP|PA){2}$/);
    expect(added.find((t) => t.notes?.startsWith('From Deezer playlist'))?.notes).toBe(
      'From Deezer playlist: List 500',
    );
    expect(added.every((t) => t.status === 'candidate' && t.labels.length === 0)).toBe(true);
    expect(r.report?.playlists).toEqual([
      { kind: 'playlist', id: 500, title: 'List 500', poolSize: 3, added: 2 },
    ]);
  });

  it('applies the same filters: no preview, DJ mixes, too short or long, re-releases of one song', async () => {
    const dir = contentCopy();
    sources(dir, [500]);
    const api = fakeApi({
      top: [],
      playlists: {
        500: [
          mk(31, 'No Preview', 'X', { preview: '' }),
          mk(32, 'Summer Megamix', 'X'),
          mk(33, 'Too Short', 'X', { duration: 60 }),
          mk(34, 'Too Long', 'X', { duration: 900 }),
          mk(35, 'Good Song', 'Y'),
          mk(36, 'Good Song (Radio Edit)', 'Y'),
          mk(37, 'Another Song', 'Y'),
        ],
      },
    });
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'playlists',
      add: 10,
      limit: 99,
      dryRun: false,
      api,
    });
    expect(r.report?.playlists[0]).toMatchObject({ poolSize: 2, added: 2 });
    expect(idsIn(dir)).toEqual(['example-track-1', 'y-good-song', 'y-another-song']);
  });

  it('needs a saved playlist, skips one Deezer no longer has, and needs exactly one subgenre', async () => {
    const dir = contentCopy();
    await expect(
      run({
        contentDir: dir,
        slugs: [slug],
        mode: 'playlists',
        limit: 5,
        dryRun: true,
        api: fakeApi({}),
      }),
    ).rejects.toThrow(/no Deezer playlists or albums saved/);
    sources(dir, [999]);
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'playlists',
      add: 3,
      limit: 5,
      dryRun: true,
      api: fakeApi({}),
    });
    expect(r.report?.missingPlaylists).toEqual([999]);
    await expect(
      run({ contentDir: dir, mode: 'playlists', limit: 5, dryRun: true, api: fakeApi({}) }),
    ).rejects.toThrow(/exactly one/);
  });
});

describe('albums', () => {
  it('pulls /album tracks with the same filters, dedupes, interleaves and notes the source', async () => {
    const dir = contentCopy();
    writeFileSync(
      path.join(dir, 'tracks', '_sources.yaml'),
      `${slug}:\n  deezer_albums:\n    - { id: 660780761, title: The Best of Jackin House }\n`,
    );
    const api = fakeApi({
      top: [mk(11, 'Artist One', 'Example Artist One'), mk(12, 'Artist Two', 'Example Artist One')],
      albums: {
        660780761: [
          mk(31, 'Comp One', 'C One'),
          mk(32, 'Comp One (Radio Edit)', 'C One'),
          mk(33, 'Megamix Vol 1', 'C Two'),
          mk(34, 'No Preview', 'C Three', { preview: '' }),
          mk(35, 'Comp Two', 'C Four'),
        ],
      },
    });
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'playlists',
      add: 4,
      limit: 99,
      dryRun: false,
      api,
    });
    expect(r.report?.playlists).toEqual([
      { kind: 'album', id: 660780761, title: 'Album 660780761', poolSize: 2, added: 2 },
    ]);
    const added = trackFileSchema
      .parse(parseYaml(readFileSync(fileOf(dir), 'utf8')))
      .tracks.filter((t) => t.id !== 'example-track-1');
    expect(
      added.map((t) => ((t.notes ?? '').startsWith('From Deezer album:') ? 'B' : 'A')).join(''),
    ).toMatch(/^(AB|BA){2}$/);
    expect(added.find((t) => t.notes?.startsWith('From Deezer album'))?.notes).toBe(
      'From Deezer album: Album 660780761',
    );
  });

  it('mixes playlists and albums, and reports a saved album Deezer no longer has', async () => {
    const dir = contentCopy();
    writeFileSync(
      path.join(dir, 'tracks', '_sources.yaml'),
      `${slug}:\n  deezer_playlists:\n    - { id: 500, title: P }\n  deezer_albums:\n    - { id: 600, title: A }\n    - { id: 601, title: Gone }\n`,
    );
    const api = fakeApi({
      playlists: { 500: [mk(21, 'Playlist One', 'P One')] },
      albums: { 600: [mk(31, 'Album One', 'A One')] },
    });
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'playlists',
      add: 5,
      limit: 99,
      dryRun: false,
      api,
    });
    expect(r.report?.playlists.map((p) => [p.kind, p.id, p.added])).toEqual([
      ['playlist', 500, 1],
      ['album', 600, 1],
    ]);
    expect(r.report?.missingAlbums).toEqual([601]);
    expect(r.report?.missingPlaylists).toEqual([]);
  });
});

describe('list mode', () => {
  const text = [
    '1. New Artist – Brand New',
    'Nobody – Nothing Here',
    'Example Artist One – Example Track',
    'broken line',
    '',
    'New Artist – Brand New',
  ].join('\n');

  it('adds confident matches as candidates and reports unmatched, duplicate and malformed lines', async () => {
    const dir = contentCopy();
    const api = fakeApi({
      search: {
        'artist:"New Artist" track:"Brand New"': [mk(41, 'Brand New', 'New Artist')],
        'artist:"Nobody" track:"Nothing Here"': [],
        'Nobody Nothing Here': [mk(42, 'Something Else', 'Someone')],
        'artist:"Example Artist One" track:"Example Track"': [
          mk(123456, 'Example Track', 'Example Artist One'),
        ],
        'artist:"Dup" track:"Brand New"': [mk(41, 'Brand New', 'New Artist')],
      },
    });
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'list',
      listText: text,
      limit: 1,
      dryRun: false,
      api,
    });
    expect(r.report).toMatchObject({
      added: 1,
      addedTitles: ['New Artist – Brand New'],
      unmatched: ['Nobody – Nothing Here'],
      duplicates: ['Example Artist One – Example Track', 'New Artist – Brand New'],
      malformed: ['broken line'],
    });
    expect(idsIn(dir)).toEqual(['example-track-1', 'new-artist-brand-new']);
    const added = trackFileSchema.parse(parseYaml(readFileSync(fileOf(dir), 'utf8'))).tracks[1];
    expect(added).toMatchObject({ status: 'candidate', notes: 'From a pasted list', labels: [] });
    // Never touches Deezer's artist endpoints in this mode.
    expect(api.calls.some((c) => c.startsWith('artist:') && !c.startsWith('artist:"'))).toBe(false);
  });

  it('writes nothing when nothing matched', async () => {
    const dir = contentCopy();
    const before = readFileSync(fileOf(dir), 'utf8');
    const r = await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'list',
      listText: 'A – B',
      limit: 1,
      dryRun: false,
      api: fakeApi({}),
    });
    expect(r.written).toEqual([]);
    expect(r.report?.unmatched).toEqual(['A – B']);
    expect(readFileSync(fileOf(dir), 'utf8')).toBe(before);
  });
});

describe('existing entries stay byte-identical', () => {
  it('in every mode, whatever the file looks like, and the run refuses when one would change', async () => {
    const dir = contentCopy();
    // A hand-curated file in the layout the curation tool writes: comments, an approved entry.
    const original = readFileSync(fileOf(dir), 'utf8').replace(
      'status: candidate',
      'status: approved',
    );
    writeFileSync(fileOf(dir), original);
    const api = fakeApi({
      top: [mk(11, 'Fresh One', 'Example Artist One'), mk(12, 'Fresh Two', 'Example Artist One')],
      search: { 'artist:"A" track:"Fresh Three"': [mk(13, 'Fresh Three', 'A')] },
    });
    await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'artists',
      add: 1,
      limit: 9,
      dryRun: false,
      api,
    });
    await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'list',
      listText: 'A – Fresh Three',
      limit: 9,
      dryRun: false,
      api,
    });
    expect(idsIn(dir).length).toBe(3);
    expect(changedEntries(original, readFileSync(fileOf(dir), 'utf8'))).toEqual([]);
    expect(existsSync(path.join(dir, 'tracks', '_sources.yaml'))).toBe(false);

    // A file whose entry would be re-formatted on write (flow style): refused, not rewritten.
    const flow =
      'tracks:\n  - { id: example-track-1, title: Example Track, artist_display: Example Artist One, providers: { deezer_id: 123456 }, labels: [], status: approved }\n';
    writeFileSync(fileOf(dir), flow);
    await expect(
      run({
        contentDir: dir,
        slugs: [slug],
        mode: 'list',
        listText: 'A – Fresh Three',
        limit: 9,
        dryRun: false,
        api: fakeApi({
          search: { 'artist:"A" track:"Fresh Three"': [mk(13, 'Fresh Three', 'A')] },
        }),
      }),
    ).rejects.toThrow(/layout this check cannot read/);
    expect(readFileSync(fileOf(dir), 'utf8')).toBe(flow);
  });
});

describe('what the workflow commits passes prettier --check', () => {
  it('after every mode and normalize-tracks, with awkward titles', async () => {
    const dir = contentCopy();
    writeFileSync(
      path.join(dir, 'tracks', '_sources.yaml'),
      `${slug}:\n  deezer_playlists:\n    - id: 500\n      title: List 500\n  deezer_albums:\n    - id: 600\n      title: Album 600\n`,
    );
    const awkward = (id: number, title: string, artist = 'X') => mk(id, title, artist);
    const api = fakeApi({
      top: [
        awkward(11, 'Colon: Title #1', 'Example Artist One'),
        awkward(12, 'It\'s "Quoted"', 'Example Artist One'),
      ],
      playlists: { 500: [awkward(21, 'Yes', 'No'), awkward(22, '123', 'Null')] },
      albums: {
        600: [awkward(31, '- dash start', 'A One'), awkward(32, 'Trailing colon:', 'A Two')],
      },
      search: { 'artist:"List" track:"Hash # Title"': [awkward(41, 'Hash # Title', 'List')] },
    });
    for (const mode of ['artists', 'playlists'] as const) {
      await run({ contentDir: dir, slugs: [slug], mode, add: 4, limit: 99, dryRun: false, api });
    }
    await run({
      contentDir: dir,
      slugs: [slug],
      mode: 'list',
      listText: 'List – Hash # Title',
      limit: 99,
      dryRun: false,
      api,
    });
    normalizeDir(path.join(dir, 'tracks'), { write: true });

    const file = fileOf(dir);
    expect(idsIn(dir).length).toBeGreaterThan(5);
    // The temp copy has no config of its own: use the repo's, as the real files get.
    const repoFile = path.resolve(import.meta.dirname, '../content/tracks', `${slug}.yaml`);
    const options = { ...(await resolveConfig(repoFile)), filepath: repoFile };
    const text = readFileSync(file, 'utf8');
    if (!(await check(text, options))) {
      const { format } = await import('prettier');
      expect(text).toBe(await format(text, options));
    }
    expect(await check(text, options)).toBe(true);
    // ... and the yaml library leaves it unchanged, as curate.test.ts requires of every track file.
    expect(parseDocument(text).toString({ lineWidth: 0, singleQuote: true })).toBe(text);
  });
});
