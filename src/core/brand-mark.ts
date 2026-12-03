/**
 * The Houser brand mark (D55): the deep house Sound DNA Star with an offset print shadow, as
 * Ruslan picked it on /dev/brand. The values are fixed here, not read from content, so a DNA edit
 * on the deep house page never changes the logo.
 *
 * The shadow sits down and right of the body. Above the valley right of the top arm it would
 * peek out along the arm's right edge, so it is clipped there: it starts at that valley's height.
 *
 * Used by the header (inline SVG), the favicon and app icons (scripts/build-icons.ts) and the
 * share and OG cards (scripts/og). Pure: strings only.
 */
import { starPath, starPoints } from './dna-shape';
import type { Dna } from './types';

const DNA: Dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };
/** Shadow offset in Star units (the Star's frame radius is 200). */
const OFFSET = 18;

const path = starPath(DNA);
const { pts } = starPoints(DNA);
const nums = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
const xs = nums.filter((_, i) => i % 2 === 0);
const ys = nums.filter((_, i) => i % 2 === 1);
// Square box round the body's spline handles (a safe bound on the curve) and the shadow.
const x0 = Math.min(...xs);
const x1 = Math.max(...xs) + OFFSET;
const y0 = Math.min(...ys);
const y1 = Math.max(...ys) + OFFSET;
const side = Math.ceil(Math.max(x1 - x0, y1 - y0));
const left = Math.floor((x0 + x1 - side) / 2);
const top = Math.floor((y0 + y1 - side) / 2);

export const MARK = {
  dna: DNA,
  path,
  offset: OFFSET,
  /** Top edge of the shadow's clip: the valley right of the top arm, moved with the shadow. */
  shadowTop: Math.round(((pts[1]?.[1] ?? 0) + OFFSET) * 10) / 10,
  viewBox: `${left} ${top} ${side} ${side}`,
  box: { left, top, side },
} as const;

export interface MarkColours {
  body: string;
  shadow: string;
  /** Fills the whole square (app icons). Omit for a transparent mark. */
  background?: string;
  /** Mark size as a share of the square (with a background; 1 = edge to edge). */
  scale?: number;
  /** Prefix for the clip id; give each mark on one page its own. */
  id?: string;
}

/** The mark's inner shapes (shadow, clipped, then body), for embedding in another SVG. */
export function markShapes({ body, shadow, id = 'mark' }: MarkColours): string {
  const { left: l, side: s } = MARK.box;
  const clipH = Math.round((MARK.box.top + s - MARK.shadowTop) * 10) / 10;
  return (
    `<clipPath id="${id}-clip"><rect x="${l}" y="${MARK.shadowTop}" width="${s}" height="${clipH}"/></clipPath>` +
    `<path d="${MARK.path}" fill="${shadow}" transform="translate(${MARK.offset} ${MARK.offset})" clip-path="url(#${id}-clip)"/>` +
    `<path d="${MARK.path}" fill="${body}"/>`
  );
}

/** A standalone SVG of the mark. With `background`, a square icon with the mark centred. */
export function markSvg(colours: MarkColours): string {
  const { left: l, top: t, side: s } = MARK.box;
  if (!colours.background) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK.viewBox}">${markShapes(colours)}</svg>`;
  }
  const scale = colours.scale ?? 0.62;
  const outer = s / scale;
  const pad = (outer - s) / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${l - pad} ${t - pad} ${outer} ${outer}">` +
    `<rect x="${l - pad}" y="${t - pad}" width="${outer}" height="${outer}" fill="${colours.background}"/>` +
    `${markShapes(colours)}</svg>`
  );
}
