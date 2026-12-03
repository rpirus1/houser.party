/**
 * Default site card (W2-08, restyled for P-02 in D56), for pages without a card of their own: the
 * flyer frame on pink, the brand Star cut by the top-right corner, and the tagline.
 */
import { MARK } from '../../src/core/brand-mark';
import { starSvg } from './art';
import { h, type Template } from './card';
import { flyer, toneColours } from './frame';
import { CORNER } from './subgenre';

export interface SiteCardData {
  host: string;
}

export const SITE_TAGLINE = 'Hear the difference between house subgenres.';
export const SITE_SUB = 'Sound DNA, A/B listening pairs and a daily game, all by ear.';

export const siteCard: Template<SiteCardData> = (data, size, brand) => {
  const { shadow } = toneColours('pink', brand);
  return flyer(
    size,
    brand,
    {
      tone: 'pink',
      art: {
        svg: starSvg(MARK.dna, { body: brand.ink, print: brand.green, shadow }),
        ...CORNER,
      },
      host: data.host,
    },
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        width: 700,
        paddingBottom: 18,
      },
      h(
        'div',
        { display: 'flex', fontFamily: brand.displayFamily, fontSize: 92, lineHeight: 0.92 },
        SITE_TAGLINE,
      ),
      h('div', { display: 'flex', fontSize: 25, fontWeight: 700, marginTop: 18 }, SITE_SUB),
    ),
  );
};
