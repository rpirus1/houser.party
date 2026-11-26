/**
 * Match score (BRIEF §8): cosine similarity of centred DNA blended with subgenre-mix overlap,
 * expressed 0–100 with human-readable reasons.
 *
 * Everything is unrounded except the API boundary: `MatchResult.score` is an integer and the
 * numbers inside reason texts use one decimal. Reason order and selection are deterministic
 * (ties broken by slug or by dimension order), so the same inputs always give the same output.
 */
import {
  DIMENSIONS,
  DNA_MID,
  compareSlugs,
  normalizeMix,
  type Dimension,
  type Dna,
  type SubgenreMix,
} from './types';

/** Share of the score from DNA similarity when both sides have a mix; the rest is mix overlap. */
export const DNA_WEIGHT = 0.6;

/** Minimum shared share (Σ min term) for a subgenre to be named as a reason. */
const SHARED_SUBGENRE_MIN = 0.15;
/** Both centred values must be at least this far from 5, on the same side, to be a trait. */
const TRAIT_MIN_DISTANCE = 2;
/** ... and at most this far apart from each other. */
const TRAIT_MAX_GAP = 2;
/** Smallest per-dimension gap worth calling the main difference. */
const DIFFERENCE_MIN_GAP = 3;
const MAX_SHARED_SUBGENRES = 2;
const MAX_SHARED_TRAITS = 2;

/** Low / high pole phrases, from the BRIEF §8 table. */
const TRAIT_PHRASES: Readonly<Record<Dimension, readonly [low: string, high: string]>> = {
  tempo: ['slower tempo', 'faster tempo'],
  groove: ['straight groove', 'swung groove'],
  percussion: ['synthetic drums', 'organic percussion'],
  melody: ['loop-based', 'melodic'],
  vocals: ['mostly instrumental', 'vocal-led'],
  energy: ['laid-back energy', 'peak-time energy'],
};

export interface MatchInput {
  readonly dna: Dna;
  /** Optional: a taste DNA may have no mix. Empty counts as missing. */
  readonly mix?: SubgenreMix;
}

export interface MatchOptions {
  /** Display names by slug for reason texts. Falls back to the slug with dashes as spaces. */
  readonly names?: Readonly<Record<string, string>>;
}

export type MatchReason =
  | { readonly kind: 'summary'; readonly text: string }
  | {
      readonly kind: 'shared-subgenre';
      readonly subgenre: string;
      /** min(a share, b share), unrounded. */
      readonly share: number;
      readonly text: string;
    }
  | {
      readonly kind: 'shared-trait';
      readonly dimension: Dimension;
      readonly pole: 'low' | 'high';
      readonly text: string;
    }
  | {
      readonly kind: 'main-difference';
      readonly dimension: Dimension;
      /** Unrounded values; the text shows them with one decimal. */
      readonly a: number;
      readonly b: number;
      readonly text: string;
    };

export interface MatchResult {
  /** Integer 0–100. The only rounded number. */
  readonly score: number;
  /** DNA cosine mapped from [−1, 1] to [0, 1]. */
  readonly dnaScore: number;
  /** Σ min share in [0, 1], or `null` when either side has no mix. */
  readonly mixOverlap: number | null;
  /** Summary first, then shared subgenres, shared traits, main difference. */
  readonly reasons: readonly MatchReason[];
}

const centred = (dna: Dna): number[] => DIMENSIONS.map((d) => dna[d] - DNA_MID);

/**
 * Cosine similarity of the two DNAs after centring on 5, in [−1, 1]. Centring makes "low" and
 * "high" opposite directions rather than all vectors pointing the same way.
 *
 * An all-midpoint DNA has no direction: it scores 1 against another all-midpoint DNA and 0
 * (neutral) against anything else.
 */
export function dnaSimilarity(a: Dna, b: Dna): number {
  const va = centred(a);
  const vb = centred(b);
  let dot = 0;
  let na = 0;
  let nb = 0;
  va.forEach((x, i) => {
    const y = vb[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  });
  if (na === 0 && nb === 0) return 1;
  if (na === 0 || nb === 0) return 0;
  return Math.min(1, Math.max(-1, dot / Math.sqrt(na * nb)));
}

/** Σ min(share) over subgenres after normalising both mixes, in [0, 1]. 0 if either is empty. */
export function mixOverlap(a: SubgenreMix, b: SubgenreMix): number {
  return sharedShares(normalizeMix(a), normalizeMix(b)).reduce((sum, [, s]) => sum + s, 0);
}

function sharedShares(a: SubgenreMix, b: SubgenreMix): [string, number][] {
  const out: [string, number][] = [];
  for (const [slug, share] of Object.entries(a)) {
    const other = b[slug];
    if (other !== undefined) out.push([slug, Math.min(share, other)]);
  }
  return out;
}

const displayName = (slug: string, names?: Readonly<Record<string, string>>) =>
  names?.[slug] ?? slug.replace(/-/g, ' ');

/** Match two DNAs (and mixes, when both have one) into a 0–100 score with reasons. */
export function matchScore(a: MatchInput, b: MatchInput, options: MatchOptions = {}): MatchResult {
  const dnaScore = (dnaSimilarity(a.dna, b.dna) + 1) / 2;
  const mixA = normalizeMix(a.mix ?? {});
  const mixB = normalizeMix(b.mix ?? {});
  const hasMix = Object.keys(mixA).length > 0 && Object.keys(mixB).length > 0;
  const overlap = hasMix ? mixOverlap(mixA, mixB) : null;
  const combined = overlap === null ? dnaScore : DNA_WEIGHT * dnaScore + (1 - DNA_WEIGHT) * overlap;
  const score = Math.min(100, Math.max(0, Math.round(100 * combined)));

  const reasons: MatchReason[] = [summaryReason(score)];
  if (hasMix) reasons.push(...sharedSubgenreReasons(mixA, mixB, options.names));
  reasons.push(...sharedTraitReasons(a.dna, b.dna));
  const difference = mainDifferenceReason(a.dna, b.dna);
  if (difference) reasons.push(difference);

  return { score, dnaScore, mixOverlap: overlap, reasons };
}

function summaryReason(score: number): MatchReason {
  const text =
    score >= 80
      ? 'Very close in sound'
      : score >= 60
        ? 'Similar sound'
        : score >= 40
          ? 'Some common ground'
          : 'Different sound';
  return { kind: 'summary', text };
}

function sharedSubgenreReasons(
  a: SubgenreMix,
  b: SubgenreMix,
  names?: Readonly<Record<string, string>>,
): MatchReason[] {
  return sharedShares(a, b)
    .filter(([, share]) => share >= SHARED_SUBGENRE_MIN)
    .sort(([sa, x], [sb, y]) => y - x || compareSlugs(sa, sb))
    .slice(0, MAX_SHARED_SUBGENRES)
    .map(([subgenre, share]) => ({
      kind: 'shared-subgenre',
      subgenre,
      share,
      text: `Both draw on ${displayName(subgenre, names)}`,
    }));
}

function sharedTraitReasons(a: Dna, b: Dna): MatchReason[] {
  const traits: { dimension: Dimension; pole: 'low' | 'high'; strength: number }[] = [];
  for (const dimension of DIMENSIONS) {
    const ca = a[dimension] - DNA_MID;
    const cb = b[dimension] - DNA_MID;
    const sameSide = Math.sign(ca) === Math.sign(cb);
    const distinctive = Math.abs(ca) >= TRAIT_MIN_DISTANCE && Math.abs(cb) >= TRAIT_MIN_DISTANCE;
    if (sameSide && distinctive && Math.abs(ca - cb) <= TRAIT_MAX_GAP) {
      traits.push({
        dimension,
        pole: ca > 0 ? 'high' : 'low',
        strength: (Math.abs(ca) + Math.abs(cb)) / 2,
      });
    }
  }
  // Array.prototype.sort is stable, so equal strengths keep DIMENSIONS order.
  return traits
    .sort((x, y) => y.strength - x.strength)
    .slice(0, MAX_SHARED_TRAITS)
    .map(({ dimension, pole }) => ({
      kind: 'shared-trait',
      dimension,
      pole,
      text: `Shared trait: ${TRAIT_PHRASES[dimension][pole === 'low' ? 0 : 1]}`,
    }));
}

function mainDifferenceReason(a: Dna, b: Dna): MatchReason | null {
  let best: Dimension | null = null;
  let bestGap = DIFFERENCE_MIN_GAP;
  for (const dimension of DIMENSIONS) {
    const gap = Math.abs(a[dimension] - b[dimension]);
    // Strict > keeps the first dimension on ties; the initial value enforces the minimum.
    if (gap > bestGap || (best === null && gap >= bestGap)) {
      best = dimension;
      bestGap = gap;
    }
  }
  if (best === null) return null;
  return {
    kind: 'main-difference',
    dimension: best,
    a: a[best],
    b: b[best],
    text: `Main difference: ${best} (${a[best].toFixed(1)} vs ${b[best].toFixed(1)})`,
  };
}
