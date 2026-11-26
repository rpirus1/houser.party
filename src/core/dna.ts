/**
 * Track, mix and average DNA (BRIEF §8). Pure, unrounded. Missing data returns `null` (DNA) or an
 * empty mix rather than a made-up value, so callers decide the fallback.
 */
import { bpmToTempo } from './tempo';
import {
  DIMENSIONS,
  mapDna,
  mixEntries,
  normalizeMix,
  uniformDna,
  type Dimension,
  type Dna,
  type SubgenreMix,
} from './types';

/** Mirrors `track_subgenre.source` in `migrations/0001_init.sql`. */
export type LabelSource = 'discogs' | 'curator' | 'community' | 'model';

/** One `track_subgenre` row: a subgenre label with a confidence in 0–1. */
export interface SubgenreLabel {
  readonly subgenre: string;
  readonly confidence: number;
  readonly source?: LabelSource;
}

export type SubgenreDnas = Readonly<Record<string, Dna>>;

export interface WeightedDna {
  readonly dna: Dna;
  /** Defaults to 1. Zero, negative and non-finite weights are skipped. */
  readonly weight?: number;
}

export interface WeightedMix {
  readonly mix: SubgenreMix;
  /** Defaults to 1. Zero, negative and non-finite weights are skipped. */
  readonly weight?: number;
}

const usableWeight = (w: number | undefined): number | null => {
  const weight = w ?? 1;
  return Number.isFinite(weight) && weight > 0 ? weight : null;
};

/**
 * Turn labels into a normalised subgenre mix weighted by confidence.
 *
 * - A subgenre labelled by several sources counts once, at its highest confidence.
 * - Labels with confidence ≤ 0 or NaN are ignored.
 * - With `known`, labels for subgenres outside it are ignored.
 */
export function labelsToMix(
  labels: readonly SubgenreLabel[],
  known?: ReadonlySet<string>,
): SubgenreMix {
  const best = new Map<string, number>();
  for (const { subgenre, confidence } of labels) {
    if (!(confidence > 0)) continue;
    if (known && !known.has(subgenre)) continue;
    best.set(subgenre, Math.max(best.get(subgenre) ?? 0, confidence));
  }
  return normalizeMix(Object.fromEntries(best));
}

/** Largest share in the mix; ties go to the alphabetically first slug. `null` for an empty mix. */
export function primarySubgenre(mix: SubgenreMix): string | null {
  const first = mixEntries(normalizeMix(mix))[0];
  return first ? first[0] : null;
}

/**
 * Share-weighted mean of subgenre DNAs. Subgenres without a DNA in `subgenreDnas` are dropped and
 * the remaining shares renormalised. `null` if no share is left.
 */
export function mixToDna(mix: SubgenreMix, subgenreDnas: SubgenreDnas): Dna | null {
  const items: WeightedDna[] = [];
  for (const [slug, share] of Object.entries(mix)) {
    const dna = subgenreDnas[slug];
    if (dna) items.push({ dna, weight: share });
  }
  return averageDna(items);
}

/**
 * Track DNA: the confidence-weighted DNA of its subgenre labels, with tempo replaced by the real
 * BPM when known (see {@link bpmToTempo}). Unknown subgenres are ignored.
 *
 * Returns `null` when no label points at a known subgenre. A BPM alone is not enough for a DNA.
 */
export function trackDna(
  labels: readonly SubgenreLabel[],
  subgenreDnas: SubgenreDnas,
  bpm?: number | null,
): Dna | null {
  const mix = labelsToMix(labels, new Set(Object.keys(subgenreDnas)));
  const dna = mixToDna(mix, subgenreDnas);
  if (!dna) return null;
  const tempo = bpmToTempo(bpm);
  return tempo === null ? dna : { ...dna, tempo };
}

/**
 * Weighted mean of DNAs, per dimension. Used for artist → lineup DNA and similar roll-ups.
 * `null` for an empty list or when no weight is usable.
 */
export function averageDna(items: readonly WeightedDna[]): Dna | null {
  const sums: Record<Dimension, number> = { ...uniformDna(0) };
  let total = 0;
  for (const { dna, weight } of items) {
    const w = usableWeight(weight);
    if (w === null) continue;
    total += w;
    for (const d of DIMENSIONS) sums[d] += w * dna[d];
  }
  if (total === 0) return null;
  return mapDna((d) => sums[d] / total);
}

/**
 * Weighted mean of mixes. Each mix is normalised first, so a mix's weight is not affected by how
 * its shares were scaled. Empty mixes and unusable weights are skipped. Result is normalised.
 */
export function averageMix(items: readonly WeightedMix[]): SubgenreMix {
  const sums: Record<string, number> = {};
  for (const { mix, weight } of items) {
    const w = usableWeight(weight);
    if (w === null) continue;
    for (const [slug, share] of Object.entries(normalizeMix(mix))) {
      sums[slug] = (sums[slug] ?? 0) + w * share;
    }
  }
  return normalizeMix(sums);
}
