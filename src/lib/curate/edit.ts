/**
 * The pure half of curation writes (W1-12, P-01b): given the texts of track files, work out which
 * files change and to what. No disk, no network, no `node:*`. `FileStore` (disk) and the Worker's
 * `GitHubWriter` both call these, so a rule changed here changes both.
 *
 * Every result is in the file layout order (approved in rank order, then candidates, then
 * rejected; D36), through the YAML Document so comments and quoting survive.
 */
import {
  isReorder,
  planAction,
  reorderTracks,
  type CurateAction,
  type CurateStatus,
} from '../../core/curate';
import type { Track } from '../../core/content-schema';
import { KnownTracks, type DeezerTrackDetail } from '../../../scripts/lib/candidates';
import { AddTrackError, buildAddedTrack } from './add-track';
import { CurateError, SLUG_RE, parseFile } from './snapshot';
import {
  appendTrack,
  applyPlan,
  normalizeDoc,
  rawTrack,
  readTracks,
  removeTrack,
  renderDoc,
  setTrackOrder,
} from './yaml-edit';

/** One file that must change: its text as read, and the text to write. */
export interface FileChange {
  slug: string;
  original: string;
  next: string;
}

export interface ActEdit {
  /** Files to write, in the order to write them (a move: target first). Unchanged files are left out. */
  changes: FileChange[];
  /** Rank before the action; only for reorder actions. */
  fromRank?: number;
  /** Set for `move`. */
  moved?: { to: string; status: CurateStatus };
}

/** Reads the current text of a track file; throws `CurateError(404)` when there is none. */
export type ReadFile = (slug: string) => Promise<string>;

type Doc = ReturnType<typeof parseFile>;

function render(slug: string, original: string, doc: Doc): FileChange | null {
  normalizeDoc(doc);
  const next = renderDoc(doc, original);
  return next === original ? null : { slug, original, next };
}

const compact = (list: (FileChange | null)[]): FileChange[] =>
  list.filter((c): c is FileChange => c !== null);

/** Applies one curation action to `id` in the `slug` file. */
export async function editAct(
  read: ReadFile,
  slug: string,
  id: string,
  action: CurateAction,
): Promise<ActEdit> {
  const original = await read(slug);
  const doc = parseFile(slug, original);
  const tracks = readTracks(doc);
  const track = tracks.find((t) => t.id === id);
  const raw = rawTrack(doc, id);
  if (!track || !raw) throw new CurateError(404, `no track "${id}" in ${slug}.yaml`);

  if (isReorder(action)) {
    const res = reorderTracks(tracks, id, action);
    if (!res) throw new CurateError(409, 'only approved tracks have a rank');
    setTrackOrder(
      doc,
      res.tracks.map((t) => t.id),
    );
    return { changes: compact([render(slug, original, doc)]), fromRank: res.from };
  }

  const plan = planAction(track, slug, action);
  if (plan.moveTo === undefined) {
    applyPlan(doc, id, plan);
    return { changes: compact([render(slug, original, doc)]) };
  }

  const to = plan.moveTo;
  if (to === slug) throw new CurateError(400, 'the track is already in this subgenre');
  if (!SLUG_RE.test(to)) throw new CurateError(404, `no track file for "${to}"`);
  const targetText = await read(to);
  const target = parseFile(to, targetText);
  if (readTracks(target).some((t) => t.id === id)) {
    throw new CurateError(409, `"${id}" is already in ${to}.yaml`);
  }
  // Same data, status and notes; only the curator label points at the target now.
  const copy: Record<string, unknown> = { ...raw, status: plan.status, labels: plan.labels };
  if (plan.notes === undefined) delete copy['notes'];
  else copy['notes'] = plan.notes;
  // Target first: a store that writes files one by one then duplicates a track rather than losing
  // it if the second write fails (validate-content flags that). GitHub writes both in one commit.
  appendTrack(target, copy);
  removeTrack(doc, id);
  return {
    changes: compact([render(to, targetText, target), render(slug, original, doc)]),
    moved: { to, status: plan.status },
  };
}

/** Where a song already is (by Deezer id, ISRC or artist + title, in any file), if anywhere. */
export function findExisting(
  files: ReadonlyMap<string, string>,
  probe: {
    deezerId?: number | undefined;
    isrc?: string | undefined;
    artist: string;
    title: string;
  },
): { slug: string; status: string } | undefined {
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
  for (const [slug, text] of files) {
    const known = new KnownTracks();
    const tracks = readTracks(parseFile(slug, text));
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

/**
 * Adds a Deezer track to the `slug` file. `files` holds every track file (ids and duplicates are
 * checked across all of them).
 */
export function editAdd(
  files: ReadonlyMap<string, string>,
  slug: string,
  detail: DeezerTrackDetail,
  opts: { approve?: boolean; confidence?: number },
): { change: FileChange; added: string } {
  const original = files.get(slug);
  if (original === undefined) throw new CurateError(404, `no track file for "${slug}"`);
  const taken = new Set<string>();
  for (const [s, text] of files) {
    for (const t of readTracks(parseFile(s, text))) taken.add(t.id);
  }
  let track: Track;
  try {
    track = buildAddedTrack(detail, { slug, taken, ...opts });
  } catch (e) {
    if (e instanceof AddTrackError) throw new CurateError(e.status, e.message);
    throw e;
  }
  const dup = findExisting(files, {
    deezerId: track.providers.deezer_id,
    isrc: track.providers.isrc,
    artist: track.artist_display,
    title: track.title,
  });
  if (dup) throw new CurateError(409, `Already in ${dup.slug}.yaml (${dup.status})`);

  const doc = parseFile(slug, original);
  appendTrack(doc, track as unknown as Record<string, unknown>);
  const change = render(slug, original, doc);
  if (!change) throw new CurateError(500, 'adding the track changed nothing');
  return { change, added: track.id };
}
