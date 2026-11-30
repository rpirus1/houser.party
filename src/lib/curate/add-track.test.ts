import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeezerTrackDetail } from '../../../scripts/lib/candidates';
import { AddTrackError, buildAddedTrack, parseQuery } from './add-track';
import { createDeezerLookup, type DeezerLookup } from './deezer-lookup';
import { createCurateHandler } from './handler';
import { createCurateStore } from './store';

const FIXTURES = path.resolve(__dirname, '../../../tests/fixtures/curate');

const detail = (over: Partial<DeezerTrackDetail> = {}): DeezerTrackDetail => ({
  id: 5001,
  title: 'New Song',
  isrc: 'GBKQU2380099',
  duration: 300,
  preview: 'https://cdn.example/p.mp3',
  readable: true,
  bpm: 121.04,
  artist: { name: 'Artist N' },
  contributors: [{ name: 'Artist N' }],
  ...over,
});

describe('parseQuery', () => {
  it.each([
    ['https://www.deezer.com/en/track/3135556', { kind: 'id', id: 3135556 }],
    ['https://www.deezer.com/track/42?utm_source=x', { kind: 'id', id: 42 }],
    ['deezer.com/fr/track/777', { kind: 'id', id: 777 }],
    ['dz:12345', { kind: 'id', id: 12345 }],
    ['  98765 ', { kind: 'id', id: 98765 }],
    ['GBAYE0601498', { kind: 'isrc', isrc: 'GBAYE0601498' }],
    ['gb-aye-06-01498', { kind: 'isrc', isrc: 'GBAYE0601498' }],
    ['Kerri Chandler - Rain', { kind: 'text', text: 'Kerri Chandler Rain' }],
    ['  Black   Coffee – Superman ', { kind: 'text', text: 'Black Coffee Superman' }],
    ['', { kind: 'empty' }],
    ['   ', { kind: 'empty' }],
  ])('%j', (input, want) => {
    expect(parseQuery(input)).toEqual(want);
  });

  it('refuses Spotify links and other URLs with a hint', () => {
    for (const q of [
      'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
      'https://link.deezer.com/s/abc',
      'https://example.com/x',
    ]) {
      const r = parseQuery(q);
      expect(r.kind, q).toBe('unsupported');
    }
  });

  it('caps long text', () => {
    const r = parseQuery('a'.repeat(500));
    expect(r.kind === 'text' && r.text.length).toBe(100);
  });
});

describe('buildAddedTrack', () => {
  const opts = { slug: 'deep-house', taken: new Set<string>() };

  it('builds a validated candidate in the schema key order', () => {
    const t = buildAddedTrack(detail(), opts);
    expect(Object.keys(t)).toEqual([
      'id',
      'title',
      'artist_display',
      'providers',
      'bpm',
      'preview_duration',
      'labels',
      'status',
      'notes',
    ]);
    expect(t).toMatchObject({
      id: 'artist-n-new-song',
      status: 'candidate',
      labels: [],
      bpm: 121,
      providers: { deezer_id: 5001, isrc: 'GBKQU2380099' },
      notes: 'Added by hand',
    });
  });

  it('adds a curator label when approving', () => {
    const t = buildAddedTrack(detail(), { ...opts, approve: true, confidence: 0.85 });
    expect(t.status).toBe('approved');
    expect(t.labels).toEqual([{ subgenre: 'deep-house', confidence: 0.85, source: 'curator' }]);
  });

  it('leaves out an unknown BPM and a malformed ISRC', () => {
    const t = buildAddedTrack(detail({ bpm: 0, isrc: 'nope' }), opts);
    expect(t.bpm).toBeUndefined();
    expect(t.providers.isrc).toBeUndefined();
  });

  it('avoids an id that is already taken', () => {
    const t = buildAddedTrack(detail(), { ...opts, taken: new Set(['artist-n-new-song']) });
    expect(t.id).toBe('artist-n-new-song-5001');
  });

  it('refuses tracks without a preview', () => {
    expect(() => buildAddedTrack(detail({ preview: '' }), opts)).toThrow(AddTrackError);
    expect(() => buildAddedTrack(detail({ readable: false }), opts)).toThrow(/preview/);
  });
});

describe('createDeezerLookup', () => {
  const calls: string[] = [];
  const client = (answers: Record<string, unknown>) => ({
    async get(p: string) {
      calls.push(p);
      return answers[p] ?? null;
    },
  });
  beforeEach(() => void (calls.length = 0));

  it('looks up an id', async () => {
    const l = createDeezerLookup(
      client({ '/track/5001': { ...detail(), album: { title: 'LP' } } }),
    );
    const r = await l.search('https://www.deezer.com/track/5001');
    expect(r.hits).toEqual([
      {
        id: 5001,
        title: 'New Song',
        artist: 'Artist N',
        album: 'LP',
        duration: 300,
        previewable: true,
      },
    ]);
    expect((await l.search('777')).message).toMatch(/No Deezer track 777/);
  });

  it('looks up an ISRC', async () => {
    const l = createDeezerLookup(client({ '/track/isrc:GBKQU2380099': detail() }));
    expect((await l.search('GBKQU2380099')).hits).toHaveLength(1);
    expect((await l.search('GBKQU2380098')).message).toMatch(/ISRC/);
  });

  it('searches text and flags tracks without a preview', async () => {
    const l = createDeezerLookup(
      client({
        '/search/track?q=Artist%20N%20Song&limit=15': {
          data: [detail(), detail({ id: 2, preview: '' })],
        },
      }),
    );
    const r = await l.search('Artist N - Song');
    expect(r.hits.map((h) => h.previewable)).toEqual([true, false]);
    expect((await l.search('zzz')).message).toMatch(/Nothing found/);
  });

  it('does not call Deezer for empty or unsupported input', async () => {
    const l = createDeezerLookup(client({}));
    expect(await l.search('')).toEqual({ hits: [] });
    expect((await l.search('https://open.spotify.com/track/x')).message).toMatch(/Spotify/);
    expect(calls).toEqual([]);
  });
});

describe('adding tracks through the store and handler', () => {
  let dir: string;
  const fakeLookup = (over: Partial<DeezerTrackDetail> = {}): DeezerLookup => ({
    async search() {
      return {
        hits: [
          { id: 1001, title: 'Alpha One', artist: 'Artist A', previewable: true },
          { id: 5001, title: 'New Song', artist: 'Artist N', previewable: true },
        ],
      };
    },
    async detail(id) {
      return id === 404 ? null : detail({ id, ...over });
    },
  });
  const read = (slug: string) => readFileSync(path.join(dir, `${slug}.yaml`), 'utf8');

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'houser-add-'));
    cpSync(FIXTURES, dir, { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('appends a candidate at the end; nothing else in the file changes', async () => {
    const before = read('afro-house');
    const store = createCurateStore({ tracksDir: dir, lookup: fakeLookup() });
    const snap = await store.addTrack('afro-house', 5001, {});
    const after = read('afro-house');

    expect(snap.added).toBe('artist-n-new-song');
    expect(snap.tracks.at(-1)).toMatchObject({ id: 'artist-n-new-song', status: 'candidate' });
    expect(after.startsWith(before)).toBe(true);
    expect(after.slice(before.length)).toBe(
      [
        '  - id: artist-n-new-song',
        '    title: New Song',
        '    artist_display: Artist N',
        '    providers:',
        '      deezer_id: 5001',
        '      isrc: GBKQU2380099',
        '    bpm: 121',
        '    preview_duration: 30',
        '    labels: []',
        '    status: candidate',
        '    notes: Added by hand',
        '',
      ].join('\n'),
    );
  });

  it('a candidate lands before the rejected ones; an approved one at the end of the approved block', async () => {
    const store = createCurateStore({ tracksDir: dir, lookup: fakeLookup() });
    const snap = await store.addTrack('deep-house', 5001, {});
    expect(snap.tracks.map((t) => t.id)).toEqual([
      'delta-four',
      'alpha-one',
      'beta-two',
      'gamma-three',
      'artist-n-new-song',
      'epsilon-five',
    ]);
    const approved = createCurateStore({
      tracksDir: dir,
      lookup: fakeLookup({ id: 5002, title: 'Other Song', isrc: 'GBKQU2380098' }),
    });
    const snap2 = await approved.addTrack('tech-house', 5002, { approve: true });
    expect(snap2.tracks.findIndex((t) => t.id === snap2.added)).toBe(12);
    expect(snap2.tracks[11]?.id).toBe('tech-12');
  });

  it('can add and approve in one go', async () => {
    const store = createCurateStore({ tracksDir: dir, lookup: fakeLookup() });
    const snap = await store.addTrack('afro-house', 5001, { approve: true, confidence: 0.95 });
    expect(snap.summary).toMatchObject({ approved: 1, eligible: 1 });
    expect(read('afro-house')).toMatch(/confidence: 0\.95\n {8}source: curator/);
  });

  it('refuses a song that is already in any file (by id, or by artist and title)', async () => {
    const store = createCurateStore({ tracksDir: dir, lookup: fakeLookup() });
    // Deezer id 1001 is Alpha One in deep-house.
    await expect(store.addTrack('afro-house', 1001, {})).rejects.toMatchObject({
      status: 409,
      message: 'Already in deep-house.yaml (candidate)',
    });
    // Same artist and title under another Deezer id (a re-release).
    const rerelease = createCurateStore({
      tracksDir: dir,
      lookup: fakeLookup({ title: 'Zeta Six', artist: { name: 'Artist F' }, contributors: [] }),
    });
    await expect(rerelease.addTrack('deep-house', 9999, {})).rejects.toMatchObject({ status: 409 });
    expect(read('deep-house')).not.toContain('9999');
  });

  it('refuses unknown tracks, missing previews, unknown subgenres and a missing lookup', async () => {
    const store = createCurateStore({ tracksDir: dir, lookup: fakeLookup() });
    await expect(store.addTrack('deep-house', 404, {})).rejects.toMatchObject({ status: 404 });
    await expect(store.addTrack('nope', 5001, {})).rejects.toMatchObject({ status: 404 });
    const noPreview = createCurateStore({ tracksDir: dir, lookup: fakeLookup({ preview: '' }) });
    await expect(noPreview.addTrack('deep-house', 5001, {})).rejects.toMatchObject({ status: 422 });
    await expect(
      createCurateStore({ tracksDir: dir }).addTrack('deep-house', 5001, {}),
    ).rejects.toMatchObject({ status: 501 });
    await expect(createCurateStore({ tracksDir: dir }).search('x')).rejects.toMatchObject({
      status: 501,
    });
  });

  it('turns a Deezer failure into a 502', async () => {
    const lookup: DeezerLookup = {
      async search() {
        throw new Error('quota');
      },
      async detail() {
        throw new Error('quota');
      },
    };
    const store = createCurateStore({ tracksDir: dir, lookup });
    await expect(store.search('x')).rejects.toMatchObject({ status: 502 });
    await expect(store.addTrack('deep-house', 5001, {})).rejects.toMatchObject({ status: 502 });
  });

  it('search marks the songs that are already in a file', async () => {
    const r = await createCurateStore({ tracksDir: dir, lookup: fakeLookup() }).search('x');
    expect(r.hits[0]?.already).toEqual({ slug: 'deep-house', status: 'candidate' });
    expect(r.hits[1]?.already).toBeUndefined();
  });

  describe('HTTP', () => {
    const json = { 'content-type': 'application/json', host: 'localhost:4321' };
    const handle = () =>
      createCurateHandler(createCurateStore({ tracksDir: dir, lookup: fakeLookup() }), {
        prod: false,
      });

    it('GET _search passes the query on', async () => {
      const r = await handle()({
        method: 'GET',
        pathname: '/api/dev/curate/_search',
        search: 'q=alpha',
        headers: json,
        body: '',
      });
      expect(r.status).toBe(200);
      expect(JSON.parse(r.body).hits).toHaveLength(2);
    });

    const post = (pathname: string, body: unknown, headers: Record<string, string> = json) =>
      handle()({ method: 'POST', pathname, headers, body: JSON.stringify(body) });

    it('POST <slug>/tracks adds, and validates the body and the origin', async () => {
      const ok = await post('/api/dev/curate/deep-house/tracks', { deezer_id: 5001 });
      expect(ok.status).toBe(200);
      expect(JSON.parse(ok.body).added).toBe('artist-n-new-song');

      for (const bad of [
        {},
        { deezer_id: '5001' },
        { deezer_id: -1 },
        { deezer_id: 1.5 },
        { deezer_id: 5002, confidence: 3 },
      ]) {
        expect((await post('/api/dev/curate/deep-house/tracks', bad)).status).toBe(400);
      }
      const evil = await post(
        '/api/dev/curate/deep-house/tracks',
        { deezer_id: 5003 },
        { ...json, origin: 'https://evil.example' },
      );
      expect(evil.status).toBe(403);
      expect((await post('/api/dev/curate/deep-house/other', {})).status).toBe(404);
      expect((await post('/api/dev/curate/deep-house/tracks/x', {})).status).toBe(404);
      expect(read('deep-house')).not.toContain('5003');
    });

    it('is a 404 in production', async () => {
      const r = await createCurateHandler(
        createCurateStore({ tracksDir: dir, lookup: fakeLookup() }),
        {
          prod: true,
        },
      )({
        method: 'POST',
        pathname: '/api/dev/curate/deep-house/tracks',
        headers: json,
        body: JSON.stringify({ deezer_id: 5001 }),
      });
      expect(r.status).toBe(404);
      expect(read('deep-house')).not.toContain('5001');
    });
  });
});
