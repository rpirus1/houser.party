import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAccessKeyCache } from './access';
import { MAX_LIST_LINES } from '../curate/find-result';
import { createCandidates, unzipSingleFile, validateStart } from './candidates';
import { FakeGitHub } from './github-fake';
import { handleAdminRequest, type AdminEnv } from './handler';
import { certsResponse, makeKey, sign, type TestKey } from './test-support';

const TEAM = 'houser.cloudflareaccess.com';
const AUD = 'aud-1';
const NOW = 1_800_000_000;
const YAML = readFileSync(
  path.resolve(__dirname, '../../../tests/fixtures/curate/deep-house.yaml'),
  'utf8',
);
const SOURCES = 'content/tracks/_sources.yaml';
const ENV: AdminEnv = {
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUD,
  ADMIN_EMAILS: 'ruslan@example.com',
  GITHUB_REPO: 'o/r',
  CURATION_BRANCH: 'curation',
  GITHUB_TOKEN: 'tok',
};
const HOST = 'https://houser.party';

/** A one-file zip the way upload-artifact writes it: sizes in the central directory. */
function zip(name: string, text: string, method: 0 | 8 = 8): ArrayBuffer {
  const raw = Buffer.from(text);
  const data = method === 8 ? deflateRawSync(raw) : raw;
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(n.length, 26); // sizes left 0 on purpose (data descriptor)
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(n.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = 30 + n.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12);
  end.writeUInt32LE(cdOffset, 16);
  const all = Buffer.concat([local, n, data, central, n, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

describe('unzipSingleFile', () => {
  it('reads deflated and stored entries', async () => {
    expect(await unzipSingleFile(zip('result.json', '{"added":3}'))).toBe('{"added":3}');
    expect(await unzipSingleFile(zip('result.json', '{"added":4}', 0))).toBe('{"added":4}');
  });
  it('refuses what is not a zip', async () => {
    await expect(unzipSingleFile(new ArrayBuffer(40))).rejects.toThrow();
  });
});

describe('validateStart', () => {
  it('accepts the three modes', () => {
    expect(validateStart({ slug: 'afro-house', mode: 'artists' })).toEqual({
      slug: 'afro-house',
      mode: 'artists',
    });
    expect(validateStart({ slug: 'afro-house', mode: 'playlists', text: '' }).mode).toBe(
      'playlists',
    );
    expect(validateStart({ slug: 'afro-house', mode: 'list', text: 'A – B' }).text).toBe('A – B');
  });
  it.each([
    [{ slug: '_example', mode: 'artists' }],
    [{ slug: 'Bad Slug', mode: 'artists' }],
    [{ slug: '../x', mode: 'artists' }],
    [{ mode: 'artists' }],
    [{ slug: 'afro-house', mode: 'spotify' }],
    [{ slug: 'afro-house' }],
    [{ slug: 'afro-house', mode: 'artists', text: 'not allowed' }],
    [{ slug: 'afro-house', mode: 'list' }],
    [{ slug: 'afro-house', mode: 'list', text: '   \n ' }],
    [{ slug: 'afro-house', mode: 'list', text: 'x'.repeat(20001) }],
    [
      {
        slug: 'afro-house',
        mode: 'list',
        text: Array(MAX_LIST_LINES + 1)
          .fill('A – B')
          .join('\n'),
      },
    ],
  ])('refuses %j', (sent) => {
    expect(() => validateStart(sent as Record<string, unknown>)).toThrow(
      /slug|mode|text|Paste|long|lines/,
    );
  });
});

describe('createCandidates', () => {
  let gh: FakeGitHub;
  const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  let runs: Record<string, unknown>[];
  let artifacts: { id: number; name: string }[];
  let zipBody: ArrayBuffer | undefined;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const p = u.pathname.replace('/repos/o/r', '');
    const method = init?.method ?? 'GET';
    if (p.startsWith('/actions/')) {
      calls.push({
        method,
        path: p + u.search,
        ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
      });
      if (method === 'POST') return new Response(null, { status: 204 });
      if (p.endsWith('/runs')) return Response.json({ workflow_runs: runs });
      if (p.endsWith('/artifacts')) return Response.json({ artifacts });
      if (p.endsWith('/zip'))
        return zipBody ? new Response(zipBody) : new Response('gone', { status: 410 });
    }
    return gh.fetch(input, init);
  });
  const make = () =>
    createCandidates({
      repo: 'o/r',
      token: 'tok',
      fetch: fetchMock as unknown as typeof fetch,
      newId: () => 'abcd1234ef',
    });

  beforeEach(() => {
    gh = new FakeGitHub('o/r');
    calls.length = 0;
    runs = [];
    artifacts = [];
    zipBody = undefined;
  });

  it('dispatches the workflow on main with exactly the inputs it needs', async () => {
    const r = await make().start({ slug: 'afro-house', mode: 'list', text: 'A – B\nC – D' });
    expect(r).toEqual({ requestId: 'abcd1234ef' });
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/actions/workflows/find-candidates.yml/dispatches',
        body: {
          ref: 'main',
          inputs: {
            subgenre: 'afro-house',
            mode: 'list',
            list_text: 'A – B\nC – D',
            request_id: 'abcd1234ef',
          },
        },
      },
    ]);
  });

  it('says what to check when GitHub cannot start the workflow', async () => {
    fetchMock.mockImplementationOnce(async () =>
      Response.json({ message: 'Not Found' }, { status: 404 }),
    );
    await expect(make().start({ slug: 'afro-house', mode: 'artists' })).rejects.toThrow(
      /must exist on main/,
    );
  });

  it('waits, runs, fails and finishes by the run name', async () => {
    const c = make();
    expect(await c.status('abcd1234ef')).toEqual({ state: 'waiting' });
    runs = [
      {
        id: 7,
        status: 'queued',
        conclusion: null,
        html_url: 'u7',
        display_title: 'Find candidates afro-house (artists) abcd1234ef',
      },
    ];
    expect((await c.status('abcd1234ef')).state).toBe('waiting');
    runs[0] = { ...runs[0], status: 'in_progress' };
    expect(await c.status('abcd1234ef')).toEqual({ state: 'running', runUrl: 'u7' });
    runs[0] = { ...runs[0], status: 'completed', conclusion: 'failure' };
    expect(await c.status('abcd1234ef')).toEqual({
      state: 'failed',
      runUrl: 'u7',
      conclusion: 'failure',
    });
    // another request's run is not ours
    expect(await c.status('zzzz9999zz')).toEqual({ state: 'waiting' });
  });

  it('reads the summary from the result artifact, and still finishes without it', async () => {
    const c = make();
    runs = [
      {
        id: 7,
        status: 'completed',
        conclusion: 'success',
        html_url: 'u7',
        display_title: 'x abcd1234ef',
      },
    ];
    expect(await c.status('abcd1234ef')).toEqual({ state: 'done', runUrl: 'u7' });
    artifacts = [{ id: 3, name: 'find-candidates-result' }];
    zipBody = zip('result.json', JSON.stringify({ added: 2, unmatched: ['A – B'] }));
    expect(await c.status('abcd1234ef')).toMatchObject({
      state: 'done',
      result: { added: 2, unmatched: ['A – B'] },
    });
    zipBody = undefined;
    expect(await c.status('abcd1234ef')).toEqual({ state: 'done', runUrl: 'u7' });
  });

  it('refuses a malformed request id', async () => {
    await expect(make().status('../x')).rejects.toThrow(/bad request id/);
  });
});

describe('admin routes', () => {
  let key: TestKey;
  let gh: FakeGitHub;
  let posted: Record<string, unknown>[];
  let shortLinkRequests: string[];
  let deezer: Record<number, unknown>;
  beforeEach(async () => {
    resetAccessKeyCache();
    key = await makeKey('k1');
    gh = new FakeGitHub('o/r');
    gh.seedMain({ 'content/tracks/deep-house.yaml': YAML });
    posted = [];
    shortLinkRequests = [];
    deezer = {
      1234567: { id: 1234567, title: 'Deep Cuts', nb_tracks: 40, public: true },
      660780761: { id: 660780761, title: 'The Best of Jackin House', nb_tracks: 30 },
      999: { error: {} },
    };
  });
  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/cdn-cgi/access/certs')) return certsResponse(key);
    if (
      url.startsWith('https://api.deezer.com/playlist/') ||
      url.startsWith('https://api.deezer.com/album/')
    ) {
      const id = Number(url.split('/').pop());
      return Response.json(deezer[id] ?? { error: {} });
    }
    if (url.startsWith('https://link.deezer.com/s/')) {
      shortLinkRequests.push(url);
      return new Response(null, {
        status: 301,
        headers: {
          Location:
            'https://link.deezer.com/?awf=x&dest=https%3A%2F%2Fwww.deezer.com%2Falbum%2F660780761%3Futm_source%3Ddeezer',
        },
      });
    }
    if (url.includes('/dispatches')) {
      posted.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }
    return gh.fetch(input, init);
  };
  const call = async (p: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const token = await sign(key, {
      iss: `https://${TEAM}`,
      aud: [AUD],
      email: 'ruslan@example.com',
      exp: NOW + 600,
    });
    return handleAdminRequest(
      new Request(`${HOST}/api/admin/${p}`, {
        method,
        headers: {
          'Cf-Access-Jwt-Assertion': token,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      ENV,
      { fetch: fetchMock as unknown as typeof fetch, now: () => NOW },
    );
  };

  it('POST candidates validates, then dispatches', async () => {
    expect((await call('candidates', { slug: '_example', mode: 'artists' })).status).toBe(400);
    expect((await call('candidates', { slug: 'deep-house', mode: 'nope' })).status).toBe(400);
    expect(posted).toEqual([]);
    const res = await call('candidates', { slug: 'deep-house', mode: 'artists' });
    expect(res.status).toBe(202);
    const { requestId } = (await res.json()) as { requestId: string };
    expect(requestId).toMatch(/^[a-z0-9]{8,32}$/);
    expect(posted[0]).toMatchObject({
      ref: 'main',
      inputs: { subgenre: 'deep-house', mode: 'artists', request_id: requestId },
    });
  });

  it('keeps _ slugs and bad ids out of every new route', async () => {
    expect((await call('sources/_sources')).status).toBe(404);
    expect((await call('sources/_x', { add: '1234567' })).status).toBe(404);
    expect((await call('candidates?request=../x')).status).toBe(400);
  });

  it('saves a playlist after Deezer confirms it, shows it back, and removes it', async () => {
    expect(await (await call('sources/deep-house')).json()).toEqual({ playlists: [] });
    const add = await call('sources/deep-house', {
      add: 'https://www.deezer.com/en/playlist/1234567',
    });
    expect(add.status).toBe(200);
    expect(await add.json()).toMatchObject({
      playlists: [{ kind: 'playlist', id: 1234567, title: 'Deep Cuts' }],
      added: { kind: 'playlist', tracks: 40 },
    });
    expect(gh.read('curation', SOURCES)).toContain('deep-house:');
    expect(gh.refs.get('curation')).toBeDefined();
    const msg = [...gh.commits.values()].at(-1)?.message;
    expect(msg).toBe('curate(deep-house): add playlist 1234567');
    expect(await (await call('sources/deep-house')).json()).toEqual({
      playlists: [{ kind: 'playlist', id: 1234567, title: 'Deep Cuts' }],
    });
    // the same one again is not a second commit
    const before = gh.commits.size;
    await call('sources/deep-house', { add: '1234567' });
    expect(gh.commits.size).toBe(before);
    const rm = await call('sources/deep-house', { remove: 1234567 });
    expect(await rm.json()).toEqual({ playlists: [] });
  });

  it('saves the albums Ruslan pasted: three address shapes and the app share link', async () => {
    for (const input of [
      'https://www.deezer.com/us/album/660780761',
      'https://www.deezer.com/en/album/660780761',
      'https://www.deezer.com/nl/album/660780761?utm_source=deezer',
      'https://link.deezer.com/s/35cj6C0AXNsZNXG24550e',
    ]) {
      const res = await call('sources/deep-house', { add: input });
      expect(res.status, input).toBe(200);
      expect(await res.json(), input).toMatchObject({
        playlists: [{ kind: 'album', id: 660780761, title: 'The Best of Jackin House' }],
        added: { kind: 'album', title: 'The Best of Jackin House' },
      });
    }
    // The first save is the only commit: the others are the same album.
    expect(
      [...gh.commits.values()].filter((c) => c.message.startsWith('curate(deep-house)')),
    ).toHaveLength(1);
    expect(shortLinkRequests).toEqual(['https://link.deezer.com/s/35cj6C0AXNsZNXG24550e']);
    expect(gh.read('curation', SOURCES)).toContain('deezer_albums:');
    const rm = await call('sources/deep-house', { remove: 660780761, kind: 'album' });
    expect(await rm.json()).toEqual({ playlists: [] });
  });

  it('a bare id is a playlist unless the curator says album; a wrong kind is refused', async () => {
    deezer[4242] = { id: 4242, title: 'Same number', nb_tracks: 3, public: true };
    expect(
      await (await call('sources/deep-house', { add: '4242', kind: 'album' })).json(),
    ).toMatchObject({
      added: { kind: 'album' },
    });
    expect(await (await call('sources/deep-house', { add: '4242' })).json()).toMatchObject({
      added: { kind: 'playlist' },
    });
    expect((await call('sources/deep-house', { add: '4242', kind: 'artist' })).status).toBe(400);
  });

  it('answers a refused or unreadable share link with the link message and writes nothing', async () => {
    const res = await call('sources/deep-house', { add: 'https://example.com/album/1' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Paste a Deezer playlist or album link (from the Share button or the address bar).',
    });
    expect(gh.refs.has('curation')).toBe(false);
  });

  it('refuses Spotify, unknown and private playlists without writing', async () => {
    deezer[555] = { id: 555, title: 'Mine', public: false };
    for (const [input, status] of [
      ['https://open.spotify.com/playlist/abc', 400],
      ['not a link', 400],
      ['999', 404],
      ['555', 422],
    ] as const) {
      expect((await call('sources/deep-house', { add: input })).status, input).toBe(status);
    }
    expect(gh.refs.has('curation')).toBe(false);
  });
});
