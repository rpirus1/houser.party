/**
 * Home listening strip (H-01): the pure parts. No DOM, no I/O.
 */

/** The subgenre strip's heading on phones (H-01: Ruslan picked "c1"). */
export const MOBILE_HEADING = (n: number): string => `Swipe through ${n} kinds of house.`;

/** From 768 px the heading never changes. */
export const DESKTOP_HEADING = (n: number): string => `${n} kinds of house. Each has a shape.`;

/**
 * The focused card: the one most visible inside the strip (ties go to the earlier card). When no
 * card is visible at all, the previous focus stays.
 */
export function pickFocused(ratios: readonly number[], previous = 0): number {
  let best = -1;
  let bestRatio = 0;
  ratios.forEach((r, i) => {
    if (r > bestRatio) {
      best = i;
      bestRatio = r;
    }
  });
  return best < 0 ? previous : best;
}

/** The card a finished clip advances to, or null after the last one. */
export function nextCard(index: number, count: number): number | null {
  return index + 1 < count ? index + 1 : null;
}

export function counterLabel(index: number, count: number): string {
  return `${index + 1} / ${count}`;
}

// PROTOTYPE: pick one before merge. Four looks for the playing card's progress, switchable with
// `?p=1|2|3|4` (default 1): 1 fill chip, 2 tracing outline, 3 thirty ticks, 4 print wipe.
export const PROGRESS_VARIANTS = ['1', '2', '3', '4'] as const;
export type ProgressVariant = (typeof PROGRESS_VARIANTS)[number];

export function parseProgressVariant(raw: string | null | undefined): ProgressVariant {
  return (PROGRESS_VARIANTS as readonly string[]).includes(raw ?? '')
    ? (raw as ProgressVariant)
    : '1';
}
// END PROTOTYPE

/** Share of the clip played, 0…1 (0 when the length is unknown). */
export function progressShare(position: number, duration: number): number {
  if (!(duration > 0) || !(position > 0)) return 0;
  return Math.min(1, position / duration);
}

/** The same, in whole steps (one tick per second for a 30 s clip). */
export function steppedShare(position: number, duration: number, steps: number): number {
  return Math.floor(progressShare(position, duration) * steps) / steps;
}
