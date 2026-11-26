/**
 * Curation rules (W1-12). Pure: given a track and an action, say what the track becomes. The dev
 * server turns the plan into minimal YAML edits (`src/lib/curate/`); the island uses the same
 * helpers to show counts. D17 decides which approved tracks the game may use.
 */
import type { SubgenreLabel } from './dna';
import { gameEligibility } from './eligibility';

/** Label source used for Ruslan's own judgement. */
export const CURATOR_SOURCE = 'curator';
/** Slider default: above the D17 floor (0.8) so a plain "approve" is game-eligible. */
export const DEFAULT_CONFIDENCE = 0.9;
/** Approved reference tracks wanted per subgenre. */
export const TARGET_APPROVED = 10;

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

export type CurateAction =
  | { type: 'approve'; confidence?: number }
  | { type: 'reject' }
  /** Back to `candidate`, dropping this subgenre's curator label. */
  | { type: 'reset' }
  | { type: 'note'; notes: string }
  /** The track belongs to another subgenre: it moves to that file as a candidate. */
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
 * - move: the copy for the target file is a `candidate` with a curator label for the target
 *   (the judgement "this is X"); approving it there is a separate decision. Its curator label
 *   for `slug` is dropped.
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
      const kept = labels.filter((l) => !isCurator(l, slug));
      return {
        status: 'candidate',
        labels: curatorLabel(kept, action.to)
          ? kept
          : withCurator(kept, action.to, DEFAULT_CONFIDENCE),
        notes: track.notes,
        moveTo: action.to,
      };
    }
  }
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
