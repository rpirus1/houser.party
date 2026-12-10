/**
 * Read side of curation on GitHub (P-01a). `GitHubStore` answers `overview()` and `snapshot()` like
 * `FileStore` does, from the repository's `content/tracks/*.yaml` through the REST API; the
 * snapshot logic is shared (`src/lib/curate/snapshot.ts`), so the same files give the same
 * answers. Saving is `github-writer.ts` (P-01b), which reads through this store pinned to a
 * commit sha (`branch` may be any ref, including a sha).
 *
 * Branch: `CURATION_BRANCH`, or `main` when that branch does not exist yet (P-01b creates it).
 * `version` is the file's git blob sha, so no hashing is needed here.
 *
 * Subrequests (the Workers free plan allows 50 per request): two directory listings plus one call
 * per file not seen before. File texts are cached per isolate by blob sha, which never changes
 * for a given text, so a warm isolate re-reads only the files that changed. Worst case for the
 * overview of 15 subgenres is 2 + 15 + 15 = 32 calls, plus 2 if the branch is missing.
 */
import {
  CurateError,
  SLUG_RE,
  buildSnapshot,
  subgenreName,
  trackSlugs,
  type ReadStore,
  type Snapshot,
  type SubgenreOverview,
} from '../curate/snapshot';
import { ghFailed } from './github-api';
import { isTransientStatus, retryingFetch } from './retry';
import { lightOverviewRow } from '../curate/known-index';

export interface GitHubStoreOptions {
  /** `owner/name` */
  repo: string;
  /** A fine-grained token. Never logged, never put in an error message. */
  token: string;
  /** Branch to read first; `main` is the fallback. */
  branch: string;
  fetch?: typeof fetch;
}

export interface GitHubStore extends ReadStore {
  /** The ref actually read (the curation branch, or `main` when it does not exist). */
  ref(): Promise<{ name: string; fallback: boolean }>;
  /** When the token expires (ISO 8601), from the last GitHub answer; `undefined` if none yet. */
  tokenExpires(): string | undefined;
  /** The text and blob sha (the `version` of a snapshot) of one track file; 404 if there is none. */
  file(slug: string): Promise<{ sha: string; text: string }>;
  /** Every track file's text, by slug. */
  allFiles(): Promise<Map<string, string>>;
  /** slug → display name of every track file. */
  names(): Promise<Map<string, string>>;
  /** Text and blob sha of every `<name><ext>` file in a directory at the ref read; `_` files left out. */
  readDir(dir: string, ext: string): Promise<Map<string, { sha: string; text: string }>>;
  /** A repository file at the ref read (not only track files); `undefined` when it does not exist. */
  rawFile(path: string): Promise<string | undefined>;
  /** One cheap authenticated call: proves the token works and learns its expiry. */
  ping(): Promise<void>;
}

const API = 'https://api.github.com';
const TRACKS_DIR = 'content/tracks';
const SUBGENRES_DIR = 'content/subgenres';
const FALLBACK_BRANCH = 'main';

// Blob sha → text. A sha names one exact text, so entries never go stale; the bound only caps memory.
const blobCache = new Map<string, string>();
const BLOB_CACHE_MAX = 200;

/** `2027-12-03 10:00:00 UTC` (GitHub's header) → ISO 8601, or undefined if it does not parse. */
export function parseTokenExpiry(header: string | null): string | undefined {
  if (!header) return undefined;
  const t = Date.parse(header.replace(/ UTC$/i, 'Z').replace(' ', 'T'));
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

interface TreeEntry {
  path: string;
  type: string;
  sha: string;
}

export function createGitHubStore(opts: GitHubStoreOptions): GitHubStore {
  const doFetch = retryingFetch(opts.fetch ?? fetch);
  let expires: string | undefined;

  async function gh(path: string, accept = 'application/vnd.github+json'): Promise<Response> {
    const res = await doFetch(`${API}/repos/${opts.repo}${path}`, {
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'houser-admin',
      },
    });
    expires =
      parseTokenExpiry(res.headers.get('github-authentication-token-expiration')) ?? expires;
    return res;
  }

  /** Never includes the token or the response body. */
  const failed = (what: string, res: Response) =>
    isTransientStatus(res.status)
      ? ghFailed(what, res)
      : new CurateError(
          502,
          res.status === 401 || res.status === 403
            ? `GitHub refused the token (${res.status}) while ${what}. Check GITHUB_TOKEN and its expiry.`
            : `GitHub answered ${res.status} while ${what}.`,
        );

  /** Entries of a directory at `ref`; `null` when the ref or the directory does not exist. */
  async function list(ref: string, dir: string): Promise<TreeEntry[] | null> {
    const res = await gh(`/git/trees/${encodeURIComponent(ref)}:${dir}`);
    if (res.status === 404) return null;
    if (!res.ok) throw failed(`listing ${dir}`, res);
    const body = (await res.json()) as { tree?: TreeEntry[] };
    return (body.tree ?? []).filter((e) => e.type === 'blob');
  }

  async function text(sha: string): Promise<string> {
    const hit = blobCache.get(sha);
    if (hit !== undefined) return hit;
    const res = await gh(`/git/blobs/${sha}`, 'application/vnd.github.raw+json');
    if (!res.ok) throw failed('reading a file', res);
    const body = await res.text();
    if (blobCache.size >= BLOB_CACHE_MAX) blobCache.clear();
    blobCache.set(sha, body);
    return body;
  }

  /** Resolved once per store: the files of the track directory and where they came from. */
  let resolved: Promise<{ ref: string; fallback: boolean; files: Map<string, string> }> | undefined;
  function resolve() {
    resolved ??= (async () => {
      let ref = opts.branch;
      let entries = await list(ref, TRACKS_DIR);
      let fallback = false;
      if (entries === null && ref !== FALLBACK_BRANCH) {
        ref = FALLBACK_BRANCH;
        fallback = true;
        entries = await list(ref, TRACKS_DIR);
      }
      if (entries === null) {
        throw new CurateError(502, `GitHub has no ${TRACKS_DIR} on ${ref} in ${opts.repo}.`);
      }
      const files = new Map<string, string>(); // slug → blob sha
      const shaOf = new Map(entries.map((e) => [e.path, e.sha]));
      for (const slug of trackSlugs([...shaOf.keys()])) {
        const sha = shaOf.get(`${slug}.yaml`);
        if (sha) files.set(slug, sha);
      }
      return { ref, fallback, files };
    })();
    return resolved;
  }

  /** slug → display name, for every track file. A missing description file is not an error. */
  async function names(): Promise<Map<string, string>> {
    const { ref, files } = await resolve();
    const docs = await list(ref, SUBGENRES_DIR);
    const shaOf = new Map((docs ?? []).map((e) => [e.path, e.sha]));
    const pairs = await Promise.all(
      [...files.keys()].map(async (slug) => {
        const sha = shaOf.get(`${slug}.md`);
        return [slug, subgenreName(slug, sha ? await text(sha) : undefined)] as const;
      }),
    );
    return new Map(pairs);
  }

  return {
    async overview(): Promise<SubgenreOverview[]> {
      const { files } = await resolve();
      const all = await names();
      return Promise.all(
        [...files].map(async ([slug, sha]) => lightOverviewRow(slug, await text(sha), all)),
      );
    },

    async snapshot(slug: string): Promise<Snapshot> {
      const { files } = await resolve();
      const sha = SLUG_RE.test(slug) ? files.get(slug) : undefined;
      if (!sha) throw new CurateError(404, `no track file for "${slug}"`);
      const [body, all] = await Promise.all([text(sha), names()]);
      return buildSnapshot(slug, body, sha, all);
    },

    async ref() {
      const { ref, fallback } = await resolve();
      return { name: ref, fallback };
    },

    async file(slug) {
      const { files } = await resolve();
      const sha = SLUG_RE.test(slug) ? files.get(slug) : undefined;
      if (!sha) throw new CurateError(404, `no track file for "${slug}"`);
      return { sha, text: await text(sha) };
    },

    async allFiles() {
      const { files } = await resolve();
      return new Map(
        await Promise.all([...files].map(async ([slug, sha]) => [slug, await text(sha)] as const)),
      );
    },

    names,

    async readDir(dir, ext) {
      const { ref } = await resolve();
      const entries = (await list(ref, dir)) ?? [];
      const picked = entries.filter((e) => e.path.endsWith(ext) && !e.path.startsWith('_'));
      return new Map(
        await Promise.all(
          picked.map(
            async (e) =>
              [e.path.slice(0, -ext.length), { sha: e.sha, text: await text(e.sha) }] as const,
          ),
        ),
      );
    },

    async rawFile(path) {
      const { ref } = await resolve();
      const res = await gh(
        `/contents/${path}?ref=${encodeURIComponent(ref)}`,
        'application/vnd.github.raw+json',
      );
      if (res.status === 404) return undefined;
      if (!res.ok) throw failed(`reading ${path}`, res);
      return res.text();
    },

    tokenExpires: () => expires,

    async ping() {
      const res = await gh('');
      if (!res.ok) throw failed('checking the repository', res);
    },
  };
}
