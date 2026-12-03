/**
 * Flyer art for the cards (P-02 share step, D56), as standalone SVG data URIs that satori places
 * as images: the Sound DNA Star (body, print, offset shadow, the same geometry as the page), the
 * compare overprint, paper grain and the brand mark (stickers: src/components/stickers.ts). Pure
 * strings, so the cards stay deterministic.
 */
import { markSvg } from '../../src/core/brand-mark';
import { DNA_R, printElements, starPath, type PrintElement } from '../../src/core/dna-shape';
import type { Dna } from '../../src/core/types';

export const svgUri = (svg: string): string =>
  `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

const NS = 'xmlns="http://www.w3.org/2000/svg"';
/** Same offset as `.dna__shadow` on the page (16 of the Star's 400 units). */
const SHADOW = 16;
/** The Star's box: the frame plus room for the shadow. */
export const STAR_BOX = 2 * DNA_R + SHADOW + 4;
const VIEW = `${-DNA_R} ${-DNA_R} ${STAR_BOX} ${STAR_BOX}`;

function printEl(el: PrintElement, ink: string): string {
  switch (el.kind) {
    case 'circle':
      return `<circle cx="${el.cx}" cy="${el.cy}" r="${el.r}" fill="${ink}"/>`;
    case 'ring':
      return `<circle cx="${el.cx}" cy="${el.cy}" r="${el.r}" fill="none" stroke="${ink}" stroke-width="${el.width}"/>`;
    case 'line':
      return `<line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" stroke="${ink}" stroke-width="${el.width}" stroke-linecap="round"/>`;
    case 'polyline':
      return `<polyline points="${el.points}" fill="none" stroke="${ink}" stroke-width="${el.width}" stroke-linecap="round"/>`;
    case 'polygon':
      return `<polygon points="${el.points}" fill="${ink}"/>`;
  }
}

export interface StarInks {
  body: string;
  print: string;
  shadow: string;
}

/** The solo Star as on the home hero: shadow, body, print clipped to the body. */
export function starSvg(dna: Dna, inks: StarInks): string {
  const d = starPath(dna);
  const print = printElements(dna, 2 * DNA_R)
    .map((el) => printEl(el, inks.print))
    .join('');
  return (
    `<svg ${NS} viewBox="${VIEW}"><defs><clipPath id="s"><path d="${d}"/></clipPath></defs>` +
    `<path d="${d}" fill="${inks.shadow}" transform="translate(${SHADOW} ${SHADOW})"/>` +
    `<path d="${d}" fill="${inks.body}"/>` +
    `<g clip-path="url(#s)"><g transform="translate(${-DNA_R} ${-DNA_R})">${print}</g></g></svg>`
  );
}

export interface PairInks {
  a: string;
  b: string;
  both: string;
  line: string;
}

/** The compare overprint: A solid, B dashed, what both share in the body ink. */
export function pairSvg(a: Dna, b: Dna, inks: PairInks): string {
  const pa = starPath(a);
  const pb = starPath(b);
  return (
    `<svg ${NS} viewBox="${VIEW}"><defs><clipPath id="a"><path d="${pa}"/></clipPath></defs>` +
    `<path d="${pa}" fill="${inks.a}"/><path d="${pb}" fill="${inks.b}"/>` +
    `<path d="${pb}" fill="${inks.both}" clip-path="url(#a)"/>` +
    `<path d="${pa}" fill="none" stroke="${inks.line}" stroke-width="4" stroke-linejoin="round"/>` +
    `<path d="${pb}" fill="none" stroke="${inks.line}" stroke-width="4" stroke-linejoin="round" stroke-dasharray="11 9"/></svg>`
  );
}

/** Paper grain over a flat colour: the page's `PanelGrain` noise (feTurbulence), drawn by resvg. */
export function grainSvg(width: number, height: number): string {
  return (
    `<svg ${NS} width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch" seed="7"/>` +
    `<feColorMatrix values="0 0 0 0 0.08 0 0 0 0 0.07 0 0 0 0 0.06 0.9 0 0 0 -0.42"/></filter>` +
    `<rect width="100%" height="100%" filter="url(#g)"/></svg>`
  );
}

/** The brand mark, transparent. */
export const markArt = (body: string, shadow: string): string => markSvg({ body, shadow });
