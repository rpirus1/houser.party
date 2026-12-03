/**
 * Disk side of curation (W1-12). Reads and writes `content/tracks/<slug>.yaml` (or the directory
 * in `HOUSER_CURATE_DIR`, which the e2e uses for a temp copy of a fixture). Node only: it is
 * reachable solely through the dev-server middleware (`vite-plugin.ts`), never from a build.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  isReorder,
  normalizeOrder,
  planAction,
  rankOf,
  reorderTracks,
  type CurateStatus,
} from '../../core/curate';
import type { Track } from '../../core/content-schema';
import { KnownTracks } from '../../../scripts/lib/candidates';
import { AddTrackError, buildAddedTrack, type SearchHit, type SearchResponse } from './add-track';
import type { DeezerLookup } from './deezer-lookup';
import {
  CurateError,
  SLUG_RE,
  buildOverviewRow,
  buildSnapshot,
  subgenreName,
  trackSlugs,
  type ActResult,
  type CurateStore,
  type Snapshot,
} from './snapshot';
import {
  YamlEditError,
  appendTrack,
  applyPlan,
  normalizeDoc,
  openTrackDoc,
  rawTrack,
  readTracks,
  removeTrack,
  renderDoc,
  setTrackOrder,
} from './yaml-edit';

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

  async function load(slug: string) {
    const text = await fs.readFile(fileOf(slug), 'utf8');
    try {
      return { text, doc: openTrackDoc(text) };
    } catch (e) {
      if (e instanceof YamlEditError) throw new CurateError(500, `${slug}.yaml: ${e.message}`);
      throw e;
    }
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
   * Saves a document that was read as `original`. Every write applies the file layout rule
   * (approved in rank order, then candidates, then rejected) through the Document, so comments
   * and quoting survive. The file is re-read right before the rename: an edit made by another
   * program since our read is refused, not overwritten.
   */
  async function write(slug: string, original: string, doc: ReturnType<typeof openTrackDoc>) {
    normalizeDoc(doc);
    const next = renderDoc(doc, original);
    if (next === original) return;
    if ((await fs.readFile(fileOf(slug), 'utf8')) !== original) {
      throw new CurateError(
        409,
        `${slug}.yaml changed on disk while saving. Nothing was saved: reload the page, then repeat the change.`,
        'stale',
      );
    }
    // Write to a temp file and rename, so a crash never leaves half a file in git's working tree.
    const tmp = `${fileOf(slug)}.${process.pid}.tmp`;
    await fs.writeFile(tmp, next, 'utf8');
    await fs.rename(tmp, fileOf(slug));
  }

  async function snapshot(slug: string): Promise<Snapshot> {
    await requireSlug(slug);
    const { text } = await load(slug);
    return buildSnapshot(slug, text, versionOf(text), await names());
  }

  /** Where a song already is (by Deezer id, ISRC or artist + title, in any file), if anywhere. */
  async function findExisting(probe: {
    deezerId?: number | undefined;
    isrc?: string | undefined;
    artist: string;
    title: string;
  }): Promise<{ slug: string; status: string } | undefined> {
    const asTrack = {
      id: '',
      title: probe.title,
      artist_display: probe.artist,
      providers: {
        ...(probe.deezerId !== undefined ? { deezer_id: probe.deezerId } : {}),
        ...(probe.isrc ? { isrc: probe.isrc } : {}),
      },
      labels: [],
      status: 'candidate',
    } as Track;
    for (const slug of await slugs()) {
      const known = new KnownTracks();
      const tracks = readTracks((await load(slug)).doc);
      for (const t of tracks) known.add(t);
      if (!known.has(asTrack)) continue;
      const hit = tracks.find(
        (t) =>
          (probe.deezerId !== undefined && t.providers.deezer_id === probe.deezerId) ||
          (probe.isrc && t.providers.isrc === probe.isrc) ||
          (t.title === probe.title && t.artist_display === probe.artist),
      );
      return { slug, status: hit?.status ?? 'candidate' };
    }
    return undefined;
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
        [...all.keys()].map(async (slug) => buildOverviewRow(slug, (await load(slug)).text, all)),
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
      for (const h of res.hits) {
        const already = await findExisting({ deezerId: h.id, artist: h.artist, title: h.title });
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

        const taken = new Set<string>();
        for (const s of await slugs()) {
          for (const t of readTracks((await load(s)).doc)) taken.add(t.id);
        }
        let track;
        try {
          track = buildAddedTrack(detail, { slug, taken, ...opts });
        } catch (e) {
          if (e instanceof AddTrackError) throw new CurateError(e.status, e.message);
          throw e;
        }
        const dup = await findExisting({
          deezerId: track.providers.deezer_id,
          isrc: track.providers.isrc,
          artist: track.artist_display,
          title: track.title,
        });
        if (dup) throw new CurateError(409, `Already in ${dup.slug}.yaml (${dup.status})`);

        const target = await load(slug);
        checkVersion(slug, target.text, opts.version);
        appendTrack(target.doc, track as unknown as Record<string, unknown>);
        await write(slug, target.text, target.doc);
        return { ...(await snapshot(slug)), added: track.id };
      }),

    act: (slug, id, action, opts = {}) =>
      serial(async () => {
        await requireSlug(slug);
        const source = await load(slug);
        checkVersion(slug, source.text, opts.version);
        const tracks = readTracks(source.doc);
        const track = tracks.find((t) => t.id === id);
        const raw = rawTrack(source.doc, id);
        if (!track || !raw) throw new CurateError(404, `no track "${id}" in ${slug}.yaml`);

        let fromRank: number | undefined;
        let moved: { to: string; status: CurateStatus } | undefined;

        if (isReorder(action)) {
          const res = reorderTracks(tracks, id, action);
          if (!res) throw new CurateError(409, 'only approved tracks have a rank');
          fromRank = res.from;
          setTrackOrder(
            source.doc,
            res.tracks.map((t) => t.id),
          );
        } else {
          const plan = planAction(track, slug, action);
          if (plan.moveTo !== undefined) {
            const to = plan.moveTo;
            if (to === slug) throw new CurateError(400, 'the track is already in this subgenre');
            await requireSlug(to);
            const target = await load(to);
            if (readTracks(target.doc).some((t) => t.id === id)) {
              throw new CurateError(409, `"${id}" is already in ${to}.yaml`);
            }
            // Same data, status and notes; only the curator label points at the target now.
            const copy: Record<string, unknown> = {
              ...raw,
              status: plan.status,
              labels: plan.labels,
            };
            if (plan.notes === undefined) delete copy['notes'];
            else copy['notes'] = plan.notes;
            // Target first: if the second write fails the track is duplicated (validate-content
            // flags that) rather than lost. The write puts it at the end of the target's group.
            appendTrack(target.doc, copy);
            await write(to, target.text, target.doc);
            removeTrack(source.doc, id);
            moved = { to, status: plan.status };
          } else {
            applyPlan(source.doc, id, plan);
          }
        }
        await write(slug, source.text, source.doc);

        const result: ActResult = await snapshot(slug);
        const rank = rankOf(result.tracks, id);
        if (rank !== undefined && moved === undefined) result.rank = rank;
        if (fromRank !== undefined) result.fromRank = fromRank;
        if (moved) {
          const landed = normalizeOrder(readTracks((await load(moved.to)).doc));
          const at = rankOf(landed, id);
          result.moved = {
            slug: moved.to,
            name: await nameOf(moved.to),
            status: moved.status,
            ...(at === undefined ? {} : { rank: at }),
          };
        }
        return result;
      }),
  };
}
