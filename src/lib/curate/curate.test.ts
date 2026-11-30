import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCurateHandler, parseAction, type ApiRequest } from './handler';
import { CurateError, createCurateStore } from './store';
import { openTrackDoc, renderDoc } from './yaml-edit';

const FIXTURES = path.resolve(__dirname, '../../../tests/fixtures/curate');
const CONTENT_TRACKS = path.resolve(__dirname, '../../../content/tracks');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'houser-curate-'));
  cpSync(FIXTURES, dir, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = (slug: string) => readFileSync(path.join(dir, `${slug}.yaml`), 'utf8');
const store = () => createCurateStore({ tracksDir: dir });

const ids = (text: string) => [...text.matchAll(/^ {2}- id: (.+)$/gm)].map((m) => m[1]);

/** Lines that differ, ignoring the common head and tail (enough for "a minimal diff" checks). */
function changedLines(before: string, after: string) {
  const a = before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++;
  }
  return {
    removed: a.slice(head, a.length - tail),
    added: b.slice(head, b.length - tail),
  };
}

describe('yaml-edit round trip', () => {
  it('re-serialising every real track file changes nothing', () => {
    for (const f of readdirSync(CONTENT_TRACKS).filter((n) => n.endsWith('.yaml'))) {
      const text = readFileSync(path.join(CONTENT_TRACKS, f), 'utf8');
      expect(renderDoc(openTrackDoc(text), text), f).toBe(text);
    }
  });
});

describe('store.act: minimal diffs', () => {
  it('approve changes the status line and adds one curator label', async () => {
    const before = read('deep-house');
    const snap = await store().act('deep-house', 'alpha-one', { type: 'approve', confidence: 0.9 });
    const after = read('deep-house');

    expect(changedLines(before, after)).toEqual({
      removed: ['    labels: []', '    status: candidate'],
      added: [
        '    labels:',
        '      - subgenre: deep-house',
        '        confidence: 0.9',
        '        source: curator',
        '    status: approved',
      ],
    });
    expect(after).toContain('# a hand-written comment between entries');
    expect(snap.summary).toMatchObject({ approved: 2, eligible: 2, candidate: 2, rejected: 1 });
  });

  it('keeps the order of tracks and the file header', async () => {
    await store().act('deep-house', 'beta-two', { type: 'reject' });
    // Rejected entries sit last; the others keep their order.
    expect(ids(read('deep-house'))).toEqual([
      'delta-four',
      'alpha-one',
      'gamma-three',
      'beta-two',
      'epsilon-five',
    ]);
    expect(read('deep-house').startsWith('# Reference tracks for this subgenre.')).toBe(true);
  });

  it('reject is a one-line diff', async () => {
    const before = read('deep-house');
    await store().act('deep-house', 'gamma-three', { type: 'reject' });
    expect(changedLines(before, read('deep-house'))).toEqual({
      removed: ['    status: candidate'],
      added: ['    status: rejected'],
    });
  });

  it('approve then reset restores the original file byte for byte (first to hear)', async () => {
    const before = read('deep-house');
    const s = store();
    await s.act('deep-house', 'alpha-one', { type: 'approve' });
    await s.act('deep-house', 'alpha-one', { type: 'reset' });
    expect(read('deep-house')).toBe(before);
  });

  it('reset puts the track back among the candidates, first in line', async () => {
    const s = store();
    await s.act('deep-house', 'gamma-three', { type: 'approve' });
    const snap = await s.act('deep-house', 'gamma-three', { type: 'reset' });
    expect(snap.tracks.map((t) => t.id)).toEqual([
      'delta-four',
      'gamma-three',
      'alpha-one',
      'beta-two',
      'epsilon-five',
    ]);
    expect(snap.tracks[1]).toMatchObject({ status: 'candidate', labels: [] });
  });

  it('approving an already-curated track updates its confidence in place', async () => {
    const before = read('deep-house');
    await store().act('deep-house', 'delta-four', { type: 'approve', confidence: 0.95 });
    expect(changedLines(before, read('deep-house'))).toEqual({
      removed: ['        confidence: 0.85'],
      added: ['        confidence: 0.95'],
    });
  });

  it('notes: replace, add and remove', async () => {
    const before = read('deep-house');
    const s = store();
    await s.act('deep-house', 'gamma-three', { type: 'note', notes: 'great breakdown' });
    expect(read('deep-house')).toContain('    notes: great breakdown');
    await s.act('deep-house', 'alpha-one', { type: 'note', notes: 'says: hello' });
    expect(read('deep-house')).toContain("    notes: 'says: hello'");
    await s.act('deep-house', 'gamma-three', { type: 'note', notes: '' });
    await s.act('deep-house', 'alpha-one', { type: 'note', notes: 'Anchor artist: Artist A' });
    expect(changedLines(before, read('deep-house'))).toEqual({
      removed: [],
      added: [],
    });
  });

  it('keeps CRLF line endings', async () => {
    const crlf = read('deep-house').replace(/\n/g, '\r\n');
    writeFileSync(path.join(dir, 'deep-house.yaml'), crlf);
    await store().act('deep-house', 'gamma-three', { type: 'reject' });
    const after = read('deep-house');
    expect(after.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(after.split('\r\n').length).toBe(crlf.split('\r\n').length);
  });
});

describe('store.act: move', () => {
  it('moves the track to the other file as a candidate with a curator label for it', async () => {
    const s = store();
    const snap = await s.act('deep-house', 'alpha-one', { type: 'move', to: 'afro-house' });
    expect(snap.tracks.map((t) => t.id)).not.toContain('alpha-one');
    expect(read('deep-house')).not.toContain('alpha-one');
    expect(read('deep-house')).toContain('# a hand-written comment between entries');

    const target = await s.snapshot('afro-house');
    expect(target.tracks.map((t) => t.id)).toEqual(['zeta-six', 'alpha-one']);
    expect(target.tracks[1]).toMatchObject({
      status: 'candidate',
      bpm: 119.5,
      notes: 'Anchor artist: Artist A',
      labels: [{ subgenre: 'afro-house', confidence: 0.9, source: 'curator' }],
    });
  });

  it('refuses unknown targets and the same subgenre', async () => {
    const s = store();
    await expect(
      s.act('deep-house', 'alpha-one', { type: 'move', to: 'nope' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      s.act('deep-house', 'alpha-one', { type: 'move', to: 'deep-house' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('refuses when the target already has that id', async () => {
    const afro = read('afro-house').replace('zeta-six', 'alpha-one');
    writeFileSync(path.join(dir, 'afro-house.yaml'), afro);
    await expect(
      store().act('deep-house', 'alpha-one', { type: 'move', to: 'afro-house' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(read('deep-house')).toContain('alpha-one');
  });
});

describe('store reads', () => {
  it('lists subgenres with summaries and names', async () => {
    const list = await store().overview();
    // `_parked-house.yaml` (a parked subgenre) is ignored.
    expect(list.map((s) => s.slug)).toEqual(['afro-house', 'deep-house', 'tech-house']);
    expect(list[1]).toMatchObject({
      name: 'Deep House',
      summary: { candidate: 3, approved: 1, rejected: 1, eligible: 1, target: 10 },
    });
  });

  it('reads display names from content/subgenres when given', async () => {
    const contentDir = path.resolve(__dirname, '../../../content');
    const real = createCurateStore({ tracksDir: dir, contentDir });
    expect((await real.snapshot('afro-house')).name).toBe('Afro House');
  });

  it('serialises quick successive edits', async () => {
    const s = store();
    await Promise.all(
      ['alpha-one', 'beta-two', 'gamma-three'].map((id) =>
        s.act('deep-house', id, { type: 'approve' }),
      ),
    );
    expect((await s.snapshot('deep-house')).summary.approved).toBe(4);
  });

  it('404s for unknown slugs, path tricks and unknown tracks', async () => {
    const s = store();
    await expect(s.snapshot('nope')).rejects.toBeInstanceOf(CurateError);
    await expect(s.snapshot('../secret')).rejects.toMatchObject({ status: 404 });
    await expect(s.act('deep-house', 'nope', { type: 'reject' })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('parseAction', () => {
  it('accepts the five actions', () => {
    expect(parseAction({ type: 'approve' })).toEqual({ type: 'approve' });
    expect(parseAction({ type: 'approve', confidence: 0.8 })).toEqual({
      type: 'approve',
      confidence: 0.8,
    });
    expect(parseAction({ type: 'reject' })).toEqual({ type: 'reject' });
    expect(parseAction({ type: 'reset' })).toEqual({ type: 'reset' });
    expect(parseAction({ type: 'note', notes: 'a\nb  c' })).toEqual({
      type: 'note',
      notes: 'a b c',
    });
    expect(parseAction({ type: 'move', to: 'tech-house' })).toEqual({
      type: 'move',
      to: 'tech-house',
    });
  });

  it.each([
    null,
    'approve',
    {},
    { type: 'delete' },
    { type: 'approve', confidence: 2 },
    { type: 'approve', confidence: '0.9' },
    { type: 'note', notes: 5 },
    { type: 'note', notes: 'x'.repeat(501) },
    { type: 'move', to: '../x' },
    { type: 'move' },
  ])('rejects %j', (v) => {
    expect(() => parseAction(v)).toThrow(CurateError);
  });
});

describe('handler', () => {
  const json = { 'content-type': 'application/json', host: 'localhost:4321' };
  const call = (over: Partial<ApiRequest>, prod = false) =>
    createCurateHandler(store(), { prod })({
      method: 'GET',
      pathname: '/api/dev/curate',
      headers: json,
      body: '',
      ...over,
    });
  const post = (body: unknown, headers: Record<string, string> = json) =>
    call({
      method: 'POST',
      pathname: '/api/dev/curate/deep-house',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('answers 404 for everything when built for production', async () => {
    for (const method of ['GET', 'POST']) {
      for (const pathname of ['/api/dev/curate', '/api/dev/curate/deep-house']) {
        const r = await call({ method, pathname, body: '{}' }, true);
        expect(r.status).toBe(404);
      }
    }
    expect(read('deep-house')).toContain('status: candidate');
  });

  it('serves the overview and a snapshot with no-store', async () => {
    const o = await call({});
    expect(o.status).toBe(200);
    expect(o.headers['Cache-Control']).toBe('no-store');
    expect(JSON.parse(o.body).target).toBe(10);
    const s = await call({ pathname: '/api/dev/curate/deep-house/' });
    expect(JSON.parse(s.body).tracks).toHaveLength(5);
  });

  it('ignores other paths and methods', async () => {
    expect((await call({ pathname: '/api/dev/other' })).status).toBe(404);
    expect((await call({ method: 'DELETE', pathname: '/api/dev/curate/deep-house' })).status).toBe(
      405,
    );
    expect((await call({ method: 'POST' })).status).toBe(405);
  });

  it('applies a POST and returns the new snapshot', async () => {
    const r = await post({ id: 'alpha-one', action: { type: 'approve', confidence: 0.9 } });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body).summary.approved).toBe(2);
  });

  it('refuses cross-origin, non-JSON and malformed writes without touching the file', async () => {
    const before = read('deep-house');
    const ok = { id: 'alpha-one', action: { type: 'approve' } };
    expect((await post(ok, { ...json, origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(ok, { host: 'localhost:4321', 'content-type': 'text/plain' })).status).toBe(
      415,
    );
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ action: { type: 'reject' } })).status).toBe(400);
    expect((await post({ id: 'alpha-one', action: { type: 'nuke' } })).status).toBe(400);
    expect((await post({ id: 'missing', action: { type: 'reject' } })).status).toBe(404);
    expect(read('deep-house')).toBe(before);
  });

  it('accepts a same-origin Origin header', async () => {
    const r = await post(
      { id: 'alpha-one', action: { type: 'reject' } },
      { ...json, origin: 'http://localhost:4321' },
    );
    expect(r.status).toBe(200);
  });

  it('reports a broken YAML file as 500 instead of crashing', async () => {
    writeFileSync(path.join(dir, 'deep-house.yaml'), 'tracks: [oops\n');
    const r = await call({ pathname: '/api/dev/curate/deep-house' });
    expect(r.status).toBe(500);
  });
});
