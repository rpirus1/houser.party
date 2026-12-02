/** What the game screens need to know about a subgenre, plus helpers shared by daily and practice. */
import type { Dna } from '../../core/types';

export interface SubgenreInfo {
  slug: string;
  name: string;
  dna: Dna;
  /** Middle of its BPM range, for the Star's motion (120 when unknown). */
  bpm?: number;
}

/** Key for a pair of subgenres in the `compare` map: slugs sorted, joined with `|`. */
export const pairKey = (a: string, b: string): string => [a, b].sort().join('|');

const NEUTRAL_DNA: Dna = { tempo: 5, groove: 5, percussion: 5, melody: 5, vocals: 5, energy: 5 };

/** Lookup by slug; an unknown slug (a subgenre removed since the game was built) shows its slug. */
export function makeInfo(subgenres: readonly SubgenreInfo[]): (slug: string) => SubgenreInfo {
  return (slug) => subgenres.find((x) => x.slug === slug) ?? { slug, name: slug, dna: NEUTRAL_DNA };
}

/** DNA by slug, for taste signals; `undefined` for an unknown subgenre. */
export function makeDnaLookup(
  subgenres: readonly SubgenreInfo[],
): (slug: string) => Dna | undefined {
  return (slug) => subgenres.find((x) => x.slug === slug)?.dna;
}
