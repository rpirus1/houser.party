/**
 * Disk side of curation (W1-12). Reads and writes `content/tracks/<slug>.yaml` (or the directory
 * in `HOUSER_CURATE_DIR`, which the e2e uses for a temp copy of a fixture). Node only: it is
 * reachable solely through the dev-server middleware (`vite-plugin.ts`), never from a build.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { planAction, summarize, type CurateAction, type CurateSummary } from '../../core/curate';
import type { Track } from '../../core/content-schema';
import {
  YamlEditError,
  appendTrack,
  applyPlan,
  openTrackDoc,
  rawTrack,
  readTracks,
  removeTrack,
  renderDoc,
} from './yaml-edit';

export class CurateError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface SubgenreInfo {
  slug: string;
  name: string;
}
export interface SubgenreOverview extends SubgenreInfo {
  summary: CurateSummary;
}
export interface Snapshot extends SubgenreInfo {
  summary: CurateSummary;
  tracks: Track[];
  /** Every subgenre with a track file, for the "Belongs to" menu. */
  subgenres: SubgenreInfo[];
}

export interface CurateStore {
  overview(): Promise<SubgenreOverview[]>;
  snapshot(slug: string): Promise<Snapshot>;
  act(slug: string, id: string, action: CurateAction): Promise<Snapshot>;
}

export interface StoreOptions {
  /** Directory holding `<slug>.yaml` files. */
  tracksDir: string;
  /** Directory holding `subgenres/<slug>.md`, for display names. Optional. */
  contentDir?: string;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const titleize = (slug: string) =>
  slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export function createCurateStore({ tracksDir, contentDir }: StoreOptions): CurateStore {
  const fileOf = (slug: string) => path.join(tracksDir, `${slug}.yaml`);

  async function slugs(): Promise<string[]> {
    const names = await fs.readdir(tracksDir);
    return names
      .filter((n) => n.endsWith('.yaml') && !n.startsWith('_'))
      .map((n) => n.slice(0, -'.yaml'.length))
      .filter((s) => SLUG_RE.test(s))
      .sort();
  }

  async function nameOf(slug: string): Promise<string> {
    if (contentDir) {
      try {
        const head = (await fs.readFile(path.join(contentDir, 'subgenres', `${slug}.md`), 'utf8'))
          .split(/\r?\n/, 12)
          .join('\n');
        const m = /^name:\s*(.+?)\s*$/m.exec(head);
        if (m?.[1]) return m[1].replace(/^(['"])(.*)\1$/, '$2');
      } catch {
        // no content file: fall through to the slug
      }
    }
    return titleize(slug);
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

  async function write(slug: string, original: string, doc: ReturnType<typeof openTrackDoc>) {
    const next = renderDoc(doc, original);
    if (next === original) return;
    // Write to a temp file and rename, so a crash never leaves half a file in git's working tree.
    const tmp = `${fileOf(slug)}.${process.pid}.tmp`;
    await fs.writeFile(tmp, next, 'utf8');
    await fs.rename(tmp, fileOf(slug));
  }

  async function snapshot(slug: string): Promise<Snapshot> {
    await requireSlug(slug);
    const all = await slugs();
    const { doc } = await load(slug);
    const tracks = readTracks(doc);
    return {
      slug,
      name: await nameOf(slug),
      summary: summarize(tracks, slug, new Set(all)),
      tracks,
      subgenres: await Promise.all(all.map(async (s) => ({ slug: s, name: await nameOf(s) }))),
    };
  }

  // Edits are serialised: two quick key presses must not read the same file state.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };

  return {
    async overview() {
      const all = await slugs();
      const known = new Set(all);
      return Promise.all(
        all.map(async (slug) => {
          const { doc } = await load(slug);
          return {
            slug,
            name: await nameOf(slug),
            summary: summarize(readTracks(doc), slug, known),
          };
        }),
      );
    },

    snapshot,

    act: (slug, id, action) =>
      serial(async () => {
        await requireSlug(slug);
        const source = await load(slug);
        const track = readTracks(source.doc).find((t) => t.id === id);
        const raw = rawTrack(source.doc, id);
        if (!track || !raw) throw new CurateError(404, `no track "${id}" in ${slug}.yaml`);

        const plan = planAction(track, slug, action);

        if (plan.moveTo !== undefined) {
          const to = plan.moveTo;
          if (to === slug) throw new CurateError(400, 'the track is already in this subgenre');
          await requireSlug(to);
          const target = await load(to);
          if (readTracks(target.doc).some((t) => t.id === id)) {
            throw new CurateError(409, `"${id}" is already in ${to}.yaml`);
          }
          const moved: Record<string, unknown> = {
            ...raw,
            status: plan.status,
            labels: plan.labels,
          };
          if (plan.notes === undefined) delete moved['notes'];
          else moved['notes'] = plan.notes;
          // Target first: if the second write fails the track is duplicated (validate-content
          // flags that) rather than lost.
          appendTrack(target.doc, moved);
          await write(to, target.text, target.doc);
          removeTrack(source.doc, id);
        } else {
          applyPlan(source.doc, id, plan);
        }
        await write(slug, source.text, source.doc);
        return snapshot(slug);
      }),
  };
}
