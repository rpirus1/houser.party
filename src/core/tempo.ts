import { DNA_MAX } from './types';

/** BPM that maps to tempo 0 (BRIEF §8). */
export const TEMPO_BPM_MIN = 110;
/** BPM that maps to tempo 10 (BRIEF §8). */
export const TEMPO_BPM_MAX = 135;

/**
 * Map a real BPM linearly onto the 0–10 tempo dimension over 110–135 BPM, clamped. Not rounded.
 *
 * Returns `null` when the BPM is unknown: Deezer reports `0` for "no BPM", and NaN, negative or
 * infinite values are treated the same. Callers then fall back to the subgenre tempo.
 */
export function bpmToTempo(bpm: number | null | undefined): number | null {
  if (bpm == null || !Number.isFinite(bpm) || bpm <= 0) return null;
  const t = (bpm - TEMPO_BPM_MIN) / (TEMPO_BPM_MAX - TEMPO_BPM_MIN);
  return Math.min(1, Math.max(0, t)) * DNA_MAX;
}
