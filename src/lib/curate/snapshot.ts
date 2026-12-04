/**
 * The Node-free half of curation (W1-12, P-01a): the store contract and the logic that turns the
 * text of a track file into an overview row or a snapshot. `FileStore` (disk, `store.ts`) and
 * `GitHubStore` (`src/lib/admin/github-store.ts`, runs in the Worker) both build their answers
 * here, so the two can never drift apart. Nothing in this file touches `node:*`.
 */
import {
  normalizeOrder,
  summarize,
  type CurateAction,
  type CurateStatus,
  type CurateSummary,
} from '../../core/curate';
import type { Track } from '../../core/content-schema';
import type { SearchResponse } from './add-track';
import { YamlEditError, openTrackDoc, readTracks } from './yaml-edit';

export class CurateError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** `stale`: the file changed since the page loaded (the page offers a reload). */
    readonly code?: 'stale',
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
  /**
   * In file-layout order (`normalizeOrder`): approved in rank order, then candidates, then
   * rejected. The rank of a track is its position among the approved ones, so the list reads the
   * same before and after the first write normalizes the file.
   */
  tracks: Track[];
  /** Every subgenre with a track file, for the "Belongs to" menu. `_` files are left out. */
  subgenres: SubgenreInfo[];
  /**
   * Opaque token of the file this snapshot was read from. Writes send it back; a different
   * token means the file changed since the page loaded, and the write is refused. How it is made is
   * the store's business: a short text hash on disk, the git blob sha on GitHub.
   */
  version: string;
}

/** Where a moved track landed. */
export interface MovedTo {
  slug: string;
  name: string;
  status: CurateStatus;
  /** Rank in the target's list; only for an approved track. */
  rank?: number;
}

export interface ActResult extends Snapshot {
  /** Rank of the acted-on track after the action (approved tracks of this file only). */
  rank?: number;
  /** Rank before the action; only for reorder actions. */
  fromRank?: number;
  /** Set for `move`. */
  moved?: MovedTo;
}

export interface WriteOptions {
  /** The snapshot `version` the caller last saw; a mismatch refuses the write (409, `stale`). */
  version?: string | undefined;
}

/** What the admin panel can do before P-01b: look. */
export interface ReadStore {
  overview(): Promise<SubgenreOverview[]>;
  snapshot(slug: string): Promise<Snapshot>;
}

export interface CurateStore extends ReadStore {
  act(slug: string, id: string, action: CurateAction, opts?: WriteOptions): Promise<ActResult>;
  /** Deezer search for "Add a track"; each hit is marked if a track file already has the song. */
  search(input: string): Promise<SearchResponse>;
  /** Adds a Deezer track to the `slug` file; `added` in the result is the new track's id. */
  addTrack(
    slug: string,
    deezerId: number,
    opts: { approve?: boolean; confidence?: number } & WriteOptions,
  ): Promise<Snapshot & { added: string }>;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const titleize = (slug: string) =>
  slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/** Slugs of the track files in a directory listing: `<slug>.yaml`, `_` files left out (D36). */
export function trackSlugs(fileNames: readonly string[]): string[] {
  return fileNames
    .filter((n) => n.endsWith('.yaml') && !n.startsWith('_'))
    .map((n) => n.slice(0, -'.yaml'.length))
    .filter((s) => SLUG_RE.test(s))
    .sort();
}

/**
 * Display name from the head of `content/subgenres/<slug>.md` (its `name:` line); the title-cased
 * slug when the text is missing or has none.
 */
export function subgenreName(slug: string, markdown?: string): string {
  if (markdown !== undefined) {
    const head = markdown.split(/\r?\n/, 12).join('\n');
    const m = /^name:\s*(.+?)\s*$/m.exec(head);
    if (m?.[1]) return m[1].replace(/^(['"])(.*)\1$/, '$2');
  }
  return titleize(slug);
}

/** Parses a track file; a broken file is a 500 that names it. */
export function parseFile(slug: string, text: string) {
  try {
    return openTrackDoc(text);
  } catch (e) {
    if (e instanceof YamlEditError) throw new CurateError(500, `${slug}.yaml: ${e.message}`);
    throw e;
  }
}

/** `names` maps every slug that has a track file to its display name. */
export function buildOverviewRow(
  slug: string,
  text: string,
  names: ReadonlyMap<string, string>,
): SubgenreOverview {
  const tracks = readTracks(parseFile(slug, text));
  return {
    slug,
    name: names.get(slug) ?? titleize(slug),
    summary: summarize(tracks, slug, new Set(names.keys())),
  };
}

export function buildSnapshot(
  slug: string,
  text: string,
  version: string,
  names: ReadonlyMap<string, string>,
): Snapshot {
  const tracks = normalizeOrder(readTracks(parseFile(slug, text)));
  return {
    slug,
    name: names.get(slug) ?? titleize(slug),
    summary: summarize(tracks, slug, new Set(names.keys())),
    tracks,
    subgenres: [...names].map(([s, name]) => ({ slug: s, name })),
    version,
  };
}
