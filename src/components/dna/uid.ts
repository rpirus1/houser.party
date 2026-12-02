/**
 * Ids for the SVG clip paths of `SoundDna`. A counter, not random, so builds are reproducible;
 * it only has to be unique within one page.
 */
let n = 0;
export function nextDnaId(): string {
  n += 1;
  return `dna${n}`;
}
