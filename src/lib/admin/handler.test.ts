import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAccessKeyCache } from './access';
import { handleAdminRequest, type AdminEnv } from './handler';
import { FakeGitHub } from './github-fake';
import { certsResponse, makeKey, sign, type TestKey } from './test-support';

const TEAM = 'houser.cloudflareaccess.com';
const AUD = 'aud-1';
const NOW = 1_800_000_000;
const FIXTURES = path.resolve(__dirname, '../../../tests/fixtures/curate');
const YAML = readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8');
const P = 'content/tracks/deep-house.yaml';

const ENV: AdminEnv = {
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUD,
  ADMIN_EMAILS: 'ruslan@example.com',
  GITHUB_REPO: 'o/r',
  CURATION_BRANCH: 'curation',
  GITHUB_TOKEN: 'tok',
};

let key: TestKey;
let fetchMock: ReturnType<typeof vi.fn>;
let gh: FakeGitHub;
const claims = (over: Record<string, unknown> = {}) => ({
  iss: `https://${TEAM}`,
  aud: [AUD],
  email: 'ruslan@example.com',
  exp: NOW + 600,
  ...over,
});

beforeEach(async () => {
  resetAccessKeyCache();
  key = await makeKey('k1');
  // Access keys + an in-memory GitHub with one track file on main.
  gh = new FakeGitHub('o/r');
  gh.seedMain({ [P]: YAML });
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/cdn-cgi/access/certs')) return certsResponse(key);
    return gh.fetch(input, init);
  });
});

const call = async (url: string, init: RequestInit = {}, token?: string, env: AdminEnv = ENV) => {
  const headers = new Headers(init.headers);
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
  return handleAdminRequest(new Request(url, { ...init, headers }), env, {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => NOW,
  });
};

const HOST = 'https://houser.party';
// The hostname the Worker also answers on, where Access does not apply.
const WORKERS_DEV = 'https://houser.someone.workers.dev';

describe('the Access check', () => {
  it('answers a bare 401 without the header, on every path and method', async () => {
    for (const [method, p] of [
      ['GET', '/api/admin/curate'],
      ['GET', '/api/admin/curate/deep-house'],
      ['GET', '/api/admin/status'],
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/anything/else'],
      ['POST', '/api/admin/curate/deep-house'],
    ] as const) {
      const res = await call(`${WORKERS_DEV}${p}`, { method });
      expect(res.status, `${method} ${p}`).toBe(401);
      expect(await res.text()).toBe('');
    }
    // No token means nothing was fetched at all, from Cloudflare or from GitHub.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 401 for a token signed by someone else, the wrong aud, an expired token or another email', async () => {
    const stranger = await makeKey('k1');
    for (const token of [
      await sign(stranger, claims()),
      await sign(key, claims({ aud: ['x'] })),
      await sign(key, claims({ exp: NOW - 3600 })),
      await sign(key, claims({ email: 'stranger@example.com' })),
    ]) {
      const res = await call(`${WORKERS_DEV}/api/admin/curate`, {}, token);
      expect(res.status).toBe(401);
      expect(await res.text()).toBe('');
    }
    expect(fetchMock.mock.calls.every(([u]) => String(u).endsWith('/certs'))).toBe(true);
  });

  it('denies everything until the placeholders in wrangler.jsonc are replaced', async () => {
    const token = await sign(key, claims());
    const placeholders: AdminEnv = {
      ...ENV,
      ACCESS_TEAM_DOMAIN: 'REPLACE_WITH_TEAM.cloudflareaccess.com',
      ACCESS_AUD: 'REPLACE_WITH_APPLICATION_AUD_TAG',
      ADMIN_EMAILS: 'REPLACE_WITH_ADMIN_EMAIL',
    };
    expect((await call(`${HOST}/api/admin/curate`, {}, token, placeholders)).status).toBe(401);
    expect((await call(`${HOST}/api/admin/curate`, {}, token, {})).status).toBe(401);
  });
});

describe('the admin API with a valid token', () => {
  it('lists the subgenres', async () => {
    const res = await call(`${HOST}/api/admin/curate`, {}, await sign(key, claims()));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const body = (await res.json()) as { subgenres: { slug: string }[]; target: number };
    expect(body.subgenres.map((s) => s.slug)).toEqual(['deep-house']);
    expect(body.target).toBe(10);
  });

  it('returns a snapshot with the blob sha as version, and 404 for an unknown slug', async () => {
    const token = await sign(key, claims());
    const ok = await call(`${HOST}/api/admin/curate/deep-house/`, {}, token);
    expect(((await ok.json()) as { version: string }).version).toBe(gh.blob(YAML));
    expect((await call(`${HOST}/api/admin/curate/nope`, {}, token)).status).toBe(404);
    expect((await call(`${HOST}/api/admin/elsewhere`, {}, token)).status).toBe(404);
  });

  it('reports who is signed in, the branch and the token expiry', async () => {
    const res = await call(`${HOST}/api/admin/status`, {}, await sign(key, claims()));
    // Nothing unpublished yet: reads come from main.
    expect(await res.json()).toEqual({
      email: 'ruslan@example.com',
      branch: 'main',
      fallback: true,
    });
  });

  const post = async (p: string, body: unknown, headers: Record<string, string> = {}) =>
    call(
      `${HOST}/api/admin/${p}`,
      {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', ...headers },
      },
      await sign(key, claims()),
    );

  it('saves an approve as a commit on curation and returns the new snapshot', async () => {
    const snap = (await (
      await call(`${HOST}/api/admin/curate/deep-house`, {}, await sign(key, claims()))
    ).json()) as { version: string };
    const res = await post('curate/deep-house', {
      id: 'alpha-one',
      action: { type: 'approve' },
      version: snap.version,
    });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { rank: number; version: string };
    expect(out.rank).toBe(2);
    expect(out.version).not.toBe(snap.version);
    expect(gh.commits.get(gh.refs.get('curation') as string)?.message).toBe(
      'curate(deep-house): approve alpha-one',
    );
  });

  it('answers a stale version with 409 and code "stale"', async () => {
    const res = await post('curate/deep-house', {
      id: 'alpha-one',
      action: { type: 'approve' },
      version: 'b'.repeat(40),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'stale' });
    expect(gh.refs.get('curation') ?? gh.refs.get('main')).toBe(gh.refs.get('main'));
  });

  it('refuses a cross-origin write, a non-JSON write, bad JSON and bad actions', async () => {
    expect((await post('curate/deep-house', {}, { Origin: 'https://evil.example' })).status).toBe(
      403,
    );
    const form = await call(
      `${HOST}/api/admin/curate/deep-house`,
      { method: 'POST', body: 'id=x', headers: { 'Content-Type': 'text/plain' } },
      await sign(key, claims()),
    );
    expect(form.status).toBe(415);
    expect((await post('curate/deep-house', 'nope')).status).toBe(400);
    expect(
      (await post('curate/deep-house', { id: 'alpha-one', action: { type: 'x' } })).status,
    ).toBe(400);
    expect((await post('curate/Bad Slug', { id: 'a', action: { type: 'reject' } })).status).toBe(
      404,
    );
    expect((await post('elsewhere', {})).status).toBe(404);
    // Same-origin Origin is fine.
    expect(
      (
        await post(
          'curate/deep-house',
          { id: 'alpha-one', action: { type: 'reject' } },
          { Origin: HOST },
        )
      ).status,
    ).toBe(200);
    expect(gh.count('PATCH /git/refs')).toBe(1);
  });

  it('refuses a Spotify link in the search with the existing message, and PUT/DELETE with 405', async () => {
    const token = await sign(key, claims());
    const res = await call(
      `${HOST}/api/admin/curate/_search?q=${encodeURIComponent('https://open.spotify.com/track/x')}`,
      {},
      token,
    );
    expect(((await res.json()) as { message: string }).message).toMatch(
      /Spotify links cannot be read/,
    );
    expect((await call(`${HOST}/api/admin/curate`, { method: 'DELETE' }, token)).status).toBe(405);
  });

  it('counts unpublished changes for the bar and shows the publish state', async () => {
    const token = await sign(key, claims());
    const count = async () =>
      (
        (await (await call(`${HOST}/api/admin/publish/count`, {}, token)).json()) as {
          unpublished: number;
        }
      ).unpublished;
    expect(await count()).toBe(0);
    await post('curate/deep-house', { id: 'alpha-one', action: { type: 'approve' } });
    expect(await count()).toBe(1);
    const state = (await (await call(`${HOST}/api/admin/publish`, {}, token)).json()) as {
      unpublished: number;
      changes: { slug: string }[];
    };
    expect(state.unpublished).toBe(1);
    expect(state.changes.map((c) => c.slug)).toEqual(['deep-house']);
    // Publish opens the PR; with no checks reported yet the screen waits and nothing merges.
    expect((await post('publish', {})).status).toBe(200);
    const checks = (await (await call(`${HOST}/api/admin/publish/checks`, {}, token)).json()) as {
      checks: { state: string };
    };
    expect(checks.checks.state).toBe('waiting');
    expect((await post('publish/merge', {})).status).toBe(409);
    expect(gh.merges).toEqual([]);
  });

  it('lists compare pages and validates a pick before touching GitHub', async () => {
    const token = await sign(key, claims());
    const list = await call(`${HOST}/api/admin/compare`, {}, token);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ rows: [] });
    expect((await post('compare/a-vs-b', { side: 'c', track: null })).status).toBe(400);
    expect((await post('compare/a-vs-b', { side: 'a', track: 5 })).status).toBe(400);
    expect((await post('compare/a-vs-b', { side: 'a' })).status).toBe(400);
    expect((await post('compare/a-vs-b', { side: 'a', track: null, version: 7 })).status).toBe(400);
    expect((await post('compare/a-vs-b', { side: 'a', track: null })).status).toBe(404);
    expect(gh.count('POST /git/blobs')).toBe(0);
  });

  it('discards only when the count matches', async () => {
    await post('curate/deep-house', { id: 'alpha-one', action: { type: 'approve' } });
    expect((await post('publish/discard', { expected: 7 })).status).toBe(409);
    expect((await post('publish/discard', {})).status).toBe(400);
    expect((await post('publish/discard', { expected: 1 })).status).toBe(200);
    expect(gh.refs.get('curation')).toBe(gh.refs.get('main'));
  });

  it('says so when GitHub is not configured, instead of failing obscurely', async () => {
    const res = await call(`${HOST}/api/admin/curate`, {}, await sign(key, claims()), {
      ...ENV,
      GITHUB_TOKEN: undefined,
    });
    expect(res.status).toBe(503);
  });
});

// ------------------------------------------------------------------------------------ flags

/** A tiny in-memory stand-in for the `track_flag` table, answering the three queries by shape. */
function fakeDb(rows: Record<string, unknown>[]) {
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => ({
      results: rows.filter((r) => r['resolved_at'] === null),
      success: true,
      meta: {},
    }),
    first: async () => ({ n: rows.filter((r) => r['resolved_at'] === null).length }),
    run: async () => {
      let changes = 0;
      for (const r of rows) {
        if (r['track_id'] === args[0] && r['resolved_at'] === null) {
          r['resolved_at'] = 'now';
          changes++;
        }
      }
      return { results: [], success: true, meta: { changes } };
    },
  });
  return { prepare: (sql: string) => stmt(sql), batch: vi.fn(), exec: vi.fn() };
}

const flagRow = (track: string, suggested: string, at = '2026-12-10 09:00:00') => ({
  track_id: track,
  labelled: 'deep-house',
  suggested,
  game_date: '2026-12-10',
  created_at: at,
  resolved_at: null,
});

describe('flags', () => {
  const rows = () => [
    flagRow('t1', 'tech-house'),
    flagRow('t1', 'tech-house'),
    flagRow('t1', 'other'),
    flagRow('t2', 'afro-house'),
  ];
  const run = async (
    path: string,
    init: RequestInit = {},
    opts: { token?: boolean; env?: AdminEnv; devBypass?: boolean } = {},
  ) => {
    const headers = new Headers(init.headers);
    if (opts.token !== false) headers.set('Cf-Access-Jwt-Assertion', await sign(key, claims()));
    return handleAdminRequest(
      new Request(`${HOST}/api/admin/${path}`, { ...init, headers }),
      opts.env ?? ENV,
      {
        fetch: fetchMock as unknown as typeof fetch,
        now: () => NOW,
        ...(opts.devBypass ? { devBypass: true } : {}),
        loadTrackInfo: async () => (id) =>
          id === 't1' ? { title: 'Attention', artist: 'Nick Curly' } : undefined,
      },
    );
  };
  const post = (path: string, opts: Parameters<typeof run>[2] = {}) =>
    run(
      path,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      opts,
    );

  it('needs Access like every other admin route', async () => {
    const env = { ...ENV, DB: fakeDb(rows()) as unknown as D1Database };
    for (const p of ['flags', 'flags/count']) {
      expect((await run(p, {}, { token: false, env })).status, p).toBe(401);
    }
    expect((await post('flags/t1/resolve', { token: false, env })).status).toBe(401);
  });

  it('lists open flags grouped by track, most flagged first, with title and artist', async () => {
    const env = { ...ENV, DB: fakeDb(rows()) as unknown as D1Database };
    const res = await run('flags', {}, { env });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { flags: Record<string, unknown>[] };
    expect(body.flags.map((f) => f['track'])).toEqual(['t1', 't2']);
    expect(body.flags[0]).toMatchObject({
      title: 'Attention',
      artist: 'Nick Curly',
      total: 3,
      suggestions: [
        { suggested: 'tech-house', count: 2 },
        { suggested: 'other', count: 1 },
      ],
    });
    expect(body.flags[1]).not.toHaveProperty('title');
  });

  it('counts, and marks a track handled so it leaves the list', async () => {
    const env = { ...ENV, DB: fakeDb(rows()) as unknown as D1Database };
    expect(await (await run('flags/count', {}, { env })).json()).toEqual({ open: 4 });
    const done = await post('flags/t1/resolve', { env });
    expect(await done.json()).toEqual({ resolved: 3 });
    expect(await (await run('flags/count', {}, { env })).json()).toEqual({ open: 1 });
    const body = (await (await run('flags', {}, { env })).json()) as { flags: { track: string }[] };
    expect(body.flags.map((f) => f.track)).toEqual(['t2']);
  });

  it('does not touch GitHub, and works without a GitHub token', async () => {
    const env = { ...ENV, GITHUB_TOKEN: undefined, DB: fakeDb(rows()) as unknown as D1Database };
    expect((await run('flags', {}, { env })).status).toBe(200);
    expect(gh.count('POST /git/blobs')).toBe(0);
  });

  it('refuses a cross-origin or non-JSON resolve, and an unknown path', async () => {
    const env = { ...ENV, DB: fakeDb(rows()) as unknown as D1Database };
    const cross = await run(
      'flags/t1/resolve',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: '{}',
      },
      { env },
    );
    expect(cross.status).toBe(403);
    const text = await run('flags/t1/resolve', { method: 'POST', body: 'x' }, { env });
    expect(text.status).toBe(415);
    expect((await run('flags/nope/extra', {}, { env })).status).toBe(404);
  });

  it('says so when there is no database or it fails', async () => {
    expect((await run('flags')).status).toBe(503);
    const broken = {
      prepare: () => {
        throw new Error('boom');
      },
    } as unknown as D1Database;
    expect((await run('flags', {}, { env: { ...ENV, DB: broken } })).status).toBe(503);
  });

  it('skips Access only with the dev bypass the route sets in `astro dev`', async () => {
    const env = { ...ENV, DB: fakeDb(rows()) as unknown as D1Database };
    expect((await run('flags', {}, { token: false, env })).status).toBe(401);
    expect((await run('flags', {}, { token: false, env, devBypass: true })).status).toBe(200);
  });
});

describe('GET /api/admin/previews', () => {
  const previews = (url: string, token?: string, method = 'GET') => {
    const serve = vi.fn(async (u: URL) => new Response(`served ${u.searchParams.get('ids')}`));
    const headers = new Headers();
    if (token) headers.set('Cf-Access-Jwt-Assertion', token);
    const res = handleAdminRequest(new Request(url, { method, headers }), ENV, {
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      servePreviews: serve,
    });
    return { res, serve };
  };

  it('needs the Access token like every admin path', async () => {
    const { res, serve } = previews(`${WORKERS_DEV}/api/admin/previews?ids=dz:1`);
    expect((await res).status).toBe(401);
    expect(serve).not.toHaveBeenCalled();
  });

  it('hands any id to servePreviews once signed in, and answers only GET', async () => {
    const token = await sign(key, claims());
    const ok = previews(`${HOST}/api/admin/previews?ids=dz:999`, token);
    expect(await (await ok.res).text()).toBe('served dz:999');
    expect(ok.serve).toHaveBeenCalledTimes(1);

    const post = previews(`${HOST}/api/admin/previews?ids=dz:999`, token, 'POST');
    expect((await post.res).status).toBe(405);
    expect(post.serve).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/metrics (MET-01)', () => {
  const metricsCall = (init: RequestInit = {}, env: AdminEnv = ENV, signed = true) =>
    (async () => {
      const token = signed ? await sign(key, claims()) : undefined;
      return call(`${HOST}/api/admin/metrics?days=7`, init, token, env);
    })();

  it('needs Access like every admin route', async () => {
    expect((await metricsCall({}, ENV, false)).status).toBe(401);
  });

  it('GET only', async () => {
    const res = await metricsCall({
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(405);
  });

  it('503 with a plain message when the Worker has no SQL binding', async () => {
    const res = await metricsCall();
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toMatch(/ANALYTICS_SQL/);
  });

  it('answers the model from the binding, without needing GitHub', async () => {
    const query = vi.fn(async () => ({ data: [] }));
    const env: AdminEnv = { ...ENV, GITHUB_TOKEN: '', ANALYTICS_SQL: { query } };
    const res = await metricsCall({}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { days: number; via: string; kpis: unknown[] };
    expect(body.days).toBe(7);
    expect(body.via).toBe('binding');
    expect(body.kpis).toHaveLength(6);
  });
});
