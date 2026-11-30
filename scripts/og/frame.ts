/**
 * Shared frame for the 1200×630 page cards (W2-08): dark surface, a kicker top left, the host
 * bottom left, and a content slot. Same look as the daily score card (D37); P-02 restyles later.
 */
import { h, type Brand, type CardSize, type Node } from './card';

export const PAD = 64;

export function frame(
  size: CardSize,
  brand: Brand,
  host: string,
  content: Node,
  kicker = 'HOUSER',
): Node {
  return h(
    'div',
    {
      display: 'flex',
      width: size.width,
      height: size.height,
      backgroundColor: brand.surface,
      color: brand.text,
      fontFamily: brand.fontFamily,
    },
    h(
      'div',
      { display: 'flex', flexDirection: 'column', flexGrow: 1, padding: PAD },
      h(
        'div',
        {
          display: 'flex',
          fontSize: 24,
          fontWeight: 800,
          letterSpacing: 4,
          color: brand.accent,
        },
        kicker,
      ),
      h('div', { display: 'flex', flexGrow: 1, minHeight: 0 }, content),
      h('div', { display: 'flex', fontSize: 24, fontWeight: 700, color: brand.textMuted }, host),
    ),
  );
}

/** Font size for text that must fit `lines` lines of `width` px: shrinks for long text. */
export function fitFont(text: string, width: number, max: number, min: number, lines = 1): number {
  // Inter 800 averages about 0.6 em per character; 0.68 leaves room for wide letters and word wrap.
  const size = Math.floor((width * lines) / (Math.max(1, text.length) * 0.68));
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
