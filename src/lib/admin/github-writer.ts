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
import { parsePairSlug } from '../../core/compare';
import {
  SOURCES_FILE,
  addSource,
  readSources,
  removeSource,
  type SourceRef,
} from '../curate/sources';
import { setCompareTrack, type Side } from './compare-edit';
import { buildCompareRow, scanner, topPlayable, type CompareRow } from './compare-rows';
import { scanTracks } from '../curate/known-index';
import { compare, ensureBranch, headOf, readBranch } from './branch';
import { createGh, ghFailed, logRefusal, type Gh } from './github-api';
import { createGitHubStore, type GitHubStore } from './github-store';

const TRACKS_DIR = 'content/tracks';
const COMPARE_DIR = 'content/comparisons';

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
  /** Every published comparison with the track each side plays and the choices. */
  compareRows(): Promise<CompareRow[]>;
  /** The Deezer playlists and albums saved for a subgenre (content/tracks/_sources.yaml). */
  sources(slug: string): Promise<SourceRef[]>;
  /** Adds or removes one saved playlist or album: one commit, or none when nothing changes. */
  editSources(
    slug: string,
    change: { add: SourceRef } | { remove: { kind: SourceRef['kind']; id: number } },
  ): Promise<SourceRef[]>;
  /** Sets (`track` = an id) or clears (`null`: follow #1) one side of a comparison: one commit. */
  setCompareTrack(
    pair: string,
    side: Side,
    track: string | null,
    o?: { version?: string | undefined },
  ): Promise<CompareRow>;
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
        path: c.path ?? `${TRACKS_DIR}/${c.slug}.yaml`,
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

    async compareRows() {
      const store = await this.reader();
      const [comps, tracks] = await Promise.all([
        store.readDir(COMPARE_DIR, '.md'),
        store.allFiles(),
      ]);
      const rows: CompareRow[] = [];
      const scan = scanner(tracks);
      for (const [slug, f] of comps) {
        const row = buildCompareRow(slug, f.text, f.sha, tracks, scan);
        if (row) rows.push(row);
      }
      return rows.sort((x, y) => x.slug.localeCompare(y.slug));
    },

    async sources(slug) {
      const store = await this.reader();
      return readSources(await store.rawFile(`${TRACKS_DIR}/${SOURCES_FILE}`), slug);
    },

    async editSources(slug, change) {
      const path = `${TRACKS_DIR}/${SOURCES_FILE}`;
      const { result } = await write(
        () =>
          commitMessage(
            slug,
            'add' in change ? `add ${change.add.kind}` : `remove ${change.remove.kind}`,
            String('add' in change ? change.add.id : change.remove.id),
          ),
        async (store) => {
          const original = await store.rawFile(path);
          let next: string;
          try {
            next =
              'add' in change
                ? addSource(original, slug, change.add)
                : removeSource(original, slug, change.remove.kind, change.remove.id);
          } catch (e) {
            throw new CurateError(422, e instanceof Error ? e.message : 'cannot save the source');
          }
          return {
            changes:
              next === (original ?? '')
                ? []
                : [{ slug: '_sources', path, original: original ?? '', next }],
            list: readSources(next, slug),
          };
        },
      );
      return result.list;
    },

    async setCompareTrack(pair, side, track, o = {}) {
      const slugs = parsePairSlug(pair);
      if (!slugs) throw new CurateError(404, `no comparison "${pair}"`);
      const sub = side === 'a' ? slugs.a : slugs.b;
      const { result, store, blobs } = await write(
        () => commitMessage('compare', `${pair} side ${side}`, track ?? 'follow #1'),
        async (store) => {
          const f = (await store.readDir(COMPARE_DIR, '.md')).get(pair);
          if (!f) throw new CurateError(404, `no comparison "${pair}"`);
          if (o.version !== undefined && o.version !== f.sha) throw stale(`${pair}.md`);
          if (track !== null) {
            const top = topPlayable(scanTracks((await store.file(sub)).text));
            if (!top.some((t) => t.id === track)) {
              throw new CurateError(
                422,
                `"${track}" is not one of the published tracks (top 10) of ${sub}.`,
              );
            }
          }
          const next = setCompareTrack(f.text, side, track);
          return {
            changes:
              next === f.text
                ? []
                : [{ slug: pair, path: `${COMPARE_DIR}/${pair}.md`, original: f.text, next }],
            text: next,
            sha: f.sha,
          };
        },
      );
      const sides = new Map<string, string>();
      for (const s of new Set([slugs.a, slugs.b])) sides.set(s, (await store.file(s)).text);
      const row = buildCompareRow(pair, result.text, blobs.get(pair) ?? result.sha, sides);
      if (!row) throw new CurateError(500, `${pair}.md has no readable front-matter`);
      return row;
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
