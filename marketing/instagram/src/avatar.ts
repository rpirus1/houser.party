/**
 * Avatar options (MKT-01), 1080 × 1080. Instagram shows the avatar as a circle of about 110 px on
 * a phone profile (and ~32 px next to posts and comments), so the art sits inside the circle's
 * middle ~70 % and reads as one shape at thumbnail size.
 */
import { C, page, placeAt, qSticker, star, mark, type Tone, TONES } from './kit';
import type { Dna } from '../../../src/core/types';

export interface AvatarOption {
  id: string;
  /** One line for Ruslan: what it is. */
  note: string;
  tone: Tone;
}

export const AVATARS: readonly AvatarOption[] = [
  {
    id: 'a-mark-dark',
    note: 'The logo mark: pink Star, green print shadow, on the warm black page (same as the app icon).',
    tone: 'dark',
  },
  {
    id: 'b-print-pink',
    note: 'The deep house Star with its striped print, ink on a pink panel with a paper shadow.',
    tone: 'pink',
  },
  {
    id: 'c-mystery-paper',
    note: 'The game: the Star with the green "?" sticker, on paper (the home hero).',
    tone: 'paper',
  },
];

/** The logo Star's DNA (src/core/brand-mark.ts), so the print matches the mark's outline. */
const DEEP: Dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };

export function avatarHtml(a: AvatarOption): string {
  const bg = TONES[a.tone].bg;
  const grain = a.tone === 'dark' ? '' : '<div class="grain"></div>';
  let art: string;
  if (a.id === 'a-mark-dark') {
    art = placeAt(540, 540, 760, mark(C.pink, C.green));
  } else if (a.id === 'b-print-pink') {
    art = placeAt(
      530,
      530,
      1080,
      star(DEEP, { body: C.ink, print: C.green, shadow: C.paper, offset: 18 }),
    );
  } else {
    art =
      placeAt(
        500,
        520,
        1000,
        star(DEEP, { body: C.ink, print: C.pink, shadow: C.green, offset: 18 }),
      ) + qSticker(690, 700, 330);
  }
  return page(1080, 1080, `<div class="abs" style="inset:0;background:${bg}">${grain}</div>${art}`);
}
