/**
 * Disk side of curation (W1-12). Reads and writes `content/tracks/<slug>.yaml` (or the directory
 * in `HOUSER_CURATE_DIR`, which the e2e uses for a temp copy of a fixture). Node only: it is
 * reachable solely through the dev-server middleware (`vite-plugin.ts`), never from a build.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { normalizeOrder, rankOf } from '../../core/curate';
import type { SearchHit, SearchResponse } from './add-track';
import { editAct, editAdd, findExisting as findIn, type FileChange } from './edit';
import type { DeezerLookup } from './deezer-lookup';
import {
  CurateError,
  SLUG_RE,
  buildOverviewRow,
  buildSnapshot,
  parseFile,
  subgenreName,
  trackSlugs,
  type ActResult,
  type CurateStore,
  type Snapshot,
} from './snapshot';
import { readTracks } from './yaml-edit';

// The contract and the snapshot logic live in `snapshot.ts` (Node-free, shared with the Worker's
// GitHubStore); re-exported so existing imports keep working.
export { CurateError, SLUG_RE } from './snapshot';
export type {
  ActResult,
  CurateStore,
  MovedTo,
  ReadStore,
  Snapshot,
  SubgenreInfo,
  SubgenreOverview,
  WriteOptions,
} from './snapshot';

export interface StoreOptions {
  /** Directory holding `<slug>.yaml` files. */
  tracksDir: string;
  /** Directory holding `subgenres/<slug>.md`, for display names. Optional. */
  contentDir?: string;
  /** Deezer access for "Add a track". Without it those calls answer 501. */
  lookup?: DeezerLookup;
}

export function createCurateStore({ tracksDir, contentDir, lookup }: StoreOptions): CurateStore {
  const fileOf = (slug: string) => path.join(tracksDir, `${slug}.yaml`);

  async function slugs(): Promise<string[]> {
    return trackSlugs(await fs.readdir(tracksDir));
  }

  async function nameOf(slug: string): Promise<string> {
    let markdown: string | undefined;
    if (contentDir) {
      try {
        markdown = await fs.readFile(path.join(contentDir, 'subgenres', `${slug}.md`), 'utf8');
      } catch {
        // no content file: fall through to the slug
      }
    }
    return subgenreName(slug, markdown);
  }

  async function names(): Promise<Map<string, string>> {
    const all = await slugs();
    return new Map(await Promise.all(all.map(async (s) => [s, await nameOf(s)] as const)));
  }

  async function requireSlug(slug: string): Promise<void> {
    if (!SLUG_RE.test(slug) || !(await slugs()).includes(slug)) {
      throw new CurateError(404, `no track file for "${slug}"`);
    }
  }

  async function text(slug: string): Promise<string> {
    await requireSlug(slug);
    return fs.readFile(fileOf(slug), 'utf8');
  }

  /** Opaque token for "has this file changed since I read it". */
  const versionOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16);

  /** Refuses a write based on a page that is older than the file on disk. */
  function checkVersion(slug: string, text: string, version: string | undefined) {
    if (version === undefined || version === versionOf(text)) return;
    throw new CurateError(
      409,
      `${slug}.yaml changed on disk since this page loaded (edited elsewhere?). Nothing was saved: reload the page, then repeat the change.`,
      'stale',
    );
  }

  /**
   * Saves the files an edit changed (layout rule already applied by `edit.ts`). Each file is
   * re-read right before the rename: an edit made by another program since our read is refused,
   * not overwritten.
   */
  async function write(changes: readonly FileChange[]) {
    for (const c of changes) {
      if ((await fs.readFile(fileOf(c.slug), 'utf8')) !== c.original) {
        throw new CurateError(
          409,
          `${c.slug}.yaml changed on disk while saving. Nothing was saved: reload the page, then repeat the change.`,
          'stale',
        );
      }
    }
    for (const c of changes) {
      // Write to a temp file and rename, so a crash never leaves half a file in git's working tree.
      const tmp = `${fileOf(c.slug)}.${process.pid}.tmp`;
      await fs.writeFile(tmp, c.next, 'utf8');
      await fs.rename(tmp, fileOf(c.slug));
    }
  }

  async function allFiles(): Promise<Map<string, string>> {
    return new Map(
      await Promise.all((await slugs()).map(async (s) => [s, await text(s)] as const)),
    );
  }

  async function snapshot(slug: string): Promise<Snapshot> {
    await requireSlug(slug);
    const body = await text(slug);
    return buildSnapshot(slug, body, versionOf(body), await names());
  }

  const needLookup = (): DeezerLookup => {
    if (!lookup) throw new CurateError(501, 'Deezer lookup is not configured');
    return lookup;
  };
  const deezerError = (e: unknown) =>
    e instanceof CurateError
      ? e
      : new CurateError(502, `Deezer: ${e instanceof Error ? e.message : String(e)}`);

  // Edits are serialised: two quick key presses must not read the same file state.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };

  return {
    async overview() {
      const all = await names();
      return Promise.all(
        [...all.keys()].map(async (slug) => buildOverviewRow(slug, await text(slug), all)),
      );
    },

    snapshot,

    async search(input) {
      let res: SearchResponse;
      try {
        res = await needLookup().search(input);
      } catch (e) {
        throw deezerError(e);
      }
      const hits: SearchHit[] = [];
      const files = await allFiles();
      for (const h of res.hits) {
        const already = findIn(files, { deezerId: h.id, artist: h.artist, title: h.title });
        hits.push(already ? { ...h, already } : h);
      }
      return { ...res, hits };
    },

    addTrack: (slug, deezerId, opts) =>
      serial(async () => {
        await requireSlug(slug);
        let detail;
        try {
          detail = await needLookup().detail(deezerId);
        } catch (e) {
          throw deezerError(e);
        }
        if (!detail) throw new CurateError(404, `No Deezer track ${deezerId}`);

        const files = await allFiles();
        checkVersion(slug, files.get(slug) ?? '', opts.version);
        const { change, added } = editAdd(files, slug, detail, opts);
        await write([change]);
        return { ...(await snapshot(slug)), added };
      }),

    act: (slug, id, action, opts = {}) =>
      serial(async () => {
        await requireSlug(slug);
        checkVersion(slug, await text(slug), opts.version);
        const edit = await editAct(text, slug, id, action);
        await write(edit.changes);

        const result: ActResult = await snapshot(slug);
        const rank = rankOf(result.tracks, id);
        if (rank !== undefined && edit.moved === undefined) result.rank = rank;
        if (edit.fromRank !== undefined) result.fromRank = edit.fromRank;
        if (edit.moved) {
          const landed = normalizeOrder(
            readTracks(parseFile(edit.moved.to, await text(edit.moved.to))),
          );
          const at = rankOf(landed, id);
          result.moved = {
            slug: edit.moved.to,
            name: await nameOf(edit.moved.to),
            status: edit.moved.status,
            ...(at === undefined ? {} : { rank: at }),
          };
        }
        return result;
      }),
  };
}
