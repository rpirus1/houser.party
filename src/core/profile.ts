/**
 * User profiles. Two separate things (decision D14):
 *
 * - **Taste DNA**: what the user likes, from likes and "I'd go" reactions. Feeds the match score.
 * - **Ear profile**: how well the user recognises each subgenre in the game. Never feeds taste;
 *   a match explanation may cite it.
 *
 * No function here reads one to update the other. All state is immutable: updates return new
 * objects. Values are unrounded.
 */
import { compareSlugs, mapDna, normalizeMix, type Dna, type SubgenreMix } from './types';

// ---------------------------------------------------------------------------------------------
// Taste DNA
// ---------------------------------------------------------------------------------------------

export type TasteSignalKind = 'like' | 'id-go';

export interface TasteSignal {
  readonly kind: TasteSignalKind;
  /** DNA of the liked track, or of the lineup the user would go to. */
  readonly dna: Dna;
  /** Its subgenre mix, if known. */
  readonly mix?: SubgenreMix;
}

export interface TasteState {
  /** Decayed running mean, `null` until the first signal. */
  readonly dna: Dna | null;
  /** Decayed running mean of signal mixes (normalised), empty until a signal has a mix. */
  readonly mix: SubgenreMix;
  /** Decayed total weight behind `dna`. */
  readonly weight: number;
  /** Decayed total weight behind `mix` (only signals that had a mix). */
  readonly mixWeight: number;
  /** Number of signals applied (not decayed). */
  readonly count: number;
}

export interface TasteOptions {
  /** Multiplier applied to the existing weight before each new signal, in (0, 1]. */
  readonly decay?: number;
  /** Weight per signal kind; missing kinds use {@link TASTE_SIGNAL_WEIGHTS}. */
  readonly weights?: Partial<Readonly<Record<TasteSignalKind, number>>>;
}

/** With 0.9, a signal ten reactions old counts about a third as much as the newest one. */
export const TASTE_DECAY = 0.9;
export const TASTE_SIGNAL_WEIGHTS: Readonly<Record<TasteSignalKind, number>> = {
  like: 1,
  'id-go': 1,
};

export const EMPTY_TASTE: TasteState = Object.freeze({
  dna: null,
  mix: Object.freeze({}),
  weight: 0,
  mixWeight: 0,
  count: 0,
});

/**
 * Apply one signal: `new = (decay·W·old + w·signal) / (decay·W + w)`.
 * A signal whose kind has weight ≤ 0 leaves the state unchanged (same object).
 *
 * @throws RangeError if `decay` is not in (0, 1].
 */
export function updateTaste(
  state: TasteState,
  signal: TasteSignal,
  options: TasteOptions = {},
): TasteState {
  const decay = options.decay ?? TASTE_DECAY;
  if (!(decay > 0 && decay <= 1)) throw new RangeError(`decay must be in (0, 1], got ${decay}`);
  const w = options.weights?.[signal.kind] ?? TASTE_SIGNAL_WEIGHTS[signal.kind];
  if (!(w > 0)) return state;

  const oldWeight = state.weight * decay;
  const weight = oldWeight + w;
  const prev = state.dna;
  const dna = prev
    ? mapDna((d) => (oldWeight * prev[d] + w * signal.dna[d]) / weight)
    : mapDna((d) => signal.dna[d]);

  let { mix, mixWeight } = state;
  const signalMix = normalizeMix(signal.mix ?? {});
  if (Object.keys(signalMix).length > 0) {
    const oldMixWeight = mixWeight * decay;
    mixWeight = oldMixWeight + w;
    const sums: Record<string, number> = {};
    for (const [slug, share] of Object.entries(mix)) sums[slug] = oldMixWeight * share;
    for (const [slug, share] of Object.entries(signalMix)) {
      sums[slug] = (sums[slug] ?? 0) + w * share;
    }
    mix = normalizeMix(sums);
  }

  return { dna, mix, weight, mixWeight, count: state.count + 1 };
}

/** Fold signals, oldest first, from {@link EMPTY_TASTE}. */
export function tasteFromSignals(
  signals: readonly TasteSignal[],
  options: TasteOptions = {},
): TasteState {
  return signals.reduce((state, s) => updateTaste(state, s, options), EMPTY_TASTE);
}

// ---------------------------------------------------------------------------------------------
// Ear profile
// ---------------------------------------------------------------------------------------------

export interface EarStat {
  readonly correct: number;
  readonly total: number;
}

/** Subgenre slug (the round's true answer) → counts. */
export type EarProfile = Readonly<Record<string, EarStat>>;

export interface EarSummaryEntry extends EarStat {
  readonly subgenre: string;
  /** correct / total, unrounded. */
  readonly accuracy: number;
}

export const EMPTY_EAR_PROFILE: EarProfile = Object.freeze({});

/** Record one game answer against the round's true subgenre. Returns a new profile. */
export function recordAnswer(profile: EarProfile, subgenre: string, correct: boolean): EarProfile {
  const prev = profile[subgenre] ?? { correct: 0, total: 0 };
  return {
    ...profile,
    [subgenre]: { correct: prev.correct + (correct ? 1 : 0), total: prev.total + 1 },
  };
}

/** Accuracy in [0, 1], or `null` if the subgenre has no attempts. */
export function earAccuracy(profile: EarProfile, subgenre: string): number | null {
  const stat = profile[subgenre];
  return stat && stat.total > 0 ? stat.correct / stat.total : null;
}

/**
 * Subgenres with at least `minAttempts` attempts (default 1), sorted by accuracy (desc), then
 * attempts (desc), then slug. Deterministic.
 */
export function earSummary(
  profile: EarProfile,
  options: { readonly minAttempts?: number } = {},
): EarSummaryEntry[] {
  const minAttempts = Math.max(1, options.minAttempts ?? 1);
  return Object.entries(profile)
    .filter(([, s]) => s.total >= minAttempts)
    .map(([subgenre, s]) => ({ subgenre, ...s, accuracy: s.correct / s.total }))
    .sort(
      (x, y) =>
        y.accuracy - x.accuracy || y.total - x.total || compareSlugs(x.subgenre, y.subgenre),
    );
}
