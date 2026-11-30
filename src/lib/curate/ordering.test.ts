/**
 * W2-16: ranking (reorder), the file layout rule, the improved move, stale-file refusal and the
 * `_` rule. Every test works on a temp copy of tests/fixtures/curate, never on content/tracks
 * (except the read-only checks over the real files).
 */
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { normalizeDir, normalizeFileText } from '../../../scripts/normalize-tracks';
import { createCurateHandler, parseAction, type ApiRequest } from './handler';
import { CurateError, createCurateStore } from './store';
import { normalizeText, openTrackDoc, readTracks } from './yaml-edit';

const FIXTURES = path.resolve(__dirname, '../../../tests/fixtures/curate');
const CONTENT_TRACKS = path.resolve(__dirname, '../../../content/tracks');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'houser-order-'));
  cpSync(FIXTURES, dir, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = (slug: string) => path.join(dir, `${slug}.yaml`);
const read = (slug: string) => readFileSync(file(slug), 'utf8');
const ids = (text: string) => [...text.matchAll(/^ {2}- id: (.+)$/gm)].map((m) => m[1]);
const store = () => createCurateStore({ tracksDir: dir });
const tech = (...n: number[]) => n.map((i) => `tech-${String(i).padStart(2, '0')}`);
/** The deep-house fixture as files looked before W2-16: the approved entry after the candidates. */
function unsortedDeepHouse(): string {
  const original = readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8');
  const start = original.indexOf('  - id: delta-four');
  const end = original.indexOf('  - id: alpha-one');
  const delta = original.slice(start, end);
  const rest = original.slice(0, start) + original.slice(end);
  const at = rest.indexOf('  - id: epsilon-five');
  return rest.slice(0, at) + delta + rest.slice(at);
}
const approvedIds = (text: string) =>
  readTracks(openTrackDoc(text))
    .filter((t) => t.status === 'approved')
    .map((t) => t.id);

describe('reorder actions', () => {
  it('reorder moves an approved track to the 1-based rank and writes the YAML in that order', async () => {
    const snap = await store().act('tech-house', 'tech-05', { type: 'reorder', toRank: 2 });
    expect(snap.rank).toBe(2);
    expect(snap.fromRank).toBe(5);
    expect(ids(read('tech-house')).slice(0, 6)).toEqual(tech(1, 5, 2, 3, 4, 6));
    expect(snap.tracks.slice(0, 6).map((t) => t.id)).toEqual(tech(1, 5, 2, 3, 4, 6));
    // Candidates and rejected stay behind the approved block.
    expect(ids(read('tech-house')).slice(-2)).toEqual(['tech-candidate', 'tech-rejected']);
  });

  it('up, down and top move one place or to #1; the ends are a no-op that writes nothing', async () => {
    const s = store();
    await s.act('tech-house', 'tech-03', { type: 'up' });
    expect(ids(read('tech-house')).slice(0, 4)).toEqual(tech(1, 3, 2, 4));
    await s.act('tech-house', 'tech-03', { type: 'down' });
    await s.act('tech-house', 'tech-03', { type: 'down' });
    expect(ids(read('tech-house')).slice(0, 4)).toEqual(tech(1, 2, 4, 3));
    await s.act('tech-house', 'tech-12', { type: 'top' });
    expect(ids(read('tech-house'))[0]).toBe('tech-12');

    const before = read('tech-house');
    const top = await s.act('tech-house', 'tech-12', { type: 'up' });
    expect(top).toMatchObject({ rank: 1, fromRank: 1 });
    const last = await s.act('tech-house', 'tech-11', { type: 'down' });
    expect(last).toMatchObject({ rank: 12, fromRank: 12 });
    expect(read('tech-house')).toBe(before);
  });

  it('is a pure reorder: no field of any track changes', async () => {
    const before = readTracks(openTrackDoc(read('tech-house')));
    await store().act('tech-house', 'tech-09', { type: 'reorder', toRank: 1 });
    const after = readTracks(openTrackDoc(read('tech-house')));
    const byId = (ts: typeof before) => Object.fromEntries(ts.map((t) => [t.id, t]));
    expect(byId(after)).toEqual(byId(before));
    expect(read('tech-house').split('\n').length).toBe(
      readFileSync(path.join(FIXTURES, 'tech-house.yaml'), 'utf8').split('\n').length,
    );
  });

  it('keeps comments and the file header with their entries', async () => {
    // The comment before beta-two (a candidate) is in the middle of the file; approve the first
    // candidate and reorder: the comment must still sit right above beta-two.
    const s = store();
    await s.act('deep-house', 'alpha-one', { type: 'approve' });
    await s.act('deep-house', 'alpha-one', { type: 'top' });
    const text = read('deep-house');
    expect(text.startsWith('# Reference tracks for this subgenre.')).toBe(true);
    expect(text).toMatch(/# a hand-written comment between entries\n {2}- id: beta-two/);
    expect(ids(text)).toEqual([
      'alpha-one',
      'delta-four',
      'beta-two',
      'gamma-three',
      'epsilon-five',
    ]);
  });

  it('refuses to rank a track that is not approved (nothing is written)', async () => {
    const before = read('tech-house');
    await expect(
      store().act('tech-house', 'tech-candidate', { type: 'top' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      store().act('tech-house', 'tech-rejected', { type: 'reorder', toRank: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(read('tech-house')).toBe(before);
  });
});

describe('approve and un-approve change the ranking', () => {
  it('approving a candidate puts it at the end of the approved block', async () => {
    const snap = await store().act('tech-house', 'tech-candidate', { type: 'approve' });
    expect(snap.rank).toBe(13);
    expect(ids(read('tech-house')).slice(11)).toEqual([
      'tech-12',
      'tech-candidate',
      'tech-rejected',
    ]);
  });

  it('approving a rejected track also puts it at the end of the approved block', async () => {
    const snap = await store().act('tech-house', 'tech-rejected', { type: 'approve' });
    expect(snap.rank).toBe(13);
    expect(snap.tracks[12]?.id).toBe('tech-rejected');
  });

  it('re-approving an approved track (a new confidence) keeps its rank', async () => {
    const snap = await store().act('tech-house', 'tech-04', { type: 'approve', confidence: 0.8 });
    expect(snap.rank).toBe(4);
    expect(ids(read('tech-house')).slice(0, 6)).toEqual(tech(1, 2, 3, 4, 5, 6));
  });

  it('un-approving removes it from the ranking: the ranks below shift up', async () => {
    const snap = await store().act('tech-house', 'tech-02', { type: 'reset' });
    expect(snap.rank).toBeUndefined();
    expect(snap.summary.approved).toBe(11);
    expect(approvedIds(read('tech-house'))).toEqual(tech(1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12));
    expect(snap.tracks.find((t) => t.id === 'tech-02')?.status).toBe('candidate');
  });

  it('rejecting an approved track also drops it from the ranking', async () => {
    await store().act('tech-house', 'tech-01', { type: 'reject' });
    expect(approvedIds(read('tech-house'))).toEqual(tech(2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12));
  });
});

describe('first write normalizes the file', () => {
  it('a file that is out of layout order is normalized on the next write, rank unchanged', async () => {
    const unsorted = unsortedDeepHouse();
    writeFileSync(file('deep-house'), unsorted);
    expect(ids(unsorted)).toEqual([
      'alpha-one',
      'beta-two',
      'gamma-three',
      'delta-four',
      'epsilon-five',
    ]);
    const layout = ['delta-four', 'alpha-one', 'beta-two', 'gamma-three', 'epsilon-five'];
    // Reading already shows the layout order, before anything is written.
    expect((await store().snapshot('deep-house')).tracks.map((t) => t.id)).toEqual(layout);
    expect(read('deep-house')).toBe(unsorted);

    await store().act('deep-house', 'gamma-three', { type: 'note', notes: 'x' });
    expect(ids(read('deep-house'))).toEqual(layout);
    expect(approvedIds(read('deep-house'))).toEqual(approvedIds(unsorted));
    expect(read('deep-house')).toMatch(
      /# a hand-written comment between entries\n {2}- id: beta-two/,
    );
  });

  it('normalizeText leaves a file that is already in order byte for byte alone', () => {
    for (const f of readdirSync(dir).filter((n) => !n.startsWith('_'))) {
      const text = read(f.replace('.yaml', ''));
      expect(normalizeText(text)).toBe(text);
    }
  });

  it('keeps CRLF line endings when it reorders', async () => {
    const crlf = read('tech-house').replace(/\n/g, '\r\n');
    writeFileSync(file('tech-house'), crlf);
    await store().act('tech-house', 'tech-02', { type: 'top' });
    const after = read('tech-house');
    expect(after.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(ids(after.replace(/\r\n/g, '\n'))[0]).toBe('tech-02');
  });
});

describe('normalize script (the one-off migration)', () => {
  it('reorders a messy file, keeps comments, and never changes the approved order', () => {
    const text = [
      '# header comment',
      'tracks:',
      '  - id: c1',
      '    status: candidate',
      '    title: C1',
      '    artist_display: A',
      '    providers: { deezer_id: 1 }',
      '    labels: []',
      '    preview_duration: 30',
      '  # sits above a2',
      '  - id: a2',
      '    status: approved',
      '    title: A2',
      '    artist_display: A',
      '    providers: { deezer_id: 2 }',
      '    labels: []',
      '    preview_duration: 30',
      '  - id: r3',
      '    status: rejected',
      '    title: R3',
      '    artist_display: A',
      '    providers: { deezer_id: 3 }',
      '    labels: []',
      '    preview_duration: 30',
      '  - id: a1',
      '    status: approved',
      '    title: A1',
      '    artist_display: A',
      '    providers: { deezer_id: 4 }',
      '    labels: []',
      '    preview_duration: 30',
      '',
    ].join('\n');
    const res = normalizeFileText(text);
    expect(res.changed).toBe(true);
    expect(ids(res.text)).toEqual(['a2', 'a1', 'c1', 'r3']);
    expect(res.text.startsWith('# header comment\n')).toBe(true);
    expect(res.text).toContain('# sits above a2\n  - id: a2');
    // Idempotent.
    expect(normalizeFileText(res.text)).toEqual({ text: res.text, changed: false });
  });

  it('normalizeDir rewrites out-of-order files, skips `_` files, and writes nothing in check mode', () => {
    const unsorted = unsortedDeepHouse();
    writeFileSync(file('deep-house'), unsorted);
    const parked = read('_parked-house');

    const check = normalizeDir(dir, { write: false });
    expect(check).toEqual([
      { file: 'afro-house.yaml', changed: false },
      { file: 'deep-house.yaml', changed: true },
      { file: 'tech-house.yaml', changed: false },
    ]);
    expect(read('deep-house')).toBe(unsorted);

    normalizeDir(dir, { write: true });
    expect(ids(read('deep-house'))[0]).toBe('delta-four');
    expect(read('_parked-house')).toBe(parked);
    expect(normalizeDir(dir, { write: true }).every((r) => !r.changed)).toBe(true);
  });

  it('keeps the approved order of every real track file, and is idempotent', () => {
    for (const f of readdirSync(CONTENT_TRACKS).filter((n) => n.endsWith('.yaml'))) {
      const text = readFileSync(path.join(CONTENT_TRACKS, f), 'utf8');
      const { text: next } = normalizeFileText(text);
      expect(approvedIds(next), f).toEqual(approvedIds(text));
      expect(normalizeFileText(next).changed, f).toBe(false);
      // Same entries, same bytes per entry: only their order differs.
      expect(next.length, f).toBe(text.length);
    }
  });
});

describe('move to another subgenre', () => {
  it('keeps id, providers, notes and status; the curator label points at the target, same confidence', async () => {
    const s = store();
    const before = readTracks(openTrackDoc(read('deep-house'))).find((t) => t.id === 'delta-four');
    const res = await s.act('deep-house', 'delta-four', { type: 'move', to: 'tech-house' });

    expect(res.tracks.map((t) => t.id)).not.toContain('delta-four');
    expect(res.summary.approved).toBe(0);
    const target = readTracks(openTrackDoc(read('tech-house')));
    const moved = target.find((t) => t.id === 'delta-four');
    expect(moved).toMatchObject({
      id: before?.id,
      title: before?.title,
      providers: before?.providers,
      bpm: before?.bpm,
      status: 'approved',
      labels: [
        { subgenre: 'tech-house', confidence: 0.85, source: 'curator' },
        { subgenre: 'deep-house', confidence: 1, source: 'discogs' },
      ],
    });
    expect(res.moved).toEqual({
      slug: 'tech-house',
      name: 'Tech House',
      status: 'approved',
      rank: 13,
    });
    // End of the target's approved block, before its candidates and rejected.
    expect(ids(read('tech-house')).slice(-3)).toEqual([
      'delta-four',
      'tech-candidate',
      'tech-rejected',
    ]);
  });

  it('has no duplicates: the id lives in the target file only', async () => {
    await store().act('deep-house', 'delta-four', { type: 'move', to: 'tech-house' });
    const all = readdirSync(dir)
      .filter((n) => n.endsWith('.yaml') && !n.startsWith('_'))
      .flatMap((n) => ids(readFileSync(path.join(dir, n), 'utf8')));
    expect(all.filter((id) => id === 'delta-four')).toHaveLength(1);
    expect(read('deep-house')).not.toContain('delta-four');
    expect(read('deep-house')).toContain('# a hand-written comment between entries');
  });

  it('a candidate moves as a candidate, to the end of the target candidates', async () => {
    const res = await store().act('deep-house', 'beta-two', { type: 'move', to: 'tech-house' });
    expect(res.moved).toEqual({ slug: 'tech-house', name: 'Tech House', status: 'candidate' });
    expect(ids(read('tech-house')).slice(-3)).toEqual([
      'tech-candidate',
      'beta-two',
      'tech-rejected',
    ]);
    const moved = readTracks(openTrackDoc(read('tech-house'))).find((t) => t.id === 'beta-two');
    expect(moved?.labels).toEqual([{ subgenre: 'tech-house', confidence: 0.9, source: 'curator' }]);
  });

  it('a rejected track stays rejected', async () => {
    const res = await store().act('deep-house', 'epsilon-five', { type: 'move', to: 'afro-house' });
    expect(res.moved?.status).toBe('rejected');
    expect(ids(read('afro-house'))).toEqual(['zeta-six', 'epsilon-five']);
  });

  it('refuses a duplicate in the target and leaves both files alone', async () => {
    const dup = read('tech-house').replace('tech-candidate', 'alpha-one');
    writeFileSync(file('tech-house'), dup);
    const before = read('deep-house');
    await expect(
      store().act('deep-house', 'alpha-one', { type: 'move', to: 'tech-house' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(read('deep-house')).toBe(before);
    expect(read('tech-house')).toBe(dup);
  });

  it('does not offer, or accept, `_` files as a target', async () => {
    const snap = await store().snapshot('deep-house');
    expect(snap.subgenres.map((s) => s.slug)).toEqual(['afro-house', 'deep-house', 'tech-house']);
    for (const to of ['_parked-house', 'parked-house']) {
      await expect(
        store().act('deep-house', 'alpha-one', { type: 'move', to }),
      ).rejects.toMatchObject({ status: 404 });
    }
    expect(read('_parked-house')).not.toContain('alpha-one');
    expect(read('deep-house')).toContain('alpha-one');
  });
});

describe('`_` files are ignored', () => {
  it('the index and the snapshot do not list them, and they cannot be opened', async () => {
    const s = store();
    expect((await s.overview()).map((o) => o.slug)).not.toContain('_parked-house');
    await expect(s.snapshot('_parked-house')).rejects.toMatchObject({ status: 404 });
    await expect(s.act('_parked-house', 'parked-one', { type: 'reject' })).rejects.toMatchObject({
      status: 404,
    });
    expect(read('_parked-house')).toContain('status: candidate');
  });
});

describe('stale files', () => {
  it('snapshots carry a version that changes with the file', async () => {
    const s = store();
    const a = await s.snapshot('tech-house');
    expect(a.version).toMatch(/^[0-9a-f]{16}$/);
    expect((await s.snapshot('tech-house')).version).toBe(a.version);
    const b = await s.act('tech-house', 'tech-02', { type: 'top' }, { version: a.version });
    expect(b.version).not.toBe(a.version);
    expect((await s.snapshot('tech-house')).version).toBe(b.version);
  });

  it('refuses a write when the file changed since the page loaded, and writes nothing', async () => {
    const s = store();
    const loaded = await s.snapshot('tech-house');
    // An external edit (an editor, git, find-candidates) after the page loaded.
    const edited = read('tech-house').replace('Tech One', 'Tech One (edited elsewhere)');
    writeFileSync(file('tech-house'), edited);

    const err = await s
      .act('tech-house', 'tech-05', { type: 'top' }, { version: loaded.version })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CurateError);
    expect(err).toMatchObject({ status: 409, code: 'stale' });
    expect((err as Error).message).toMatch(/reload/i);
    expect(read('tech-house')).toBe(edited);

    // After a reload the same action goes through and keeps the external edit.
    const fresh = await s.snapshot('tech-house');
    await s.act('tech-house', 'tech-05', { type: 'top' }, { version: fresh.version });
    expect(read('tech-house')).toContain('Tech One (edited elsewhere)');
    expect(ids(read('tech-house'))[0]).toBe('tech-05');
  });

  it('a write without a version still re-reads the file (nothing is overwritten)', async () => {
    const s = store();
    const edited = read('tech-house').replace('Tech Two', 'Tech Two (edited)');
    writeFileSync(file('tech-house'), edited);
    await s.act('tech-house', 'tech-03', { type: 'top' });
    expect(read('tech-house')).toContain('Tech Two (edited)');
  });

  it('refuses add-a-track with an old version too', async () => {
    const s = createCurateStore({
      tracksDir: dir,
      lookup: {
        async search() {
          return { hits: [] };
        },
        async detail(id) {
          return {
            id,
            title: 'New Song',
            isrc: 'GBKQU2380099',
            duration: 300,
            preview: 'https://cdn.example/p.mp3',
            readable: true,
            bpm: 121,
            artist: { name: 'Artist N' },
            contributors: [{ name: 'Artist N' }],
          };
        },
      },
    });
    const loaded = await s.snapshot('afro-house');
    writeFileSync(file('afro-house'), read('afro-house') + '# trailing note\n');
    await expect(s.addTrack('afro-house', 5001, { version: loaded.version })).rejects.toMatchObject(
      { status: 409, code: 'stale' },
    );
  });

  it('serialises quick reorders: each one sees the previous result', async () => {
    const s = store();
    await Promise.all(
      ['tech-04', 'tech-05', 'tech-06'].map((id) => s.act('tech-house', id, { type: 'top' })),
    );
    expect(ids(read('tech-house')).slice(0, 4)).toEqual([
      'tech-06',
      'tech-05',
      'tech-04',
      'tech-01',
    ]);
  });
});

describe('parseAction and handler: ordering', () => {
  it('accepts reorder, up, down and top', () => {
    expect(parseAction({ type: 'reorder', toRank: 3 })).toEqual({ type: 'reorder', toRank: 3 });
    expect(parseAction({ type: 'up' })).toEqual({ type: 'up' });
    expect(parseAction({ type: 'down' })).toEqual({ type: 'down' });
    expect(parseAction({ type: 'top' })).toEqual({ type: 'top' });
  });

  it.each([
    { type: 'reorder' },
    { type: 'reorder', toRank: 0 },
    { type: 'reorder', toRank: -1 },
    { type: 'reorder', toRank: 1.5 },
    { type: 'reorder', toRank: '2' },
    { type: 'reorder', toRank: 1e9 },
    { type: 'reorder', toRank: null },
    { type: 'bottom' },
  ])('rejects %j', (v) => {
    expect(() => parseAction(v)).toThrow(CurateError);
  });

  const json = { 'content-type': 'application/json', host: 'localhost:4321' };
  const post = (body: unknown) =>
    createCurateHandler(store(), { prod: false })({
      method: 'POST',
      pathname: '/api/dev/curate/tech-house',
      headers: json,
      body: JSON.stringify(body),
    } satisfies ApiRequest);

  it('POST reorder returns the new snapshot with the rank', async () => {
    const r = await post({ id: 'tech-03', action: { type: 'reorder', toRank: 1 } });
    expect(r.status).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.rank).toBe(1);
    expect(body.fromRank).toBe(3);
    expect(body.tracks[0].id).toBe('tech-03');
    expect(typeof body.version).toBe('string');
  });

  it('answers a stale write with 409 and code "stale"', async () => {
    const r = await post({
      id: 'tech-03',
      action: { type: 'up' },
      version: 'not-the-current-version',
    });
    expect(r.status).toBe(409);
    expect(JSON.parse(r.body)).toMatchObject({ code: 'stale' });
    expect(JSON.parse(r.body).error).toMatch(/reload/i);
    expect(ids(read('tech-house'))[2]).toBe('tech-03');
  });

  it('takes the current version and rejects a malformed one', async () => {
    const snap = await createCurateHandler(store(), { prod: false })({
      method: 'GET',
      pathname: '/api/dev/curate/tech-house',
      headers: json,
      body: '',
    });
    const { version } = JSON.parse(snap.body);
    expect((await post({ id: 'tech-03', action: { type: 'up' }, version })).status).toBe(200);
    expect((await post({ id: 'tech-03', action: { type: 'up' }, version: 5 })).status).toBe(400);
  });

  it('reports where a moved track landed', async () => {
    const r = await post({ id: 'tech-12', action: { type: 'move', to: 'deep-house' } });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body).moved).toEqual({
      slug: 'deep-house',
      name: 'Deep House',
      status: 'approved',
      rank: 2,
    });
  });
});
