import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAccessKeyCache } from './access';
import { handleAdminRequest, type AdminEnv } from './handler';
import { certsResponse, makeKey, sign, type TestKey } from './test-support';

const TEAM = 'houser.cloudflareaccess.com';
const AUD = 'aud-1';
const NOW = 1_800_000_000;
const FIXTURES = path.resolve(__dirname, '../../../tests/fixtures/curate');
const YAML = readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8');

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
  // Access keys + a tiny GitHub with one track file.
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/cdn-cgi/access/certs')) return certsResponse(key);
    const headers = { 'github-authentication-token-expiration': '2027-12-03 10:00:00 UTC' };
    if (/\/git\/trees\/curation:content\/tracks$/.test(url)) {
      return new Response(
        JSON.stringify({ tree: [{ path: 'deep-house.yaml', type: 'blob', sha: 'a'.repeat(40) }] }),
        { headers },
      );
    }
    if (/\/git\/trees\/curation:content\/subgenres$/.test(url)) {
      return new Response('{}', { status: 404, headers });
    }
    if (url.endsWith(`/git/blobs/${'a'.repeat(40)}`)) return new Response(YAML, { headers });
    if (url.endsWith('/repos/o/r')) return new Response('{}', { headers });
    return new Response('?', { status: 404 });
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
    expect(((await ok.json()) as { version: string }).version).toBe('a'.repeat(40));
    expect((await call(`${HOST}/api/admin/curate/nope`, {}, token)).status).toBe(404);
    expect((await call(`${HOST}/api/admin/elsewhere`, {}, token)).status).toBe(404);
  });

  it('reports who is signed in, the branch and the token expiry', async () => {
    const res = await call(`${HOST}/api/admin/status`, {}, await sign(key, claims()));
    expect(await res.json()).toEqual({
      email: 'ruslan@example.com',
      branch: 'curation',
      fallback: false,
      tokenExpires: '2027-12-03T10:00:00.000Z',
    });
  });

  it('refuses to write for now (P-01b)', async () => {
    const res = await call(
      `${HOST}/api/admin/curate/deep-house`,
      { method: 'POST', body: '{}' },
      await sign(key, claims()),
    );
    expect(res.status).toBe(405);
  });

  it('says so when GitHub is not configured, instead of failing obscurely', async () => {
    const res = await call(`${HOST}/api/admin/curate`, {}, await sign(key, claims()), {
      ...ENV,
      GITHUB_TOKEN: undefined,
    });
    expect(res.status).toBe(503);
  });
});
