/** Default site card (W2-08): the wordmark and the tagline, for pages without a card of their own. */
import { h, type Template } from './card';
import { frame } from './frame';

export interface SiteCardData {
  host: string;
}

export const SITE_TAGLINE = 'Hear the difference between house subgenres.';
export const SITE_SUB = 'Sound DNA, A/B listening pairs and a daily game, all by ear.';

export const siteCard: Template<SiteCardData> = (data, size, brand) =>
  frame(
    size,
    brand,
    data.host,
    h(
      'div',
      { display: 'flex', flexDirection: 'column', justifyContent: 'center' },
      h(
        'div',
        { display: 'flex', fontSize: 190, fontWeight: 800, letterSpacing: -8, lineHeight: 1 },
        'Houser',
      ),
      h(
        'div',
        { display: 'flex', fontSize: 44, fontWeight: 700, marginTop: 24, color: brand.accent },
        SITE_TAGLINE,
      ),
      h('div', { display: 'flex', fontSize: 28, color: brand.textMuted, marginTop: 14 }, SITE_SUB),
    ),
    '',
  );
