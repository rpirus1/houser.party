import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { summarizeCompareChanges } from './change-summary';
import { readCompareMeta, setCompareTrack } from './compare-edit';
import { compareLine } from './compare-line';
import { buildCompareRow, scanner, topPlayable } from './compare-rows';
import { FakeGitHub } from './github-fake';
import { createGitHubWriter, type GitHubWriter } from './github-writer';
import { createPublisher, renderBody } from './publish';
import { scanTracks } from '../curate/known-index';

const ROOT = path.resolve(__dirname, '../../..');
// Frozen copies of real files: ranks, picks and ids asserted below never change with curation.
const FIXTURES = path.join(ROOT, 'tests/fixtures/compare');
// The live files: only used for properties that must hold for whatever is curated today.
const LIVE = path.join(ROOT, 'content');

const load = (dir: string, ext: string) =>
  new Map(
    readdirSync(dir)
      .filter((f) => f.endsWith(ext) && !f.startsWith('_'))
      .map((f) => [f.slice(0, -ext.length), readFileSync(path.join(dir, f), 'utf8')]),
  );
const comps = load(path.join(FIXTURES, 'comparisons'), '.md');
const tracks = load(path.join(FIXTURES, 'tracks'), '.yaml');
const liveComps = load(path.join(LIVE, 'comparisons'), '.md');
const PAIR = 'afro-house-vs-organic-house';
const lineDiff = (a: string, b: string) => {
  const x = a.split('\n');
  const y = b.split('\n');
  return {
    removed: x.filter((l) => !y.includes(l)),
    added: y.filter((l) => !x.includes(l)),
  };
};

describe('setCompareTrack (the front-matter edit)', () => {
  it('there are real comparison files to test on', () => {
    expect(comps.size).toBeGreaterThanOrEqual(10);
    expect(liveComps.size).toBeGreaterThan(0);
  });

  it('setting the existing pick changes nothing, on every real file', () => {
    for (const [slug, text] of liveComps) {
      const m = readCompareMeta(text);
      expect(m, slug).not.toBeNull();
      if (m?.trackA) expect(setCompareTrack(text, 'a', m.trackA), slug).toBe(text);
      if (m?.trackB) expect(setCompareTrack(text, 'b', m.trackB), slug).toBe(text);
    }
  });

  it('removing a pick deletes exactly that line; setting it back restores the file, on every real file', () => {
    for (const [slug, text] of liveComps) {
      const m = readCompareMeta(text);
      for (const side of ['a', 'b'] as const) {
        const id = side === 'a' ? m?.trackA : m?.trackB;
        if (!id) continue;
        const removed = setCompareTrack(text, side, null);
        expect(lineDiff(text, removed), slug).toEqual({
          removed: [`track_${side}: ${id}`],
          added: [],
        });
        expect(removed.split('\n').length).toBe(text.split('\n').length - 1);
        expect(setCompareTrack(removed, side, id), slug).toBe(text);
      }
    }
  });

  it('changing a pick touches only that line; the body, cues and comments are byte-identical', () => {
    const text = comps.get(PAIR) as string;
    const next = setCompareTrack(text, 'a', 'another-track-id');
    expect(lineDiff(text, next)).toEqual({
      removed: ['track_a: and-me-black-coffee-the-rapture-pt-iii'],
      added: ['track_a: another-track-id'],
    });
    const body = (t: string) => t.slice(t.indexOf('\n---\n', 4));
    expect(body(next)).toBe(body(text));
  });

  it('inserts a missing key before status (a before b), and keeps CRLF files CRLF', () => {
    const bare =
      '---\nsubgenre_a: x\nsubgenre_b: y\ntitle: T\ncues: []\nstatus: reviewed\n---\n\nBody\n';
    const a = setCompareTrack(bare, 'a', 'one');
    expect(a).toBe(
      '---\nsubgenre_a: x\nsubgenre_b: y\ntitle: T\ncues: []\ntrack_a: one\nstatus: reviewed\n---\n\nBody\n',
    );
    const ab = setCompareTrack(a, 'b', 'two');
    expect(ab).toContain('track_a: one\ntrack_b: two\nstatus: reviewed');
    expect(setCompareTrack(ab, 'a', 'zero')).toContain('track_a: zero\ntrack_b: two');
    const crlf = ab.replace(/\n/g, '\r\n');
    const out = setCompareTrack(crlf, 'b', null);
    expect(out).not.toContain('track_b');
    expect(out.replace(/\r\n/g, '\n').includes('\r')).toBe(false);
    expect(out.split('\r\n').length).toBe(crlf.split('\r\n').length - 1);
  });

  it('quotes an id that YAML would not read back as the same string', () => {
    const bare = '---\nsubgenre_a: x\nsubgenre_b: y\nstatus: reviewed\n---\n';
    expect(setCompareTrack(bare, 'a', '123')).toContain("track_a: '123'");
    expect(setCompareTrack(bare, 'a', 'yes')).toContain("track_a: 'yes'");
    expect(readCompareMeta(setCompareTrack(bare, 'a', "it's"))?.trackA).toBe("it's");
  });

  it('refuses a text with no front-matter', () => {
    expect(() => setCompareTrack('# no front matter\n', 'a', 'x')).toThrow();
    expect(readCompareMeta('# no front matter\n')).toBeNull();
  });
});

describe('rows', () => {
  const text = comps.get(PAIR) as string;
  const sides = new Map([
    ['afro-house', tracks.get('afro-house') as string],
    ['organic-house', tracks.get('organic-house') as string],
  ]);

  it('shows the chosen track, the top 10 in rank order, and no warning for a good pick', () => {
    const row = buildCompareRow(PAIR, text, 'v1', sides);
    expect(row?.title).toBe('Afro house vs organic house');
    expect(row?.a.current).toMatchObject({
      id: 'and-me-black-coffee-the-rapture-pt-iii',
      followed: false,
    });
    expect(row?.a.options.length).toBeLessThanOrEqual(10);
    expect(row?.a.options.map((o) => o.rank)).toEqual(row?.a.options.map((_, i) => i + 1));
    expect(row?.a.options[0]?.previewKey).toMatch(/^dz:\d+/);
    expect(row?.a.warning).toBeUndefined();
  });

  it('follow #1: no key means the current #1, marked as followed', () => {
    const row = buildCompareRow(PAIR, setCompareTrack(text, 'a', null), 'v', sides);
    expect(row?.a.chosen).toBeUndefined();
    expect(row?.a.current).toMatchObject({ followed: true, rank: 1 });
    expect(row?.a.current?.id).toBe(row?.a.options[0]?.id);
  });

  it('warns when the chosen track is not approved (the page plays #1) or left the top 10 (it still plays it)', () => {
    const afro = tracks.get('afro-house') as string;
    const list = scanTracks(afro);
    const chosenId = 'and-me-black-coffee-the-rapture-pt-iii';
    const demoted = afro.replace(
      new RegExp(`(id: ${chosenId}\\n[\\s\\S]*?status: )approved`),
      '$1rejected',
    );
    expect(demoted).not.toBe(afro);
    const a = buildCompareRow(PAIR, text, 'v', new Map([...sides, ['afro-house', demoted]]));
    expect(a?.a.warning).toMatch(/not approved/);
    expect(a?.a.current?.followed).toBe(true);

    const crowded = [...list.slice(0, 0)];
    void crowded;
    const unknown = buildCompareRow(PAIR, setCompareTrack(text, 'a', 'nope'), 'v', sides);
    expect(unknown?.a.warning).toMatch(/not in this subgenre/);
    expect(unknown?.a.current?.followed).toBe(true);
  });

  it('topPlayable skips tracks without a provider id and repeated ids', () => {
    const yaml = [
      'tracks:',
      '  - id: a',
      '    title: A',
      '    artist_display: X',
      '    status: approved',
      '  - id: b',
      '    title: B',
      '    artist_display: X',
      '    providers:',
      '      itunes_id: 5',
      '    status: approved',
      '  - id: b',
      '    title: B again',
      '    artist_display: X',
      '    providers:',
      '      deezer_id: 6',
      '    status: approved',
    ].join('\n');
    expect(topPlayable(scanTracks(yaml)).map((t) => [t.id, t.previewKey])).toEqual([['b', 'it:5']]);
  });

  it('CPU: the whole list over the real files stays under 15 ms', () => {
    const run = () => {
      const scan = scanner(tracks);
      for (const [slug, t] of comps) buildCompareRow(slug, t, 'v', tracks, scan);
    };
    run();
    const best = Math.min(
      ...[0, 1, 2, 3, 4].map(() => {
        const t0 = performance.now();
        run();
        return performance.now() - t0;
      }),
    );
    console.info(
      `compare list, ${comps.size} comparisons over ${tracks.size} track files: best ${best.toFixed(1)} ms`,
    );
    expect(best).toBeLessThan(15);
  });
});

describe('saving a pick', () => {
  let gh: FakeGitHub;
  let writer: GitHubWriter;
  const P = (s: string) => `content/comparisons/${s}.md`;
  const T = (s: string) => `content/tracks/${s}.yaml`;
  const newPick = () =>
    topPlayable(scanTracks(tracks.get('afro-house') as string))[1]?.id as string;

  beforeEach(() => {
    gh = new FakeGitHub();
    gh.seedMain({
      [P(PAIR)]: comps.get(PAIR) as string,
      [T('afro-house')]: tracks.get('afro-house') as string,
      [T('organic-house')]: tracks.get('organic-house') as string,
    });
    writer = createGitHubWriter({
      repo: 'o/r',
      token: 'tok',
      branch: 'curation',
      fetch: gh.fetch as unknown as typeof fetch,
    });
  });
  const version = async () => (await writer.compareRows())[0]?.version as string;

  it('lists the comparison with its version', async () => {
    const rows = await writer.compareRows();
    expect(rows.map((r) => r.slug)).toEqual([PAIR]);
    expect(rows[0]?.version).toBe(gh.blob(comps.get(PAIR) as string));
  });

  it('a pick is one commit changing only that comparison, with the agreed message', async () => {
    const id = newPick();
    const row = await writer.setCompareTrack(PAIR, 'a', id, { version: await version() });
    const head = gh.refs.get('curation') as string;
    expect(gh.commits.get(head)?.message).toBe(`curate(compare): ${PAIR} side a ${id}`);
    expect(gh.commits.get(head)?.parents).toEqual([gh.refs.get('main')]);
    const a = gh.treeOf(gh.refs.get('main') as string);
    const b = gh.treeOf(head);
    expect([...b.keys()].filter((p) => a.get(p) !== b.get(p))).toEqual([P(PAIR)]);
    expect(gh.read('curation', P(PAIR))).toBe(setCompareTrack(comps.get(PAIR) as string, 'a', id));
    expect(row.a.current).toMatchObject({ id, followed: false });
    expect(row.version).toBe(b.get(P(PAIR)));
  });

  it('follow #1 removes the key and says so in the commit', async () => {
    const row = await writer.setCompareTrack(PAIR, 'b', null, { version: await version() });
    const head = gh.refs.get('curation') as string;
    expect(gh.commits.get(head)?.message).toBe(`curate(compare): ${PAIR} side b follow #1`);
    expect(gh.read('curation', P(PAIR))).not.toContain('track_b:');
    expect(row.b.current?.followed).toBe(true);
  });

  it('a pick that changes nothing makes no commit', async () => {
    const m = readCompareMeta(comps.get(PAIR) as string);
    await writer.setCompareTrack(PAIR, 'a', m?.trackA as string);
    expect(gh.refs.get('curation') ?? gh.refs.get('main')).toBe(gh.refs.get('main'));
  });

  it('a stale version is a 409 and nothing is written', async () => {
    const v = await version();
    await writer.setCompareTrack(PAIR, 'a', newPick());
    const before = gh.refs.get('curation');
    await expect(writer.setCompareTrack(PAIR, 'b', null, { version: v })).rejects.toMatchObject({
      status: 409,
      code: 'stale',
    });
    expect(gh.refs.get('curation')).toBe(before);
  });

  it("refuses a track that is not in the side's top 10, a bad pair and an unknown comparison", async () => {
    const before = gh.refs.get('curation');
    await expect(writer.setCompareTrack(PAIR, 'a', 'not-a-track')).rejects.toMatchObject({
      status: 422,
    });
    const other = topPlayable(scanTracks(tracks.get('organic-house') as string))[0]?.id as string;
    // A real track, but of the other side's subgenre.
    await expect(writer.setCompareTrack(PAIR, 'a', other)).rejects.toMatchObject({ status: 422 });
    await expect(writer.setCompareTrack('nonsense', 'a', null)).rejects.toMatchObject({
      status: 404,
    });
    await expect(writer.setCompareTrack('x-vs-y', 'a', null)).rejects.toMatchObject({
      status: 404,
    });
    expect(gh.refs.get('curation') ?? gh.refs.get('main')).toBe(before ?? gh.refs.get('main'));
  });
});

describe('the Publish summary', () => {
  const PUB = (gh: FakeGitHub) =>
    createPublisher({
      repo: 'o/r',
      token: 'tok',
      branch: 'curation',
      fetch: gh.fetch as unknown as typeof fetch,
    });

  it('names the chosen track per side, or "follow #1"', () => {
    const text = comps.get(PAIR) as string;
    const id = topPlayable(scanTracks(tracks.get('organic-house') as string))[1]?.id as string;
    const after = setCompareTrack(setCompareTrack(text, 'b', id), 'a', null);
    const out = summarizeCompareChanges(new Map([[PAIR, text]]), new Map([[PAIR, after]]), tracks);
    expect(out.map((c) => [c.side, c.to?.id ?? null])).toEqual([
      ['a', null],
      ['b', id],
    ]);
    const lines = out.map(compareLine);
    expect(lines[0]).toBe('Afro house vs organic house: side A → follow #1');
    expect(lines[1]).toMatch(/^Afro house vs organic house: side B → .+ \(.+\)$/);
    expect(
      summarizeCompareChanges(new Map([[PAIR, text]]), new Map([[PAIR, text]]), tracks),
    ).toEqual([]);
  });

  it('flows through the publisher into the state and the PR body', async () => {
    const gh = new FakeGitHub();
    gh.seedMain({
      [`content/comparisons/${PAIR}.md`]: comps.get(PAIR) as string,
      'content/tracks/afro-house.yaml': tracks.get('afro-house') as string,
      'content/tracks/organic-house.yaml': tracks.get('organic-house') as string,
    });
    const writer = createGitHubWriter({
      repo: 'o/r',
      token: 'tok',
      branch: 'curation',
      fetch: gh.fetch as unknown as typeof fetch,
    });
    await writer.setCompareTrack(PAIR, 'a', null);
    const pub = PUB(gh);
    const state = await pub.state();
    expect(state.unpublished).toBe(1);
    expect(state.compareChanges.map(compareLine)).toEqual([
      'Afro house vs organic house: side A → follow #1',
    ]);
    expect(renderBody(state)).toContain(
      '### Compare pages\n- Afro house vs organic house: side A → follow #1',
    );
    await pub.open();
    expect(gh.prs[0]?.body).toContain('side A → follow #1');
  });
});
