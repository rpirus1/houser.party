/**
 * Subgenre card (W2-08, restyled for P-02 in D56): the flyer frame on paper, the style's own
 * Sound DNA Star cut by the top-right corner, then its name, BPM and era, and the summary.
 * 1200×630.
 */
import { bpmLabel, truncate } from '../../src/lib/seo';
import type { Dna } from '../../src/core/types';
import { starSvg } from './art';
import { h, type Template } from './card';
import { clampLines, fitFont, flyer, toneColours } from './frame';

export interface SubgenreCardData {
  name: string;
  dna: Dna;
  bpm_min: number;
  bpm_max: number;
  era: string;
  summary: string;
  host: string;
}

/** Width of the text column: left of the corner print. */
export const TEXT_W = 600;
export const SUBGENRE_SUMMARY_CHARS = 130;
/** The Star in the corner: 720 px, hanging 170 px past the top and 220 px past the right edge. */
export const CORNER = { size: 720, top: 170, right: 220 } as const;

export const subgenreCard: Template<SubgenreCardData> = (data, size, brand) => {
  const nameSize = fitFont(data.name, TEXT_W, 104, 54, 2, 0.5);
  const { shadow } = toneColours('paper', brand);
  const text = h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
      width: TEXT_W,
      paddingBottom: 18,
    },
    h('div', { display: 'flex', fontSize: 20, fontWeight: 800, letterSpacing: 3 }, 'HOUSE STYLE'),
    h(
      'div',
      {
        ...clampLines(2, nameSize * 0.95),
        fontFamily: brand.displayFamily,
        fontSize: nameSize,
        lineHeight: 0.95,
        marginTop: 10,
      },
      data.name,
    ),
    h(
      'div',
      { ...clampLines(1, 26 * 1.3), fontSize: 26, lineHeight: 1.3, fontWeight: 800, marginTop: 14 },
      `${bpmLabel(data)} BPM · ${data.era}`,
    ),
    h(
      'div',
      {
        ...clampLines(3, 23 * 1.35),
        fontSize: 23,
        lineHeight: 1.35,
        color: brand.inkMuted,
        marginTop: 10,
      },
      truncate(data.summary, SUBGENRE_SUMMARY_CHARS),
    ),
  );
  return flyer(
    size,
    brand,
    {
      tone: 'paper',
      art: { svg: starSvg(data.dna, { body: brand.ink, print: brand.pink, shadow }), ...CORNER },
      host: data.host,
    },
    text,
  );
};
