/**
 * Curation rules (W1-12, W2-16). Pure: given a track and an action, say what the track becomes.
 * The dev server turns the plan into minimal YAML edits (`src/lib/curate/`); the island uses the
 * same helpers to show counts and ranks. D17 decides which approved tracks the game may use.
 *
 * Rank contract (W2-15): the rank of a track is its position among the `approved` entries of
 * `content/tracks/<slug>.yaml`; the first approved entry is #1. The file layout is approved
 * (in rank order), then candidates, then rejected: `normalizeOrder` enforces it.
 */
import type { SubgenreLabel } from './dna';
import { gameEligibility } from './eligibility';

/** Label source used for Ruslan's own judgement. */
export const CURATOR_SOURCE = 'curator';
/** Slider default: above the D17 floor (0.8) so a plain "approve" is game-eligible. */
export const DEFAULT_CONFIDENCE = 0.9;
/** Approved reference tracks wanted per subgenre. */
export const TARGET_APPROVED = 10;
/** How many of the ranked tracks are published on the subgenre page (ranks 1..10). */
export const PUBLISHED_COUNT = 10;

export type CurateStatus = 'candidate' | 'approved' | 'rejected';

/** The label shape stored in the YAML (source is required there). */
export interface TrackLabel {
  subgenre: string;
  confidence: number;
  source: string;
}

/** The parts of a track curation reads and changes. */
export interface CurateTrack {
  id: string;
  status: CurateStatus;
  labels: readonly TrackLabel[];
  notes?: string | undefined;
}

/** Changes the rank of an approved track. `toRank` is 1-based and clamped to the approved list. */
export type ReorderAction =
  { type: 'reorder'; toRank: number } | { type: 'up' } | { type: 'down' } | { type: 'top' };

export type CurateAction =
  | ReorderAction
  | { type: 'approve'; confidence?: number }
  | { type: 'reject' }
  /** Back to `candidate`, dropping this subgenre's curator label. */
  | { type: 'reset' }
  | { type: 'note'; notes: string }
  /** The track belongs to another subgenre: it moves to that file, keeping status and data. */
  | { type: 'move'; to: string };

export interface CuratePlan {
  status: CurateStatus;
  labels: TrackLabel[];
  /** `undefined` = no notes. */
  notes: string | undefined;
  /** Set for `move`: the subgenre whose file receives the track. */
  moveTo?: string;
}

/** Rounds to 2 decimals and keeps it inside 0..1; NaN falls back to the default. */
export function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CONFIDENCE;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

const isCurator = (l: TrackLabel, subgenre: string) =>
  l.source === CURATOR_SOURCE && l.subgenre === subgenre;

/** The curator label this track has for `subgenre`, if any. */
export function curatorLabel(
  labels: readonly TrackLabel[],
  subgenre: string,
): TrackLabel | undefined {
  return labels.find((l) => isCurator(l, subgenre));
}

function withCurator(labels: readonly TrackLabel[], subgenre: string, confidence: number) {
  const next: TrackLabel = { subgenre, confidence, source: CURATOR_SOURCE };
  return curatorLabel(labels, subgenre)
    ? labels.map((l) => (isCurator(l, subgenre) ? next : { ...l }))
    : [...labels.map((l) => ({ ...l })), next];
}

/**
 * What `track` (listed in the `slug` file) becomes after `action`.
 *
 * - approve: status `approved`, curator label for `slug` added or updated (confidence clamped).
 * - reject: status `rejected`, labels untouched.
 * - reset: status `candidate`, this subgenre's curator label removed.
 * - note: only the notes change; blank text removes them.
 * - move: the copy for the target file keeps the status and every other field; its curator label
 *   for `slug` becomes a label for the target with the same confidence (the default when there
 *   was none). Where it lands in the target's order is `normalizeOrder`'s job (approved: the end
 *   of the approved block).
 * - reorder / up / down / top: fields do not change; the store reorders the file
 *   (`reorderTracks`).
 */
export function planAction(track: CurateTrack, slug: string, action: CurateAction): CuratePlan {
  const labels = track.labels.map((l) => ({ ...l }));
  switch (action.type) {
    case 'approve':
      return {
        status: 'approved',
        labels: withCurator(labels, slug, clampConfidence(action.confidence ?? DEFAULT_CONFIDENCE)),
        notes: track.notes,
      };
    case 'reject':
      return { status: 'rejected', labels, notes: track.notes };
    case 'reset':
      return {
        status: 'candidate',
        labels: labels.filter((l) => !isCurator(l, slug)),
        notes: track.notes,
      };
    case 'note': {
      const text = action.notes.trim();
      return { status: track.status, labels, notes: text === '' ? undefined : text };
    }
    case 'move': {
      const own = curatorLabel(labels, slug);
      let next: TrackLabel[];
      if (curatorLabel(labels, action.to)) next = labels.filter((l) => !isCurator(l, slug));
      else if (own) {
        next = labels.map((l) => (isCurator(l, slug) ? { ...l, subgenre: action.to } : l));
      } else next = withCurator(labels, action.to, DEFAULT_CONFIDENCE);
      return { status: track.status, labels: next, notes: track.notes, moveTo: action.to };
    }
    case 'reorder':
    case 'up':
    case 'down':
    case 'top':
      return { status: track.status, labels, notes: track.notes };
  }
}

export const isReorder = (a: CurateAction): a is ReorderAction =>
  a.type === 'reorder' || a.type === 'up' || a.type === 'down' || a.type === 'top';

const STATUS_ORDER: Record<CurateStatus, number> = { approved: 0, candidate: 1, rejected: 2 };

/**
 * The file layout: approved tracks first (rank order), then candidates, then rejected. A stable
 * partition: the relative order inside each group is kept, so ranks never change. A track whose
 * status just changed lands at the end of its new group (a newly approved track: rank last).
 */
export function normalizeOrder<T extends { status: CurateStatus }>(tracks: readonly T[]): T[] {
  return tracks
    .map((t, i) => ({ t, i }))
    .sort((x, y) => STATUS_ORDER[x.t.status] - STATUS_ORDER[y.t.status] || x.i - y.i)
    .map((x) => x.t);
}

/** 1-based rank of `id` among the approved tracks (in list order), or `undefined`. */
export function rankOf(
  tracks: readonly { id: string; status: CurateStatus }[],
  id: string,
): number | undefined {
  let rank = 0;
  for (const t of tracks) {
    if (t.status !== 'approved') continue;
    rank += 1;
    if (t.id === id) return rank;
  }
  return undefined;
}

export interface ReorderResult<T> {
  /** The whole list, normalized, with the track at its new rank. */
  tracks: T[];
  /** Rank before and after (1-based). Equal when nothing moved. */
  from: number;
  to: number;
}

/**
 * Moves an approved track to a new rank. `reorder` takes the final 1-based rank (clamped to
 * 1..approved count), `up`/`down` move one place (stopping at the ends), `top` goes to #1.
 * Returns `undefined` when `id` is not an approved track.
 */
export function reorderTracks<T extends { id: string; status: CurateStatus }>(
  tracks: readonly T[],
  id: string,
  action: ReorderAction,
): ReorderResult<T> | undefined {
  const ordered = normalizeOrder(tracks);
  const approved = ordered.filter((t) => t.status === 'approved');
  const index = approved.findIndex((t) => t.id === id);
  if (index < 0) return undefined;
  let target: number;
  switch (action.type) {
    case 'up':
      target = index - 1;
      break;
    case 'down':
      target = index + 1;
      break;
    case 'top':
      target = 0;
      break;
    case 'reorder':
      target = Number.isFinite(action.toRank) ? Math.trunc(action.toRank) - 1 : index;
      break;
  }
  target = Math.min(approved.length - 1, Math.max(0, target));
  const moving = approved[index] as T;
  const rest = approved.filter((_, i) => i !== index);
  rest.splice(target, 0, moving);
  return {
    tracks: [...rest, ...ordered.filter((t) => t.status !== 'approved')],
    from: index + 1,
    to: target + 1,
  };
}

export interface CurateSummary {
  candidate: number;
  approved: number;
  rejected: number;
  /** Approved tracks the daily game may use for this subgenre (D17). */
  eligible: number;
  target: number;
}

/** Whether an approved track in the `slug` file is a valid D17 game answer for `slug`. */
export function isGameEligible(
  track: Pick<CurateTrack, 'status' | 'labels'>,
  slug: string,
  known?: ReadonlySet<string>,
): boolean {
  if (track.status !== 'approved') return false;
  const labels: SubgenreLabel[] = track.labels.map((l) => ({
    subgenre: l.subgenre,
    confidence: l.confidence,
    source: l.source as SubgenreLabel['source'],
  }));
  const e = gameEligibility(labels, known ? { knownSubgenres: known } : {});
  return e.eligible && e.answer === slug;
}

export function summarize(
  tracks: readonly Pick<CurateTrack, 'status' | 'labels'>[],
  slug: string,
  known?: ReadonlySet<string>,
): CurateSummary {
  const s: CurateSummary = {
    candidate: 0,
    approved: 0,
    rejected: 0,
    eligible: 0,
    target: TARGET_APPROVED,
  };
  for (const t of tracks) {
    s[t.status] += 1;
    if (isGameEligible(t, slug, known)) s.eligible += 1;
  }
  return s;
}

/**
 * Drag and drop: the final 1-based rank for dragging `dragId` and dropping it just before (or
 * just after) `overId`, among the ranked ids `rankedIds` (rank order). `undefined` when the drop
 * would not change anything (onto itself, or next to where it already is) or an id is unknown.
 */
export function dropRank(
  rankedIds: readonly string[],
  dragId: string,
  overId: string,
  after: boolean,
): number | undefined {
  const from = rankedIds.indexOf(dragId);
  if (from < 0 || dragId === overId) return undefined;
  const rest = rankedIds.filter((id) => id !== dragId);
  const over = rest.indexOf(overId);
  if (over < 0) return undefined;
  const to = over + (after ? 1 : 0);
  return to === from ? undefined : to + 1;
}
