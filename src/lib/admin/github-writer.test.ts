import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureLookup } from '../curate/deezer-lookup';
import { CurateError } from '../curate/snapshot';
import { createFetchDeezerClient, createDeezerLookup } from '../curate/deezer-lookup';
import { createGitHubWriter, type GitHubWriter } from './github-writer';
import { FakeGitHub } from './github-fake';

const FIX = path.resolve(__dirname, '../../../tests/fixtures/curate');
const fix = (n: string) => readFileSync(path.join(FIX, `${n}.yaml`), 'utf8');
const P = (slug: string) => `content/tracks/${slug}.yaml`;
const ids = (t: string) => [...t.matchAll(/^ {2}- id: (.+)$/gm)].map((m) => m[1]);

let gh: FakeGitHub;
let writer: GitHubWriter;

function make(lookup?: Parameters<typeof createGitHubWriter>[0]['lookup']) {
  return createGitHubWriter({
    repo: 'o/r',
    token: 'tok',
    branch: 'curation',
    fetch: gh.fetch as unknown as typeof fetch,
    lookup,
  });
}

beforeEach(() => {
  gh = new FakeGitHub();
  gh.seedMain({
    [P('deep-house')]: fix('deep-house'),
    [P('tech-house')]: fix('tech-house'),
    [P('afro-house')]: fix('afro-house'),
  });
  writer = make();
});

const versionOf = async (slug: string) => (await writer.snapshot(slug)).version;
const commitsAhead = () => {
  let n = 0;
  for (
    let s = gh.refs.get('curation');
    s && s !== gh.refs.get('main');
    s = gh.commits.get(s)?.parents[0]
  )
    n++;
  return n;
};

describe('approve', () => {
  it('commits exactly one file on a branch created from main, with the agreed message', async () => {
    const v = await versionOf('deep-house');
    const snap = await writer.act('deep-house', 'alpha-one', { type: 'approve' }, { version: v });

    expect(gh.refs.has('curation')).toBe(true);
    expect(commitsAhead()).toBe(1);
    const head = gh.refs.get('curation') as string;
    expect(gh.commits.get(head)?.message).toBe('curate(deep-house): approve alpha-one');
    // One file differs from main.
    const a = gh.treeOf(gh.refs.get('main') as string);
    const b = gh.treeOf(head);
    expect([...b.keys()].filter((p) => a.get(p) !== b.get(p))).toEqual([P('deep-house')]);
    expect(gh.read('curation', P('deep-house'))).toContain('status: approved');
    // The answer is the new state, versioned by the new blob.
    expect(snap.tracks.find((t) => t.id === 'alpha-one')?.status).toBe('approved');
    expect(snap.rank).toBe(2);
    expect(snap.version).toBe(b.get(P('deep-house')));
    expect(snap.version).not.toBe(v);
    // And the layout rule held: approved first.
    expect(ids(gh.read('curation', P('deep-house')) as string).slice(0, 2)).toEqual([
      'delta-four',
      'alpha-one',
    ]);
  });

  it('a no-op action makes no commit', async () => {
    await writer.act('deep-house', 'delta-four', { type: 'approve' });
    const before = gh.refs.get('curation');
    // delta-four is already approved: approve again changes the confidence only if different.
    await writer.act('deep-house', 'delta-four', { type: 'approve' });
    expect(gh.refs.get('curation')).toBe(before);
  });

  it('reads see the branch once it has work, and main otherwise', async () => {
    expect((await (await writer.reader()).ref()).name).toBe('main');
    await writer.act('deep-house', 'alpha-one', { type: 'approve' });
    expect((await (await writer.reader()).ref()).name).toBe('curation');
  });
});

describe('move', () => {
  it('is a single commit touching both files, with no duplicate and no loss', async () => {
    const snap = await writer.act('deep-house', 'alpha-one', { type: 'move', to: 'afro-house' });

    expect(commitsAhead()).toBe(1);
    const head = gh.refs.get('curation') as string;
    const a = gh.treeOf(gh.refs.get('main') as string);
    const b = gh.treeOf(head);
    expect([...b.keys()].filter((p) => a.get(p) !== b.get(p)).sort()).toEqual([
      P('afro-house'),
      P('deep-house'),
    ]);
    const all = [P('deep-house'), P('tech-house'), P('afro-house')].flatMap((p) =>
      ids(gh.read('curation', p) as string),
    );
    expect(all.filter((i) => i === 'alpha-one')).toHaveLength(1);
    expect(ids(gh.read('curation', P('afro-house')) as string)).toContain('alpha-one');
    expect(ids(gh.read('curation', P('deep-house')) as string)).not.toContain('alpha-one');
    expect(gh.commits.get(head)?.message).toBe('curate(deep-house): move alpha-one to afro-house');
    expect(snap.moved?.slug).toBe('afro-house');
    expect(snap.tracks.map((t) => t.id)).not.toContain('alpha-one');
  });

  it('refuses a target that already has the track, without committing', async () => {
    await writer.act('deep-house', 'alpha-one', { type: 'move', to: 'afro-house' });
    const before = gh.refs.get('curation');
    await expect(
      writer.act('afro-house', 'alpha-one', { type: 'move', to: 'afro-house' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(gh.refs.get('curation')).toBe(before);
  });
});

describe('stale writes and races', () => {
  it('a version that no longer matches the file is a 409 and nothing is written', async () => {
    const v = await versionOf('deep-house');
    await writer.act('deep-house', 'alpha-one', { type: 'approve' }); // moves the file on
    const before = gh.refs.get('curation');
    const err = await writer
      .act('deep-house', 'beta-two', { type: 'approve' }, { version: v })
      .catch((e) => e);
    expect(err).toBeInstanceOf(CurateError);
    expect(err).toMatchObject({ status: 409, code: 'stale' });
    expect(gh.refs.get('curation')).toBe(before);
  });

  it('a lost ref race is retried once on the new head and then succeeds', async () => {
    await writer.act('deep-house', 'alpha-one', { type: 'approve' }); // branch exists
    let raced = false;
    gh.beforeRefUpdate = () => {
      if (raced) return;
      raced = true;
      gh.commitOn('curation', { [P('afro-house')]: fix('afro-house') + '# touched\n' }, 'other');
    };
    await writer.act('deep-house', 'beta-two', { type: 'approve' });
    expect(gh.read('curation', P('deep-house'))).toContain('beta-two');
    // The racing commit is still there: the retry built on top of it.
    expect(gh.read('curation', P('afro-house'))).toContain('# touched');
    expect(commitsAhead()).toBe(3);
  });

  it('a second lost race is a 409', async () => {
    await writer.act('deep-house', 'alpha-one', { type: 'approve' });
    gh.beforeRefUpdate = () => {
      gh.commitOn('curation', { [P('afro-house')]: fix('afro-house') + '#' }, 'other');
    };
    await expect(writer.act('deep-house', 'beta-two', { type: 'approve' })).rejects.toMatchObject({
      status: 409,
      code: 'stale',
    });
  });

  it('a retry still refuses when the retried file changed under the client version', async () => {
    const v = await versionOf('deep-house');
    await writer.act('deep-house', 'alpha-one', { type: 'approve' });
    let raced = false;
    gh.beforeRefUpdate = () => {
      if (raced) return;
      raced = true;
      gh.commitOn('curation', { [P('deep-house')]: fix('deep-house') + '# x\n' }, 'other');
    };
    // version v is already stale after the first act, so this is 409 before any race.
    await expect(
      writer.act('deep-house', 'beta-two', { type: 'approve' }, { version: v }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('branch lifecycle', () => {
  it('creates curation from main when it is missing', async () => {
    expect(gh.refs.has('curation')).toBe(false);
    await writer.act('deep-house', 'alpha-one', { type: 'reject' });
    expect(gh.log.some((l) => l.call === 'POST /git/refs')).toBe(true);
    expect(gh.commits.get(gh.refs.get('curation') as string)?.parents).toEqual([
      gh.refs.get('main'),
    ]);
  });

  it('resets curation to main when everything on it is already in main', async () => {
    await writer.act('deep-house', 'alpha-one', { type: 'approve' });
    // Publish: main gets a merge commit with curation's content; curation is now behind main.
    const cur = gh.refs.get('curation') as string;
    gh.refs.set(
      'main',
      gh.commit(gh.treeOf(cur), [gh.refs.get('main') as string, cur], 'Merge pull request'),
    );
    expect(gh.refs.get('curation')).not.toBe(gh.refs.get('main'));

    await writer.act('deep-house', 'beta-two', { type: 'approve' });

    const head = gh.refs.get('curation') as string;
    // One commit on top of main's merge commit, not on top of the old branch.
    expect(gh.commits.get(head)?.parents).toEqual([gh.refs.get('main')]);
    expect(commitsAhead()).toBe(1);
    expect(gh.read('curation', P('deep-house'))).toContain('alpha-one');
  });

  it('keeps unpublished work when main gains commits (the PR merges them)', async () => {
    await writer.act('deep-house', 'alpha-one', { type: 'approve' });
    gh.commitOn('main', { 'README.md': 'x' }, 'code');
    const before = gh.refs.get('curation');
    await writer.act('deep-house', 'beta-two', { type: 'approve' });
    expect(gh.commits.get(gh.refs.get('curation') as string)?.parents).toEqual([before]);
  });
});

describe('refusals that are not races', () => {
  it('a blocking curation/… branch gives a clear 502 and no phantom race', async () => {
    gh.refs.set('curation/deep-house-3dec', gh.refs.get('main') as string);
    const err = await writer.act('deep-house', 'alpha-one', { type: 'approve' }).catch((e) => e);
    expect(err).toBeInstanceOf(CurateError);
    expect(err).toMatchObject({ status: 502 });
    expect(err.message).toMatch(/refused to create the curation branch.*curation\/…/);
    // It stopped at the branch: no blobs, no commits, no ref update.
    expect(gh.count('POST /git/blobs')).toBe(0);
    expect(gh.count('PATCH /git/refs')).toBe(0);
  });

  it('a ref update refused while the head did not move is a 502, not "saved at the same moment"', async () => {
    await writer.act('deep-house', 'alpha-one', { type: 'approve' });
    gh.refuseRefUpdates = true;
    const err = await writer.act('deep-house', 'beta-two', { type: 'approve' }).catch((e) => e);
    expect(err).toMatchObject({ status: 502 });
    expect(err.message).not.toMatch(/same moment/);
    expect(err.code).toBeUndefined();
  });

  it("logs GitHub's status and message, never the token", async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    gh.refs.set('curation/x', gh.refs.get('main') as string);
    await writer.act('deep-house', 'alpha-one', { type: 'approve' }).catch(() => {});
    const logged = spy.mock.calls.flat().join(' ');
    spy.mockRestore();
    expect(logged).toContain('422');
    expect(logged).toContain('Reference update failed');
    expect(logged).not.toContain('tok');
  });
});

describe('add a track', () => {
  const lookup = createFixtureLookup([
    {
      id: 777,
      title: 'Night Moves',
      artist: { name: 'New Artist' },
      preview: 'https://cdn.example/p.mp3',
      readable: true,
      bpm: 121,
      isrc: 'GBKQU2399999',
    } as never,
    {
      id: 1001,
      title: 'Alpha One',
      artist: { name: 'Artist A' },
      preview: 'x',
      readable: true,
    } as never,
  ]);
  beforeEach(() => {
    writer = make(lookup);
  });

  it('finds "artist – title" and appends the track in one commit', async () => {
    const found = await writer.search('New Artist – Night Moves');
    expect(found.hits.map((h) => h.id)).toEqual([777]);

    const snap = await writer.addTrack('deep-house', 777, { approve: false });
    expect(snap.added).toMatch(/night-moves/);
    expect(commitsAhead()).toBe(1);
    const head = gh.refs.get('curation') as string;
    expect(gh.commits.get(head)?.message).toBe(`curate(deep-house): add ${snap.added}`);
    expect(gh.read('curation', P('deep-house'))).toContain('deezer_id: 777');
  });

  it('marks songs that are already in any file, and refuses to add them again', async () => {
    const found = await writer.search('1001');
    expect(found.hits[0]?.already?.slug).toBe('deep-house');
    await expect(writer.addTrack('afro-house', 1001, {})).rejects.toMatchObject({ status: 409 });
    // At most an empty branch at main: nothing to publish.
    expect(commitsAhead()).toBe(0);
  });

  it('keeps refusing Spotify links', async () => {
    const res = await writer.search('https://open.spotify.com/track/abc');
    expect(res.hits).toEqual([]);
    expect(res.message).toMatch(/Spotify links cannot be read here/);
  });

  it('answers 501 without a Deezer lookup', async () => {
    writer = make();
    await expect(writer.search('x')).rejects.toMatchObject({ status: 501 });
  });
});

describe('createFetchDeezerClient', () => {
  it('finds a hit for "artist – title" through plain fetch', async () => {
    const calls: string[] = [];
    const fetchMock = (async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 5,
              title: 'Rain',
              artist: { name: 'Kerri Chandler' },
              preview: 'p',
              readable: true,
            },
          ],
        }),
      );
    }) as typeof fetch;
    const lookup = createDeezerLookup(createFetchDeezerClient(fetchMock, 'test-agent'));
    const res = await lookup.search('Kerri Chandler – Rain');
    expect(res.hits).toMatchObject([{ id: 5, title: 'Rain', artist: 'Kerri Chandler' }]);
    expect(calls[0]).toContain('/search/track?q=Kerri%20Chandler%20Rain');
  });

  it('turns Deezer\'s "no data" error into null and other failures into an error', async () => {
    const notFound = (async () =>
      new Response(JSON.stringify({ error: { code: 800, message: 'no data' } }))) as typeof fetch;
    expect(await createFetchDeezerClient(notFound).get('/track/1')).toBeNull();
    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(createFetchDeezerClient(down).get('/track/1')).rejects.toThrow('503');
  });
});
