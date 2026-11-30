/** Subgenre card (W2-08): name, BPM and era, the summary, and the DNA radar. 1200×630. */
import { bpmLabel, truncate } from '../../src/lib/seo';
import type { Dna } from '../../src/core/types';
import { h, type Template } from './card';
import { PAD, clampLines, fitFont, frame } from './frame';
import { RADAR_BOX, radar } from './radar';

export interface SubgenreCardData {
  name: string;
  dna: Dna;
  bpm_min: number;
  bpm_max: number;
  era: string;
  summary: string;
  host: string;
}

/** Width of the text column: the canvas minus both paddings and the radar. */
export const TEXT_W = 1200 - PAD * 2 - RADAR_BOX.width - 24;
export const SUBGENRE_SUMMARY_CHARS = 150;

export const subgenreCard: Template<SubgenreCardData> = (data, size, brand) => {
  const nameSize = fitFont(data.name, TEXT_W, 76, 40, 2);
  const text = h(
    'div',
    { display: 'flex', flexDirection: 'column', justifyContent: 'center', width: TEXT_W },
    h(
      'div',
      {
        ...clampLines(2, nameSize * 1.05),
        fontSize: nameSize,
        fontWeight: 800,
        lineHeight: 1.05,
        letterSpacing: -2,
      },
      data.name,
    ),
    h(
      'div',
      {
        ...clampLines(2, 26 * 1.3),
        fontSize: 26,
        lineHeight: 1.3,
        fontWeight: 700,
        color: brand.accent,
        marginTop: 16,
      },
      `${bpmLabel(data)} BPM · ${data.era}`,
    ),
    h(
      'div',
      {
        ...clampLines(4, 26 * 1.35),
        fontSize: 26,
        lineHeight: 1.35,
        color: brand.textMuted,
        marginTop: 20,
      },
      truncate(data.summary, SUBGENRE_SUMMARY_CHARS),
    ),
  );
  const chart = h(
    'div',
    { display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: 24 },
    radar([{ dna: data.dna, style: 'a' }], brand),
  );
  return frame(
    size,
    brand,
    data.host,
    h('div', { display: 'flex', flexGrow: 1, alignItems: 'center' }, text, chart),
    'HOUSER · SUBGENRE',
  );
};
