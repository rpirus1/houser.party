/**
 * Game eligibility (decision D17): a track is game-eligible only if a `curator` label has
 * confidence ≥ 0.8 and no conflicting curator label exists. Discogs disagreement flags it for
 * review but does not block it.
 */
import type { SubgenreLabel } from './dna';
import { compareSlugs } from './types';

/** Minimum confidence for the curator label that becomes the game answer. */
export const CURATOR_MIN_CONFIDENCE = 0.8;
/**
 * A second curator label on another subgenre at or above this confidence makes the answer
 * ambiguous, so it counts as conflicting. Weaker secondary labels ("a hint of organic") are fine.
 */
export const CONFLICT_MIN_CONFIDENCE = 0.5;

export type IneligibleReason =
  'no-curator-label' | 'low-confidence' | 'conflicting-curator-label' | 'unknown-subgenre';

export interface Eligibility {
  readonly eligible: boolean;
  /** The subgenre the game asks for; `null` when not eligible. */
  readonly answer: string | null;
  /** Empty when eligible; otherwise every reason that applies, in a fixed order. */
  readonly reasons: readonly IneligibleReason[];
  /** Discogs has labels for this track and none is the top curator subgenre. */
  readonly needsReview: boolean;
}

export interface EligibilityOptions {
  /** When given, curator labels for subgenres outside this set make the track ineligible. */
  readonly knownSubgenres?: ReadonlySet<string>;
}

const usable = (l: SubgenreLabel) => Number.isFinite(l.confidence) && l.confidence > 0;

export function gameEligibility(
  labels: readonly SubgenreLabel[],
  options: EligibilityOptions = {},
): Eligibility {
  const { knownSubgenres } = options;
  const reasons: IneligibleReason[] = [];
  const curator = labels
    .filter((l) => l.source === 'curator' && usable(l))
    .sort((a, b) => b.confidence - a.confidence || compareSlugs(a.subgenre, b.subgenre));

  const top = curator[0];
  if (!top) {
    return { eligible: false, answer: null, reasons: ['no-curator-label'], needsReview: false };
  }

  if (top.confidence < CURATOR_MIN_CONFIDENCE) reasons.push('low-confidence');
  if (curator.some((l) => l.subgenre !== top.subgenre && l.confidence >= CONFLICT_MIN_CONFIDENCE)) {
    reasons.push('conflicting-curator-label');
  }
  if (knownSubgenres && curator.some((l) => !knownSubgenres.has(l.subgenre))) {
    reasons.push('unknown-subgenre');
  }

  const discogs = labels.filter((l) => l.source === 'discogs' && usable(l));
  const needsReview = discogs.length > 0 && !discogs.some((l) => l.subgenre === top.subgenre);

  const eligible = reasons.length === 0;
  return { eligible, answer: eligible ? top.subgenre : null, reasons, needsReview };
}
