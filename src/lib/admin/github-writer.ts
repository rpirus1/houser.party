/**
 * Write side of curation on GitHub (P-01b, D60). Every change the panel makes is one commit on the
 * `curation` branch, made through the Git Data API (blobs → tree → commit → ref). The rules are
 * the pure ones in `src/lib/curate/edit.ts`, the same the dev-server curation uses, so a track file
 * ends up byte-for-byte the same whichever way it was edited.
 *
 *   - A move is ONE commit that touches both files (D29 wrote two files; D60 replaces that).
 *   - Stale writes: the client sends the blob sha it loaded (`version`). If the file at the
 *     branch head has another sha, the answer is 409 `stale`.
 *   - The ref is moved fast-forward only. If someone else committed in between (422), the edit is
 *     redone once on the new head; a second loss is a 409.
 *   - Reads inside a write are pinned to the head commit sha, so one write sees one state.
 *
 * Subrequests (50 on the Workers free plan): ref lookups (2–4), tree listing, the files read,
 * names (up to 16 for a cold isolate), then 3 + one per file to commit. About 30 for an approve,
 * about 45 for "add a track" in the worst, cold case.
 */
import { normalizeOrder, rankOf, TARGET_APPROVED, type CurateAction } from '../../core/curate';
import type { SearchHit, SearchResponse } from '../curate/add-track';
import type { DeezerLookup } from '../curate/deezer-lookup';
import { editAct, editAdd, type ActEdit, type FileChange } from '../curate/edit';
import { buildExistingIndex } from '../curate/known-index';
import {
  CurateError,
  buildSnapshot,
  parseFile,
  type ActResult,
  type CurateStore,
  type Snapshot,
} from '../curate/snapshot';
import { readTracks } from '../curate/yaml-edit';
import { compare, ensureBranch, headOf, readBranch } from './branch';
import { createGh, ghFailed, logRefusal, type Gh } from './github-api';
import { createGitHubStore, type GitHubStore } from './github-store';

const TRACKS_DIR = 'content/tracks';

export interface GitHubWriterOptions {
  repo: string;
  token: string;
  /** The curation branch (`curation`). */
  branch: string;
  fetch?: typeof fetch | undefined;
  /** Deezer access for "Add a track". Without it those calls answer 501. */
  lookup?: DeezerLookup | undefined;
}

export interface GitHubWriter extends CurateStore {
  /** The read store for the branch reads should use right now (curation, or main when published). */
  reader(): Promise<GitHubStore>;
}

/** The ref moved under us (422 on a fast-forward-only update). */
class RaceError extends Error {}

const stale = (what: string) =>
  new CurateError(
    409,
    `${what} changed on GitHub since this page loaded. Nothing was saved: reload the page, then repeat the change.`,
    'stale',
  );

/** `curate(deep-house): approve kerri-chandler-rain` */
export function commitMessage(slug: string, action: string, id: string, to?: string): string {
  return `curate(${slug}): ${action} ${id}${to ? ` to ${to}` : ''}`;
}

export function createGitHubWriter(opts: GitHubWriterOptions): GitHubWriter {
  const gh: Gh = createGh(opts);
  const storeAt = (ref: string) =>
    createGitHubStore({
      repo: opts.repo,
      token: opts.token,
      branch: ref,
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });

  const needLookup = (): DeezerLookup => {
    if (!opts.lookup) throw new CurateError(501, 'Deezer lookup is not configured');
    return opts.lookup;
  };
  const deezerError = (e: unknown) =>
    e instanceof CurateError
      ? e
      : new CurateError(502, `Deezer: ${e instanceof Error ? e.message : String(e)}`);

  /** blobs → tree → commit → fast-forward ref update. Returns the new blob sha of each file. */
  async function commit(
    head: string,
    changes: readonly FileChange[],
    message: string,
  ): Promise<Map<string, string>> {
    const blobs = new Map<string, string>();
    for (const c of changes) {
      const blob = await gh.json<{ sha: string }>('POST', '/git/blobs', 'saving a file', {
        content: c.next,
        encoding: 'utf-8',
      });
      blobs.set(c.slug, blob.sha);
    }
    const parent = await gh.json<{ tree: { sha: string } }>(
      'GET',
      `/git/commits/${head}`,
      'reading the branch head',
    );
    const tree = await gh.json<{ sha: string }>('POST', '/git/trees', 'saving the change', {
      base_tree: parent.tree.sha,
      tree: changes.map((c) => ({
        path: `${TRACKS_DIR}/${c.slug}.yaml`,
        mode: '100644',
        type: 'blob',
        sha: blobs.get(c.slug),
      })),
    });
    const made = await gh.json<{ sha: string }>('POST', '/git/commits', 'saving the change', {
      message,
      tree: tree.sha,
      parents: [head],
    });
    const res = await gh.call('PATCH', `/git/refs/heads/${encodeURIComponent(opts.branch)}`, {
      body: { sha: made.sha, force: false },
    });
    if (res.status === 422 || res.status === 409) {
      await logRefusal('moving the curation branch', res);
      // A race only if the branch is still there and moved on since we read it.
      const now = await headOf(gh, opts.branch);
      if (now !== null && now !== head) throw new RaceError();
      throw new CurateError(
        502,
        `GitHub refused to move the ${opts.branch} branch (${res.status}) although nothing else changed it. Nothing was saved; check the branch on GitHub.`,
      );
    }
    if (!res.ok) {
      await logRefusal('moving the curation branch', res);
      throw ghFailed('saving the change', res);
    }
    return blobs;
  }

  /**
   * Runs `edit` against the head of the branch and commits what it returns. On a lost ref race the
   * whole edit is redone once on the new head (re-reading, re-checking the version).
   */
  async function write<R extends { changes: FileChange[] }>(
    message: string | ((r: R) => string),
    edit: (store: GitHubStore) => Promise<R>,
  ): Promise<{ result: R; store: GitHubStore; blobs: Map<string, string> }> {
    for (let attempt = 0; ; attempt++) {
      const head = await ensureBranch(gh, opts.branch);
      const store = storeAt(head);
      const result = await edit(store);
      if (result.changes.length === 0) return { result, store, blobs: new Map() };
      try {
        const msg = typeof message === 'function' ? message(result) : message;
        return { result, store, blobs: await commit(head, result.changes, msg) };
      } catch (e) {
        if (!(e instanceof RaceError)) throw e;
        if (attempt >= 1) {
          throw new CurateError(
            409,
            'Another change was saved at the same moment. Nothing was saved: reload the page, then repeat the change.',
            'stale',
          );
        }
      }
    }
  }

  async function snapshotAfter(
    store: GitHubStore,
    slug: string,
    changes: readonly FileChange[],
    blobs: ReadonlyMap<string, string>,
  ): Promise<Snapshot> {
    const names = await store.names();
    const changed = changes.find((c) => c.slug === slug);
    if (!changed) {
      const f = await store.file(slug);
      return buildSnapshot(slug, f.text, f.sha, names);
    }
    return buildSnapshot(slug, changed.next, blobs.get(slug) ?? '', names);
  }

  async function checkVersion(store: GitHubStore, slug: string, version: string | undefined) {
    const f = await store.file(slug);
    if (version !== undefined && version !== f.sha) throw stale(`${slug}.yaml`);
    return f;
  }

  const actionName = (a: CurateAction) => a.type;

  return {
    async reader() {
      return storeAt(await readBranch(gh, opts.branch));
    },

    async overview() {
      return (await this.reader()).overview();
    },

    async snapshot(slug) {
      return (await this.reader()).snapshot(slug);
    },

    async search(input): Promise<SearchResponse> {
      let res: SearchResponse;
      try {
        res = await needLookup().search(input);
      } catch (e) {
        throw deezerError(e);
      }
      if (res.hits.length === 0) return res;
      // One index for all hits: scanning the files per hit was over the Workers CPU limit.
      const index = buildExistingIndex(await (await this.reader()).allFiles());
      const hits: SearchHit[] = res.hits.map((h) => {
        const already = index.find({ deezerId: h.id, artist: h.artist, title: h.title });
        return already ? { ...h, already } : h;
      });
      return { ...res, hits };
    },

    async addTrack(slug, deezerId, o) {
      let detail;
      try {
        detail = await needLookup().detail(deezerId);
      } catch (e) {
        throw deezerError(e);
      }
      if (!detail) throw new CurateError(404, `No Deezer track ${deezerId}`);
      const { result, store, blobs } = await write(
        (r: { changes: FileChange[]; added: string }) => commitMessage(slug, 'add', r.added),
        async (store) => {
          await checkVersion(store, slug, o.version);
          const { change, added } = editAdd(await store.allFiles(), slug, detail, o);
          return { changes: [change], added };
        },
      );
      return { ...(await snapshotAfter(store, slug, result.changes, blobs)), added: result.added };
    },

    async act(slug, id, action, o = {}): Promise<ActResult> {
      const { result, store, blobs } = await write<ActEdit>(
        (r) => commitMessage(slug, actionName(action), id, r.moved?.to),
        async (store) => {
          await checkVersion(store, slug, o.version);
          return editAct(async (s) => (await store.file(s)).text, slug, id, action);
        },
      );
      const snap: ActResult = await snapshotAfter(store, slug, result.changes, blobs);
      const rank = rankOf(snap.tracks, id);
      if (rank !== undefined && result.moved === undefined) snap.rank = rank;
      if (result.fromRank !== undefined) snap.fromRank = result.fromRank;
      if (result.moved) {
        const to = result.moved.to;
        const text = result.changes.find((c) => c.slug === to)?.next ?? (await store.file(to)).text;
        const at = rankOf(normalizeOrder(readTracks(parseFile(to, text))), id);
        snap.moved = {
          slug: to,
          name: (await store.names()).get(to) ?? to,
          status: result.moved.status,
          ...(at === undefined ? {} : { rank: at }),
        };
      }
      return snap;
    },
  };
}

/** Exposed for the status page and tests. */
export { compare, TARGET_APPROVED };
