/**
 * Fixture subgenres for the daily-game generator: a snapshot of the 17 launch slugs with their DNA
 * and relations as drafted in `content/subgenres/*.md` (Nov 2026), so tests run against the real
 * graph shape. Cue texts are placeholders; the build script uses the real ones from `content/`.
 *
 * This is test data. It may drift from `content/` and that is fine: nothing ships from here.
 */
import type { GameSubgenre } from '../game';
import type { Dna } from '../types';

type Six = readonly [number, number, number, number, number, number];

const dna = ([tempo, groove, percussion, melody, vocals, energy]: Six): Dna => ({
  tempo,
  groove,
  percussion,
  melody,
  vocals,
  energy,
});

const sg = (
  slug: string,
  values: Six,
  related: readonly string[],
  often_confused: readonly string[],
): GameSubgenre => ({
  slug,
  dna: dna(values),
  cues: [1, 2, 3].map((n) => `Fixture cue ${n} for ${slug}.`),
  related,
  often_confused,
});

export const FIXTURE_SUBGENRES: readonly GameSubgenre[] = [
  sg(
    'afro-house',
    [4, 6, 9, 5, 5, 5],
    ['deep-house'],
    ['organic-house', 'amapiano', 'melodic-house'],
  ),
  sg('amapiano', [1, 8, 7, 6, 6, 4], [], ['afro-house', 'deep-house']),
  sg('bass-house', [7, 4, 1, 2, 3, 9], [], ['tech-house', 'electro-house', 'uk-garage']),
  sg(
    'chicago-house',
    [5, 3, 1, 3, 5, 6],
    ['deep-house', 'nu-disco', 'italo-balearic'],
    ['soulful-house', 'jackin-house', 'lo-fi-house'],
  ),
  sg(
    'deep-house',
    [4, 4, 3, 6, 4, 3],
    ['tech-house', 'chicago-house', 'afro-house', 'uk-garage'],
    [
      'soulful-house',
      'melodic-house',
      'minimal-deep-tech',
      'lo-fi-house',
      'organic-house',
      'amapiano',
    ],
  ),
  sg('electro-house', [8, 2, 1, 6, 2, 9], ['tech-house'], ['bass-house', 'progressive-house']),
  sg('italo-balearic', [2, 4, 4, 8, 5, 4], ['chicago-house'], ['nu-disco', 'organic-house']),
  sg('jackin-house', [6, 6, 2, 2, 4, 7], [], ['tech-house', 'chicago-house']),
  sg('lo-fi-house', [4, 6, 2, 4, 1, 3], [], ['deep-house', 'chicago-house']),
  sg(
    'melodic-house',
    [5, 3, 3, 9, 2, 6],
    [],
    ['deep-house', 'afro-house', 'organic-house', 'progressive-house'],
  ),
  sg('minimal-deep-tech', [6, 7, 4, 1, 1, 5], [], ['deep-house', 'tech-house']),
  sg('nu-disco', [4, 5, 6, 8, 5, 5], ['chicago-house'], ['italo-balearic', 'soulful-house']),
  sg(
    'organic-house',
    [3, 5, 8, 7, 3, 3],
    [],
    ['afro-house', 'melodic-house', 'deep-house', 'italo-balearic'],
  ),
  sg('progressive-house', [6, 3, 2, 8, 2, 7], [], ['melodic-house', 'tech-house', 'electro-house']),
  sg(
    'soulful-house',
    [5, 5, 5, 8, 9, 4],
    [],
    ['deep-house', 'chicago-house', 'nu-disco', 'uk-garage'],
  ),
  sg(
    'tech-house',
    [6, 5, 3, 2, 2, 7],
    ['deep-house', 'electro-house'],
    ['minimal-deep-tech', 'jackin-house', 'bass-house', 'progressive-house'],
  ),
  sg('uk-garage', [9, 9, 3, 6, 8, 6], ['deep-house'], ['bass-house', 'soulful-house']),
];
