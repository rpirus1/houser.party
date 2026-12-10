/**
 * Home listening strip (H-01): the pure parts. No DOM, no I/O.
 */

// PROTOTYPE: pick one before the PR. The four candidate mobile headings for the subgenre strip,
// switchable with `?h=a|c1|c2|c3` so Ruslan can compare them on a phone.
export const HEADING_OPTIONS = ['a', 'c1', 'c2', 'c3'] as const;
export type HeadingOption = (typeof HEADING_OPTIONS)[number];

export function parseHeadingOption(raw: string | null | undefined): HeadingOption {
  const v = (raw ?? '').toLowerCase();
  return (HEADING_OPTIONS as readonly string[]).includes(v) ? (v as HeadingOption) : 'a';
}

export function mobileHeading(option: HeadingOption, n: number): string {
  switch (option) {
    case 'c1':
      return `Swipe through ${n} kinds of house.`;
    case 'c2':
      return `${n} kinds of house. Sound on, then swipe.`;
    case 'c3':
      return `Hear ${n} kinds of house, one swipe at a time.`;
    default:
      return `${n} kinds of house. Swipe to hear each one.`;
  }
}

/** Every option's text, for the inline script that swaps it. */
export function mobileHeadings(n: number): Record<HeadingOption, string> {
  return Object.fromEntries(HEADING_OPTIONS.map((o) => [o, mobileHeading(o, n)])) as Record<
    HeadingOption,
    string
  >;
}
// END PROTOTYPE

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
