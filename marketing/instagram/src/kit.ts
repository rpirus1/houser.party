/**
 * Houser's Instagram kit (MKT-01): the brand as code, so every post is drawn with the site's own
 * tokens, fonts and Sound DNA geometry. Pure strings (HTML and inline SVG); `scripts/build-instagram.ts`
 * renders them to PNG with Playwright's Chromium. See `marketing/brand-kit.md` for the rules.
 *
 * Stars come from `starModel` / `starPath` (src/components/dna/star-model.ts, src/core/dna-shape.ts),
 * never redrawn by hand, so a post always matches the page.
 */
import { readFileSync } from 'node:fs';
import { markShapes, MARK } from '../../../src/core/brand-mark';
import { DNA_R, starPath } from '../../../src/core/dna-shape';
import type { Dna } from '../../../src/core/types';
import { starModel, type StarModel } from '../../../src/components/dna/star-model';
import { stickerShapes, STICKER_VIEWBOX, type StickerKind } from '../../../src/components/stickers';

const root = new URL('../../../', import.meta.url);

// ------------------------------------------------------------------------------------ tokens

/** `--color-<name>` from tokens.css, so a re-skin there reaches the posts. */
function token(css: string, name: string): string {
  const m = new RegExp(String.raw`--color-${name}:\s*(#[0-9a-fA-F]{3,8})\s*;`).exec(css);
  if (!m?.[1]) throw new Error(`tokens.css has no --color-${name}`);
  return m[1];
}
const tokens = readFileSync(new URL('src/styles/tokens.css', root), 'utf8');

export const C = {
  black: token(tokens, 'black'),
  paper: token(tokens, 'paper'),
  pink: token(tokens, 'pink'),
  green: token(tokens, 'green'),
  ink: token(tokens, 'ink'),
  inkMuted: token(tokens, 'ink-muted'),
  text: token(tokens, 'text'),
  textMuted: token(tokens, 'text-muted'),
  raised: token(tokens, 'surface-raised'),
} as const;

export type Tone = 'paper' | 'pink' | 'green' | 'dark';

/** Panel colour, its text, and the inks that show on it (as `.panel-*` on the site). */
export const TONES: Record<
  Tone,
  { bg: string; text: string; muted: string; shadow: string; body: string }
> = {
  paper: { bg: C.paper, text: C.ink, muted: C.inkMuted, shadow: C.green, body: C.ink },
  pink: { bg: C.pink, text: C.ink, muted: C.ink, shadow: C.paper, body: C.ink },
  green: { bg: C.green, text: C.ink, muted: C.inkMuted, shadow: C.paper, body: C.ink },
  dark: { bg: C.black, text: C.text, muted: C.textMuted, shadow: C.green, body: C.paper },
};

// ------------------------------------------------------------------------------------ fonts

const b64 = (path: string) => readFileSync(new URL(path, root)).toString('base64');

/** The site's own faces (src/assets/fonts, OFL), embedded so a render needs no network. */
export const FONT_CSS = `
@font-face{font-family:'Houser Display';font-weight:800;font-stretch:75% 100%;
  src:url(data:font/woff2;base64,${b64('src/assets/fonts/houser-display-latin.woff2')}) format('woff2');}
@font-face{font-family:'Inter';font-weight:100 900;
  src:url(data:font/woff2;base64,${b64('src/assets/fonts/inter-latin-wght.woff2')}) format('woff2');}
`;

/** The panels' paper grain (components.css `--grain`), as a CSS background. */
export const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.08 0 0 0 0 0.07 0 0 0 0 0.06 0.9 0 0 0 -0.42'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

/** Base CSS for every canvas: fonts, type helpers, grain. */
export const BASE_CSS = `${FONT_CSS}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:transparent}
body{font-family:'Inter',sans-serif;-webkit-font-smoothing:antialiased}
.abs{position:absolute}
.display{font-family:'Houser Display',sans-serif;font-weight:800;text-wrap:balance}
.eyebrow{font:600 34px/1.3 'Inter';letter-spacing:.08em;text-transform:uppercase}
.grain{position:absolute;inset:0;background-image:${GRAIN};background-size:360px 360px;pointer-events:none}
`;

/** A whole HTML document of `width` × `height` px. */
export function page(width: number, height: number, body: string, css = ''): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
body{width:${width}px;height:${height}px;position:relative;overflow:hidden}${css}</style></head>
<body>${body}</body></html>`;
}

// ------------------------------------------------------------------------------------ art

let uid = 0;
const nextId = () => `k${++uid}`;

/** Absolutely placed box, centred on (cx, cy), `size` px wide. */
export const placeAt = (cx: number, cy: number, size: number, inner: string, extra = '') =>
  `<div class="abs" style="left:${cx - size / 2}px;top:${cy - size / 2}px;width:${size}px;${extra}">${inner}</div>`;

function printSvg(m: StarModel, ink: string): string {
  return m.print
    .map((el) => {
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
    })
    .join('');
}

export interface StarOpts {
  /** Body ink (ink on panels, paper on the dark page). */
  body: string;
  /** Print ink: pink or green. */
  print: string;
  /** Offset shadow ink: the other one (paper on pink and green panels). */
  shadow: string;
  /** Shadow offset in Star units (the page uses 16 of 400). */
  offset?: number;
  /** Six names and values round it, and the grid. Colours of the labels. */
  labels?: { name: string; value: string; lead: string; grid: string };
}

/**
 * The solo Star as an inline SVG filling its box's width. Without labels the box is the frame
 * (`-R..R`), so a Star of the same `size` is drawn at the same scale whatever its DNA.
 */
export function star(dna: Dna, o: StarOpts): string {
  const m = starModel({ dna, bpm: 120, label: 'x', labels: !!o.labels });
  const id = nextId();
  const off = o.offset ?? 16;
  const vb = o.labels ? m.viewBox : `${-DNA_R} ${-DNA_R} ${2 * DNA_R} ${2 * DNA_R}`;
  const grid =
    m.grid && o.labels
      ? `<g fill="none" stroke="${o.labels.grid}" stroke-width="1.5" stroke-dasharray="2 5" stroke-linecap="round">${m.grid.rings.map((d) => `<path d="${d}"/>`).join('')}${m.grid.spokes.map((s) => `<line x1="0" y1="0" x2="${s.x2}" y2="${s.y2}"/>`).join('')}</g>`
      : '';
  const ink = o.labels;
  const labels = ink
    ? m.labels
        .map((l) => {
          const col = l.lead ? ink.lead : ink.name;
          const vcol = l.lead ? ink.lead : ink.value;
          return `<text x="${l.x}" y="${l.y}" text-anchor="${l.anchor}" dominant-baseline="middle" style="font:600 20px Inter;letter-spacing:.08em;text-transform:uppercase" fill="${col}"><tspan>${l.name}</tspan><tspan x="${l.x}" dy="1.2em" style="font:800 30px 'Houser Display';font-stretch:85%;letter-spacing:0" fill="${vcol}">${l.value}</tspan></text>`;
        })
        .join('')
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" style="display:block;width:100%;height:auto;overflow:visible">` +
    `<defs><clipPath id="${id}"><path d="${m.path}"/></clipPath></defs>${grid}` +
    `<path d="${m.path}" fill="${o.shadow}" transform="translate(${off} ${off})"/>` +
    `<path d="${m.path}" fill="${o.body}"/>` +
    `<g clip-path="url(#${id})"><g transform="translate(${-DNA_R} ${-DNA_R})">${printSvg(m, o.print)}</g></g>` +
    `${labels}</svg>`
  );
}

export interface PairOpts {
  /** A's ink (pink; paper on a pink panel), B's ink (green; paper on a green panel). */
  a: string;
  b: string;
  /** What both share, and the outlines: the body ink. */
  both: string;
  line: string;
  /** Outline width in Star units (the page uses 3). */
  stroke?: number;
}

/** The compare overprint: A solid outline, B dashed, the shared area in the body ink. */
export function pair(a: Dna, b: Dna, o: PairOpts): string {
  const pa = starPath(a);
  const pb = starPath(b);
  const id = nextId();
  const w = o.stroke ?? 3;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-DNA_R} ${-DNA_R} ${2 * DNA_R} ${2 * DNA_R}" style="display:block;width:100%;height:auto;overflow:visible">` +
    `<defs><clipPath id="${id}"><path d="${pa}"/></clipPath></defs>` +
    `<path d="${pa}" fill="${o.a}"/><path d="${pb}" fill="${o.b}"/>` +
    `<path d="${pb}" fill="${o.both}" clip-path="url(#${id})"/>` +
    `<path d="${pa}" fill="none" stroke="${o.line}" stroke-width="${w}" stroke-linejoin="round"/>` +
    `<path d="${pb}" fill="none" stroke="${o.line}" stroke-width="${w}" stroke-linejoin="round" stroke-dasharray="${w * 3} ${w * 2.4}"/></svg>`
  );
}

/** The brand mark (D55) as an inline SVG filling its box. */
export function mark(body: string, shadow: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK.viewBox}" style="display:block;width:100%;height:auto">${markShapes({ body, shadow, id: nextId() })}</svg>`;
}

/** A round sticker (correct, hint, wrong) as an inline SVG filling its box. */
export function sticker(kind: StickerKind, fill = C.pink, paper = C.paper): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${STICKER_VIEWBOX}" style="display:block;width:100%;height:auto">${stickerShapes(kind, { ink: C.ink, fill, paper })}</svg>`;
}

/** The "?" sticker of the home hero: a green disc, ink "?", hard ink shadow, tilted 10°. */
export function qSticker(cx: number, cy: number, d: number, fill = C.green): string {
  return `<div class="abs display" style="left:${cx - d / 2}px;top:${cy - d / 2}px;width:${d}px;height:${d}px;border-radius:50%;background:${fill};color:${C.ink};display:grid;place-items:center;font-size:${d * 0.46}px;line-height:1;box-shadow:${d * 0.06}px ${d * 0.06}px 0 ${C.ink};rotate:10deg">?</div>`;
}

/** A flat panel with grain, absolutely placed. */
export const panel = (x: number, y: number, w: number, h: number, tone: Tone) =>
  `<div class="abs" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${TONES[tone].bg}">${tone === 'dark' ? '' : '<div class="grain"></div>'}</div>`;
