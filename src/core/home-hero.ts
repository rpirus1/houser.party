/**
 * The home hero's moving Star (H-02, D66): which styles it cycles through and how it changes.
 * Picked by Ruslan on `/dev/morph`; the lab starts from these values.
 */
import type { MorphTiming } from './dna-morph';

/**
 * The most contrasting cycle of eight: the largest DNA distance between neighbours, and no two
 * neighbours with the same print motif. Deep house first: it is the logo, and the server draws it.
 */
export const HERO_CYCLE = [
  'deep-house',
  'bass-house',
  'afro-house',
  'electro-house',
  'soulful-house',
  'minimal-deep-tech',
  'melodic-house',
  'uk-garage',
] as const;

export const HERO_MOTION: Partial<MorphTiming> & {
  tones: 'fixed' | 'alternate';
  box: 'fit' | 'first';
} = {
  morphBeats: 1,
  liquid: 0.6,
  tones: 'alternate',
  box: 'first',
};

/** The Star's accessible name while it cycles. */
export const heroLabel = (count: number) =>
  `Sound DNA of ${count} house styles, one after another.`;
