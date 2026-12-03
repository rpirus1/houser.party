/**
 * Round stickers (D56), the emoji-free way to show a game's rounds: one SVG per round, each kind
 * with its own shape so colour is never the only cue.
 *
 *   correct  filled circle with a check
 *   hint     half-filled circle with a check: right, with half the credit's worth of help
 *   wrong    paper circle with a cross
 *
 * Plain markup strings, so the result screen (inline, colours as CSS variables) and the share
 * cards (scripts/og, colours as hex) draw exactly the same thing.
 */
export type StickerKind = 'correct' | 'hint' | 'wrong';

export interface StickerInks {
  ink: string;
  /** Fill of a won round. */
  fill: string;
  /** Fill of a lost round and of the hint sticker's empty half. */
  paper: string;
}

const R = 44;
const SIZE = 2 * R + 8;
/** viewBox of every sticker (room for the offset shadow). */
export const STICKER_VIEWBOX = `0 0 ${SIZE} ${SIZE}`;

/** The sticker's inner shapes, for an `<svg viewBox={STICKER_VIEWBOX}>`. */
export function stickerShapes(kind: StickerKind, { ink, fill, paper }: StickerInks): string {
  const cy = R;
  const shadow = `<circle cx="${R + 6}" cy="${cy + 6}" r="${R - 2}" fill="${ink}"/>`;
  const disc = (bg: string) =>
    `<circle cx="${R}" cy="${cy}" r="${R - 2}" fill="${bg}" stroke="${ink}" stroke-width="4"/>`;
  if (kind === 'wrong') {
    return `${shadow}${disc(paper)}<path d="M${R - 13} ${cy - 13} L${R + 13} ${cy + 13} M${R + 13} ${cy - 13} L${R - 13} ${cy + 13}" stroke="${ink}" stroke-width="9" stroke-linecap="round"/>`;
  }
  const check = `<path d="M${R - 15} ${cy + 1} L${R - 4} ${cy + 12} L${R + 17} ${cy - 11}" fill="none" stroke="${ink}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (kind === 'hint') {
    // Paper disc, the left half filled, the outline on top.
    const r = R - 2;
    const half = `<path d="M${R} ${cy - r} A${r} ${r} 0 0 0 ${R} ${cy + r} Z" fill="${fill}"/>`;
    const ring = `<circle cx="${R}" cy="${cy}" r="${r}" fill="none" stroke="${ink}" stroke-width="4"/>`;
    const split = `<line x1="${R}" y1="${cy - r}" x2="${R}" y2="${cy + r}" stroke="${ink}" stroke-width="3"/>`;
    return `${shadow}${disc(paper)}${half}${split}${ring}${check}`;
  }
  return `${shadow}${disc(fill)}${check}`;
}

/** A standalone sticker SVG (for images). */
export const stickerSvg = (kind: StickerKind, inks: StickerInks): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="${STICKER_VIEWBOX}">${stickerShapes(kind, inks)}</svg>`;
