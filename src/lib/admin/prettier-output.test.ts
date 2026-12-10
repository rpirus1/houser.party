/**
 * Everything the admin writes is committed to `curation` and merged by Publish, and CI runs
 * `prettier --check .` on it (found live: a flow-style `_sources.yaml` failed a publish PR). So
 * every kind of file an edit produces must already be what Prettier would write. Prettier is a
 * devDependency, used here only, never in the Worker.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { check, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import type { CurateAction } from '../../core/curate';
import { editAct, editAdd } from '../curate/edit';
import { YAML_OPTIONS } from '../curate/yaml-edit';
import { addSource, removeSource } from '../curate/sources';
import { setCompareTrack } from './compare-edit';

const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

/** Fails with Prettier's own output so the difference is visible. */
async function expectFormatted(text: string, file: string) {
  const options = {
    ...(await resolveConfig(path.join(ROOT, file))),
    filepath: path.join(ROOT, file),
  };
  const ok = await check(text, options);
  if (!ok) {
    const { format } = await import('prettier');
    expect(text, `${file} is not what Prettier writes`).toBe(await format(text, options));
  }
  expect(ok, file).toBe(true);
  // And the yaml library must leave it alone too (curate.test.ts: "re-serialising every real track
  // file changes nothing"): no form may pass one check and fail the other.
  if (file.endsWith('.yaml')) {
    expect(parseDocument(text).toString(YAML_OPTIONS), `${file} does not round-trip`).toBe(text);
  }
}

const DEEP = read('tests/fixtures/curate/deep-house.yaml');
const TECH = read('tests/fixtures/curate/tech-house.yaml');
const files = new Map([
  ['deep-house', DEEP],
  ['tech-house', TECH],
]);
const reader = async (slug: string) => files.get(slug) as string;

describe('the starting files are themselves formatted (so a failure below is the edit)', () => {
  it('track fixtures', async () => {
    await expectFormatted(DEEP, 'content/tracks/deep-house.yaml');
    await expectFormatted(TECH, 'content/tracks/tech-house.yaml');
  });
});

describe('track files after each curation action', () => {
  const actions: [string, string, CurateAction][] = [
    ['approve', 'alpha-one', { type: 'approve', confidence: 0.8 }],
    ['reject', 'beta-two', { type: 'reject' }],
    ['reset', 'epsilon-five', { type: 'reset' }],
    [
      'note',
      'gamma-three',
      { type: 'note', notes: 'Heard at 2 am: "peak" time, colon: yes #hash' },
    ],
    ['note with several lines', 'gamma-three', { type: 'note', notes: 'one\ntwo' }],
    ['move', 'alpha-one', { type: 'move', to: 'tech-house' }],
  ];
  it.each(actions)('%s', async (_name, id, action) => {
    const edit = await editAct(reader, 'deep-house', id, action);
    expect(edit.changes.length).toBeGreaterThan(0);
    for (const c of edit.changes) await expectFormatted(c.next, `content/tracks/${c.slug}.yaml`);
  });

  it('a chain: approve two, rank, note, reject, move', async () => {
    const cur = new Map(files);
    const run = async (id: string, action: CurateAction) => {
      const e = await editAct(async (s) => cur.get(s) as string, 'deep-house', id, action);
      for (const c of e.changes) cur.set(c.slug, c.next);
    };
    await run('alpha-one', { type: 'approve' });
    await run('beta-two', { type: 'approve' });
    await run('beta-two', { type: 'up' });
    await run('alpha-one', { type: 'top' });
    await run('alpha-one', { type: 'reorder', toRank: 2 });
    await run('gamma-three', { type: 'note', notes: 'later' });
    await run('epsilon-five', { type: 'reset' });
    await run('gamma-three', { type: 'move', to: 'tech-house' });
    for (const [slug, text] of cur) await expectFormatted(text, `content/tracks/${slug}.yaml`);
  });

  it('add a track', async () => {
    const { change } = editAdd(
      files,
      'deep-house',
      {
        id: 987654,
        title: 'A "Quoted": Title #1',
        isrc: 'GBAYE0000001',
        duration: 300,
        preview: 'https://cdn.example/p.mp3',
        readable: true,
        bpm: 122,
        artist: { name: 'New Artist' },
      },
      { approve: true },
    );
    await expectFormatted(change.next, 'content/tracks/deep-house.yaml');
  });
});

describe('compare front-matter after setting and removing a pick', () => {
  const COMP = read('tests/fixtures/compare/comparisons/afro-house-vs-organic-house.md');
  it('set, change, follow #1 and set again', async () => {
    await expectFormatted(COMP, 'content/comparisons/afro-house-vs-organic-house.md');
    const set = setCompareTrack(COMP, 'a', 'some-track-id');
    const other = setCompareTrack(set, 'b', 'yes'); // an id YAML would read as a boolean: quoted
    const none = setCompareTrack(setCompareTrack(other, 'a', null), 'b', null);
    const again = setCompareTrack(none, 'a', '123');
    for (const t of [set, other, none, again]) {
      await expectFormatted(t, 'content/comparisons/afro-house-vs-organic-house.md');
    }
  });
});

describe('_sources.yaml', () => {
  const OLD_FLOW = `# Where "Find candidates" looks besides the anchor artists (P-01d). Edited from the admin panel.
# <subgenre>: { deezer_playlists: [{ id, title }] }. A \`_\` file: ignored by the track lists.
{ nu-disco: { deezer_playlists: [ { id: 4039565522, title: Nu Disco by Satin Jackets } ] } }
`;
  const F = 'content/tracks/_sources.yaml';
  const pl = (id: number, title: string) => ({ kind: 'playlist' as const, id, title });
  const al = (id: number, title: string) => ({ kind: 'album' as const, id, title });

  it('starting from nothing: add, add more, remove', async () => {
    const one = addSource(undefined, 'nu-disco', pl(4039565522, 'Nu Disco by Satin Jackets'));
    expect(one).toContain(
      'nu-disco:\n  deezer_playlists:\n    - id: 4039565522\n      title: Nu Disco by Satin Jackets\n',
    );
    const two = addSource(one, 'nu-disco', al(660780761, 'The Best of Jackin House'));
    const three = addSource(two, 'deep-house', pl(11, 'Title: with colon, and "quotes" # hash'));
    const four = addSource(three, 'nu-disco', pl(12, "It's a title"));
    for (const t of [one, two, three, four]) await expectFormatted(t, F);
    for (const t of [
      removeSource(four, 'nu-disco', 'playlist', 12),
      removeSource(four, 'nu-disco', 'album', 660780761),
      removeSource(four, 'deep-house', 'playlist', 11),
      removeSource(removeSource(one, 'nu-disco', 'playlist', 4039565522), 'x', 'album', 1),
    ]) {
      await expectFormatted(t, F);
    }
  });

  it('starting from the old flow file: the next add or remove rewrites it as block', async () => {
    const added = addSource(OLD_FLOW, 'nu-disco', al(660780761, 'The Best of Jackin House'));
    const other = addSource(OLD_FLOW, 'deep-house', pl(5, 'Deep'));
    const removed = removeSource(
      addSource(OLD_FLOW, 'nu-disco', al(1, 'A')),
      'nu-disco',
      'album',
      1,
    );
    for (const t of [added, other, removed]) {
      await expectFormatted(t, F);
      const code = t
        .split('\n')
        .filter((l) => !l.startsWith('#'))
        .join('\n');
      expect(code).not.toMatch(/[{[]/); // no flow collections left
      expect(t).toContain('# Where "Find candidates" looks'); // the comments stay
    }
    expect(added).toContain('- id: 4039565522\n      title: Nu Disco by Satin Jackets');
  });
});
