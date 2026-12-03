/**
 * The flyer frame shared by every card (P-02 share step, D56): a flat panel colour with paper
 * grain, a big print in the top-right corner cut by the edges (as on the home page), the logo
 * lockup top left, a content slot, and the address bottom left.
 */
import { grainSvg, markArt, svgUri } from './art';
import { h, img, type Brand, type CardSize, type Node } from './card';

export type Tone = 'paper' | 'green' | 'pink';

export interface CornerArt {
  /** Standalone SVG (square). */
  svg: string;
  /** Rendered side in px. */
  size: number;
  /** How far the art hangs past the top and right edges, in px. */
  top: number;
  right: number;
}

export interface FlyerLayout {
  pad: number;
  /** Logo lockup height (mark and wordmark), px. */
  logo: number;
  /** Address line font size, px. */
  host: number;
}

export const OG_LAYOUT: FlyerLayout = { pad: 56, logo: 46, host: 24 };
export const STORY_LAYOUT: FlyerLayout = { pad: 96, logo: 84, host: 38 };

/** Panel colour per tone, and the shadow inks that show on it (as `.panel-*` on the site). */
export const toneColours = (tone: Tone, brand: Brand) =>
  ({
    paper: { bg: brand.paper, shadow: brand.green, markShadow: brand.pink },
    green: { bg: brand.green, shadow: brand.paper, markShadow: brand.paper },
    pink: { bg: brand.pink, shadow: brand.paper, markShadow: brand.paper },
  })[tone];

/** The logo lockup: the mark and "houser" in the display face. */
export function lockup(brand: Brand, tone: Tone, height: number): Node {
  const { markShadow } = toneColours(tone, brand);
  return h(
    'div',
    { display: 'flex', alignItems: 'center', gap: Math.round(height * 0.22) },
    img(svgUri(markArt(brand.ink, markShadow)), height, height),
    h(
      'div',
      {
        display: 'flex',
        fontFamily: brand.displayFamily,
        fontSize: Math.round(height * 1.12),
        lineHeight: 1,
        letterSpacing: -1,
        color: brand.ink,
        marginTop: -Math.round(height * 0.12),
      },
      'houser',
    ),
  );
}

export function flyer(
  size: CardSize,
  brand: Brand,
  opts: {
    tone: Tone;
    art?: CornerArt;
    /** The address at the bottom; omit for none (the story places its own). */
    host?: string;
    /** Logo lockup at the top (default); the story places it in its content instead. */
    logo?: boolean;
    layout?: FlyerLayout;
    /** Absolutely positioned extras, placed on the canvas itself. */
    overlay?: Node[];
  },
  content: Node,
): Node {
  const layout = opts.layout ?? OG_LAYOUT;
  const { bg } = toneColours(opts.tone, brand);
  const layers: Node[] = [
    img(svgUri(grainSvg(size.width, size.height)), size.width, size.height, {
      position: 'absolute',
      top: 0,
      left: 0,
    }),
  ];
  if (opts.art) {
    layers.push(
      img(svgUri(opts.art.svg), opts.art.size, opts.art.size, {
        position: 'absolute',
        top: -opts.art.top,
        right: -opts.art.right,
      }),
    );
  }
  return h(
    'div',
    {
      display: 'flex',
      position: 'relative',
      width: size.width,
      height: size.height,
      backgroundColor: bg,
      color: brand.ink,
      fontFamily: brand.fontFamily,
      overflow: 'hidden',
    },
    ...layers,
    // The sized box has no padding: yoga adds padding to a padded box's size and pushes the
    // content off the canvas, so the padded column sits inside it.
    h(
      'div',
      {
        display: 'flex',
        position: 'absolute',
        top: 0,
        left: 0,
        width: size.width,
        height: size.height,
      },
      h(
        'div',
        { display: 'flex', flexDirection: 'column', flexGrow: 1, padding: layout.pad },
        ...(opts.logo === false ? [] : [lockup(brand, opts.tone, layout.logo)]),
        h('div', { display: 'flex', flexGrow: 1, minHeight: 0 }, content),
        ...(opts.host
          ? [
              h(
                'div',
                { display: 'flex', fontSize: layout.host, fontWeight: 800, color: brand.ink },
                opts.host,
              ),
            ]
          : []),
      ),
    ),
    ...(opts.overlay ?? []),
  );
}

/** Font size for text that must fit `lines` lines of `width` px: shrinks for long text. */
export function fitFont(
  text: string,
  width: number,
  max: number,
  min: number,
  lines = 1,
  /** Average glyph width in em: about 0.68 for Inter 800, 0.5 for the condensed display face. */
  em = 0.68,
): number {
  const size = Math.floor((width * lines) / (Math.max(1, text.length) * em));
  return Math.max(min, Math.min(max, size));
}

/**
 * Style that clips a text block to `lines` lines of `lineHeight` px, however long the text is.
 * (satori's `lineClamp` is not applied to a flex item, so the clip is a fixed max height.)
 */
export const clampLines = (lines: number, lineHeight: number): Record<string, string | number> => ({
  display: 'flex',
  maxHeight: Math.ceil(lines * lineHeight),
  overflow: 'hidden',
});
