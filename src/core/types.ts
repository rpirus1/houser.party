/**
 * Sound DNA types (BRIEF §8). Every subgenre, track, artist, lineup and user shares the same
 * six dimensions on a 0–10 scale.
 *
 * Values are kept at full float precision everywhere in `src/core`. Round only at API
 * boundaries (storage, display) with {@link roundDna}; see `src/core/README.md`.
 */

export const DIMENSIONS = ['tempo', 'groove', 'percussion', 'melody', 'vocals', 'energy'] as const;

export type Dimension = (typeof DIMENSIONS)[number];

/** Six named dimensions, each 0–10. */
export type Dna = Readonly<Record<Dimension, number>>;

/**
 * Subgenre slug → share. Normalised mixes (from {@link normalizeMix}) have only positive shares
 * that sum to 1. Functions that take a mix accept un-normalised weights unless they say otherwise.
 */
export type SubgenreMix = Readonly<Record<string, number>>;

export const DNA_MIN = 0;
export const DNA_MAX = 10;
/** Midpoint of the scale; DNA is centred on it before cosine similarity. */
export const DNA_MID = 5;

/** A DNA with every dimension set to `value`. */
export function uniformDna(value: number): Dna {
  return mapDna(() => value);
}

/** Build a DNA by computing each dimension. */
export function mapDna(fn: (dim: Dimension) => number): Dna {
  return {
    tempo: fn('tempo'),
    groove: fn('groove'),
    percussion: fn('percussion'),
    melody: fn('melody'),
    vocals: fn('vocals'),
    energy: fn('energy'),
  };
}

/** Type guard: an object with all six dimensions as finite numbers in 0–10. */
export function isDna(value: unknown): value is Dna {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return DIMENSIONS.every((dim) => {
    const v = record[dim];
    return typeof v === 'number' && Number.isFinite(v) && v >= DNA_MIN && v <= DNA_MAX;
  });
}

/** Clamp every dimension into 0–10. NaN becomes the midpoint. */
export function clampDna(dna: Dna): Dna {
  return mapDna((dim) => {
    const v = dna[dim];
    if (Number.isNaN(v)) return DNA_MID;
    return Math.min(DNA_MAX, Math.max(DNA_MIN, v));
  });
}

/** Boundary rounding for storage and display. Default: one decimal. */
export function roundDna(dna: Dna, decimals = 1): Dna {
  const factor = 10 ** decimals;
  return mapDna((dim) => Math.round(dna[dim] * factor) / factor);
}

/**
 * Normalise weights into shares that sum to 1. Zero, negative and non-finite weights are
 * dropped; if nothing is left the result is an empty mix.
 */
export function normalizeMix(weights: Readonly<Record<string, number>>): SubgenreMix {
  const usable = Object.entries(weights).filter(([, w]) => Number.isFinite(w) && w > 0);
  const total = usable.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return {};
  return Object.fromEntries(usable.map(([slug, w]) => [slug, w / total]));
}

/** Mix entries sorted by share (descending), ties broken by slug (ascending). Deterministic. */
export function mixEntries(mix: SubgenreMix): [string, number][] {
  return Object.entries(mix).sort(([sa, a], [sb, b]) => b - a || compareSlugs(sa, sb));
}

/** Locale-independent string order, so results never depend on the runtime's locale. */
export function compareSlugs(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
