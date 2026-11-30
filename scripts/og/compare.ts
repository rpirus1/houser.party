/** Comparison card (W2-08): "A vs B", a legend, the first sentence, and the overlaid radar. */
import { firstSentence, truncate } from '../../src/lib/seo';
import type { Dna } from '../../src/core/types';
import { h, type Node, type Template } from './card';
import { clampLines, fitFont, frame } from './frame';
import { legendKey, radar } from './radar';
import { TEXT_W } from './subgenre';

export interface CompareCardData {
  nameA: string;
  nameB: string;
  dnaA: Dna;
  dnaB: Dna;
  summary: string;
  host: string;
}

export const COMPARE_SENTENCE_CHARS = 160;
/** Width left for a name once the legend key and its gap are taken off the text column. */
const NAME_W = TEXT_W - 56 - 16;

export const compareCard: Template<CompareCardData> = (data, size, brand) => {
  const longest = data.nameA.length > data.nameB.length ? data.nameA : data.nameB;
  const nameSize = fitFont(longest, NAME_W, 60, 30, 1);

  const nameRow = (key: Node, name: string): Node =>
    h(
      'div',
      { display: 'flex', alignItems: 'center', gap: 16, marginTop: 10 },
      key,
      h(
        'div',
        { ...clampLines(1, nameSize * 1.1), fontSize: nameSize, fontWeight: 800, lineHeight: 1.1 },
        name,
      ),
    );

  const text = h(
    'div',
    { display: 'flex', flexDirection: 'column', justifyContent: 'center', width: TEXT_W },
    h(
      'div',
      { display: 'flex', fontSize: 28, fontWeight: 700, color: brand.accent, marginBottom: 6 },
      'How to tell them apart',
    ),
    nameRow(legendKey('a', brand), data.nameA),
    h(
      'div',
      {
        display: 'flex',
        fontSize: 28,
        fontWeight: 700,
        color: brand.textMuted,
        marginLeft: 72,
        marginTop: 6,
      },
      'vs',
    ),
    nameRow(legendKey('b', brand), data.nameB),
    h(
      'div',
      {
        ...clampLines(4, 26 * 1.35),
        fontSize: 26,
        lineHeight: 1.35,
        color: brand.textMuted,
        marginTop: 26,
      },
      truncate(firstSentence(data.summary), COMPARE_SENTENCE_CHARS),
    ),
  );
  const chart = h(
    'div',
    { display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: 24 },
    radar(
      [
        { dna: data.dnaA, style: 'a' },
        { dna: data.dnaB, style: 'b' },
      ],
      brand,
    ),
  );
  return frame(
    size,
    brand,
    data.host,
    h('div', { display: 'flex', flexGrow: 1, alignItems: 'center' }, text, chart),
    'HOUSER · COMPARE',
  );
};
