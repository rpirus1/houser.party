import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCurateStore } from '../curate/store';
import { CurateError } from '../curate/snapshot';
import { createGitHubStore, parseTokenExpiry } from './github-store';

const FIXTURES = path.resolve(__dirname, '../../../tests/fixtures/curate');
const SUBGENRES = path.resolve(__dirname, '../../../content/subgenres');

const gitSha = (text: string) =>
  createHash('sha1')
    .update(`blob ${Buffer.byteLength(text)}\0`)
    .update(text)
    .digest('hex');

type Files = Record<string, string>; // "dir/name" → text
interface Remote {
  /** branch → files by path. A branch that is not here does not exist. */
  branches: Record<string, Files>;
  expiry?: string;
  status?: number;
}

/** A fake GitHub REST API: trees, blobs and the repository itself. */
function fakeGitHub(remote: Remote) {
  const calls: { url: string; auth: string | null }[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    calls.push({ url, auth });
    const headers: Record<string, string> = remote.expiry
      ? { 'github-authentication-token-expiration': remote.expiry }
      : {};
    if (remote.status)
      return new Response('{"message":"nope"}', { status: remote.status, headers });
    const m = /^https:\/\/api\.github\.com\/repos\/o\/r(.*)$/.exec(url);
    if (!m) return new Response('?', { status: 500 });
    const rest = m[1] ?? '';
    if (rest === '') return new Response('{}', { headers });
    const tree = /^\/git\/trees\/([^:]+):(.+)$/.exec(rest);
    if (tree) {
      const files = remote.branches[decodeURIComponent(tree[1] ?? '')];
      const dir = tree[2] ?? '';
      if (!files) return new Response('{}', { status: 404, headers });
      const entries = Object.entries(files)
        .filter(([p]) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/'))
        .map(([p, text]) => ({
          path: p.slice(dir.length + 1),
          type: 'blob',
          sha: gitSha(text),
        }));
      if (entries.length === 0) return new Response('{}', { status: 404, headers });
      return new Response(JSON.stringify({ tree: entries }), { headers });
    }
    const blob = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(rest);
    if (blob) {
      for (const files of Object.values(remote.branches)) {
        for (const text of Object.values(files)) {
          if (gitSha(text) === blob[1]) return new Response(text, { headers });
        }
      }
      return new Response('{}', { status: 404, headers });
    }
    return new Response('?', { status: 404 });
  });
  return { fetch: impl as unknown as typeof fetch, calls, mock: impl };
}

const readDir = (dir: string, prefix: string): Files =>
  Object.fromEntries(
    readdirSync(dir).map((n) => [`${prefix}/${n}`, readFileSync(path.join(dir, n), 'utf8')]),
  );

/** The curation branch's files of a remote (it exists in every test that calls this). */
const branch = (r: Remote): Files => r.branches['curation'] ?? {};
const need = (files: Files, name: string): string => {
  const text = files[name];
  if (text === undefined) throw new Error(`missing fixture ${name}`);
  return text;
};

const trackFiles = (): Files => readDir(FIXTURES, 'content/tracks');
const subgenreFiles = (): Files => readDir(SUBGENRES, 'content/subgenres');

const store = (remote: Remote, branch = 'curation') => {
  const gh = fakeGitHub(remote);
  return {
    gh,
    store: createGitHubStore({ repo: 'o/r', token: 'tok-secret', branch, fetch: gh.fetch }),
  };
};

describe('GitHubStore and FileStore', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'houser-gh-'));
    cpSync(FIXTURES, dir, { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const remote = (): Remote => ({
    branches: { curation: { ...trackFiles(), ...subgenreFiles() } },
  });

  it('give the same overview for the same files', async () => {
    const disk = createCurateStore({ tracksDir: dir, contentDir: path.resolve(SUBGENRES, '..') });
    const { store: gh } = store(remote());
    const expected = await disk.overview();
    expect(expected.map((r) => r.slug)).toEqual(['afro-house', 'deep-house', 'tech-house']);
    expect(await gh.overview()).toEqual(expected);
  });

  it('give the same snapshot for the same files (only the version token differs)', async () => {
    const disk = createCurateStore({ tracksDir: dir, contentDir: path.resolve(SUBGENRES, '..') });
    const { store: gh } = store(remote());
    for (const slug of ['afro-house', 'deep-house', 'tech-house']) {
      const a = await disk.snapshot(slug);
      const b = await gh.snapshot(slug);
      expect({ ...b, version: '' }).toEqual({ ...a, version: '' });
      expect(b.tracks.length).toBeGreaterThan(0);
    }
  });

  it('uses display names from the subgenre files and the slug when there is none', async () => {
    const files = remote();
    delete branch(files)['content/subgenres/afro-house.md'];
    const snap = await store(files).store.snapshot('deep-house');
    expect(snap.name).toBe('Deep House');
    expect(snap.subgenres.find((s) => s.slug === 'afro-house')?.name).toBe('Afro House');
  });
});

describe('GitHubStore', () => {
  const base = (): Remote => ({
    branches: { curation: { ...trackFiles(), ...subgenreFiles() } },
  });

  it('uses the git blob sha of the file as the version', async () => {
    const text = readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8');
    const snap = await store(base()).store.snapshot('deep-house');
    expect(snap.version).toBe(gitSha(text));
  });

  it('ignores files whose name starts with _ (D36)', async () => {
    const { store: s } = store(base());
    const slugs = (await s.overview()).map((r) => r.slug);
    expect(slugs).not.toContain('_parked-house');
    await expect(s.snapshot('_parked-house')).rejects.toMatchObject({ status: 404 });
  });

  it('reads the curation branch when it exists', async () => {
    const r = base();
    const edited = need(trackFiles(), 'content/tracks/deep-house.yaml').replace(
      'Delta Four',
      'Delta Five',
    );
    branch(r)['content/tracks/deep-house.yaml'] = edited;
    r.branches['main'] = { ...trackFiles(), ...subgenreFiles() };
    const { store: s } = store(r);
    expect(await s.ref()).toEqual({ name: 'curation', fallback: false });
    const titles = (await s.snapshot('deep-house')).tracks.map((t) => t.title);
    expect(titles).toContain('Delta Five');
  });

  it('falls back to main when the curation branch does not exist', async () => {
    const r: Remote = { branches: { main: { ...trackFiles(), ...subgenreFiles() } } };
    const { store: s, gh } = store(r);
    expect(await s.ref()).toEqual({ name: 'main', fallback: true });
    expect((await s.overview()).length).toBe(3);
    expect(gh.calls.some((c) => c.url.includes('/git/trees/curation:'))).toBe(true);
    expect(gh.calls.some((c) => c.url.includes('/git/trees/main:'))).toBe(true);
  });

  it('is a 502 when neither branch has the track files', async () => {
    const { store: s } = store({ branches: {} });
    await expect(s.overview()).rejects.toMatchObject({ status: 502 });
  });

  it('answers 404 for an unknown or malformed slug without reading any file', async () => {
    const { store: s, gh } = store(base());
    for (const slug of ['nope', '../x', 'Deep-House', '']) {
      await expect(s.snapshot(slug)).rejects.toBeInstanceOf(CurateError);
    }
    expect(gh.calls.filter((c) => c.url.includes('/git/blobs/'))).toHaveLength(0);
  });

  it('sends the token, and keeps it out of error messages', async () => {
    const r = { ...base(), status: 401 };
    const { store: s, gh } = store(r);
    const err = await s.overview().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CurateError);
    expect((err as CurateError).status).toBe(502);
    expect((err as CurateError).message).toContain('GITHUB_TOKEN');
    expect((err as CurateError).message).not.toContain('tok-secret');
    expect(gh.calls[0]?.auth).toBe('Bearer tok-secret');
  });

  it('exposes the token expiry from the GitHub header', async () => {
    const { store: s } = store({ ...base(), expiry: '2027-12-03 10:00:00 UTC' });
    expect(s.tokenExpires()).toBeUndefined();
    await s.ping();
    expect(s.tokenExpires()).toBe('2027-12-03T10:00:00.000Z');
  });

  it('reads each file text once across stores (blob shas never go stale)', async () => {
    const r = base();
    await store(r).store.overview();
    const second = store(r);
    await second.store.overview();
    expect(second.gh.calls.filter((c) => c.url.includes('/git/blobs/'))).toHaveLength(0);
    // …but the directory listings are always fresh.
    expect(second.gh.calls.filter((c) => c.url.includes('/git/trees/')).length).toBe(2);
  });

  it('stays well under the 50-subrequest limit for 15 subgenres', async () => {
    const files: Files = { ...subgenreFiles() };
    const sample = need(trackFiles(), 'content/tracks/deep-house.yaml');
    for (let i = 0; i < 15; i++) {
      const slug = `slug-${String.fromCharCode(97 + i)}`;
      files[`content/tracks/${slug}.yaml`] = `${sample}# ${slug}\n`;
      files[`content/subgenres/${slug}.md`] =
        `---\nname: Sub ${i}\n---\n# ${slug} ${Math.random()}\n`;
    }
    const { store: s, gh } = store({ branches: { curation: files } });
    expect(await s.overview()).toHaveLength(15);
    expect(gh.calls.length).toBeLessThanOrEqual(34);
  });
});

describe('parseTokenExpiry', () => {
  it('reads the GitHub format', () => {
    expect(parseTokenExpiry('2027-01-02 03:04:05 UTC')).toBe('2027-01-02T03:04:05.000Z');
  });
  it('returns undefined for nothing or nonsense', () => {
    expect(parseTokenExpiry(null)).toBeUndefined();
    expect(parseTokenExpiry('soon')).toBeUndefined();
  });
});
