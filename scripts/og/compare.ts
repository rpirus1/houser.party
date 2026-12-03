/**
 * Comparison card (W2-08, restyled for P-02 in D56): the flyer frame on green, the two Stars as
 * an overprint cut by the top-right corner (A solid, B dashed, what both share in ink, as on the
 * compare page), then "A vs B" with a key and the first sentence. 1200×630.
 */
import { firstSentence, truncate } from '../../src/lib/seo';
import type { Dna } from '../../src/core/types';
import { pairSvg } from './art';
import { h, type Brand, type Node, type Template } from './card';
import { clampLines, fitFont, flyer } from './frame';
import { CORNER, TEXT_W } from './subgenre';

export interface CompareCardData {
  nameA: string;
  nameB: string;
  dnaA: Dna;
  dnaB: Dna;
  summary: string;
  host: string;
}

export const COMPARE_SENTENCE_CHARS = 120;
const KEY = 30;
/** Width left for a name once the key and its gap are taken off the text column. */
const NAME_W = TEXT_W - KEY - 16;

/** The legend swatch: A solid pink, B dashed paper (the inks on a green panel). */
function key(which: 'a' | 'b', brand: Brand): Node {
  return h('div', {
    display: 'flex',
    width: KEY,
    height: KEY,
    flexShrink: 0,
    borderRadius: 8,
    backgroundColor: which === 'a' ? brand.pink : brand.paper,
    border: `3px ${which === 'a' ? 'solid' : 'dashed'} ${brand.ink}`,
  });
}

export const compareCard: Template<CompareCardData> = (data, size, brand) => {
  const longest = data.nameA.length > data.nameB.length ? data.nameA : data.nameB;
  const nameSize = fitFont(longest, NAME_W, 80, 40, 1, 0.5);

  const nameRow = (which: 'a' | 'b', name: string): Node =>
    h(
      'div',
      { display: 'flex', alignItems: 'center', gap: 16 },
      key(which, brand),
      h(
        'div',
        {
          ...clampLines(1, nameSize * 1.0),
          fontFamily: brand.displayFamily,
          fontSize: nameSize,
          lineHeight: 1.0,
        },
        name,
      ),
    );

  const text = h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
      width: TEXT_W,
      paddingBottom: 18,
    },
    h(
      'div',
      { display: 'flex', fontSize: 20, fontWeight: 800, letterSpacing: 3, marginBottom: 12 },
      'HOW TO TELL THEM APART',
    ),
    nameRow('a', data.nameA),
    h(
      'div',
      { display: 'flex', fontSize: 24, fontWeight: 800, marginLeft: KEY + 16, marginTop: 2 },
      'vs',
    ),
    nameRow('b', data.nameB),
    h(
      'div',
      {
        ...clampLines(2, 23 * 1.35),
        fontSize: 23,
        lineHeight: 1.35,
        color: brand.inkMuted,
        marginTop: 16,
      },
      truncate(firstSentence(data.summary), COMPARE_SENTENCE_CHARS),
    ),
  );
  const art = pairSvg(data.dnaA, data.dnaB, {
    a: brand.pink,
    b: brand.paper,
    both: brand.ink,
    line: brand.ink,
  });
  return flyer(size, brand, { tone: 'green', art: { svg: art, ...CORNER }, host: data.host }, text);
};
