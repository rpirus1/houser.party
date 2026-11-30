/**
 * Where the build-time share cards live (W2-08, D37) and what their alt text says. Pure: the
 * pages and `scripts/build-og.ts` both use these, so a card is always written where the page
 * looks for it. The files are generated into `public/og/` by `scripts/build-og.ts`.
 */

/** Card name without extension, as `scripts/build-og.ts` names a job: `og/subgenre-<slug>`. */
export const subgenreCardName = (slug: string): string => `og/subgenre-${slug}`;
/** Comparison cards are named after the page slug (`<a>-vs-<b>`). */
export const compareCardName = (pair: string): string => `og/compare-${pair}`;
export const SITE_CARD_NAME = 'og/site';

/** Site path of a card, as passed to the `image` prop. */
export const cardPath = (name: string): string => `/${name}.png`;

export const subgenreCardPath = (slug: string): string => cardPath(subgenreCardName(slug));
export const compareCardPath = (pair: string): string => cardPath(compareCardName(pair));
export const SITE_CARD_PATH = cardPath(SITE_CARD_NAME);

export const SITE_CARD_ALT =
  'Houser: hear the difference between house subgenres. The Houser wordmark on a dark background.';

export const subgenreCardAlt = (name: string): string =>
  `${name}: its BPM range, era and sound DNA radar chart, on a Houser card.`;

export const compareCardAlt = (nameA: string, nameB: string): string =>
  `${nameA} versus ${nameB}: their sound DNA radar charts overlaid, on a Houser card.`;
