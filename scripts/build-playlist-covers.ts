/**
 * Cover art for Ruslan's three Spotify playlists (H-03): a flat panel colour with paper grain, an
 * oversized Sound DNA Star hanging off the top-right corner (body, offset shadow, its print), and
 * a small "houser" wordmark bottom left. 1000 × 1000 PNG into src/assets/playlists/: the same
 * file is uploaded to Spotify and shrunk to WebP for the home page by astro:assets.
 *
 * Run by hand when a cover changes: `pnpm tsx scripts/build-playlist-covers.ts`. Not part of the
 * build; the PNGs are committed. Pure SVG strings drawn by resvg, so the same input gives the same
 * bytes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { DNA_R, printElements, starPath, type PrintElement } from '../src/core/dna-shape';
import type { Dna } from '../src/core/types';
import { PLAYLISTS, type CoverArt } from '../src/lib/playlists';
import { loadOgContent } from './lib/og-content';
import { grainSvg } from './og/art';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 1000;
/** Same offset as `.dna__shadow` on the page (16 of the Star's 400 units). */
const SHADOW = 16;

const INK = '#14110f';
const COLOURS = { pink: '#ff6fa8', green: '#9be88b', paper: '#efe4d2' } as const;
/** Panel colour, then the print and shadow inks that read on it (as the share cards). */
const TONES = {
  pink: { bg: COLOURS.pink, print: COLOURS.green, shadow: COLOURS.paper },
  green: { bg: COLOURS.green, print: COLOURS.pink, shadow: COLOURS.paper },
  paper: { bg: COLOURS.paper, print: COLOURS.pink, shadow: COLOURS.green },
} as const;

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

/** The wordmark outline (public/images/wordmark.svg): its viewBox and paths. */
function wordmark(): { box: [number, number, number, number]; paths: string } {
  const svg = readFileSync(join(ROOT, 'public/images/wordmark.svg'), 'utf8');
  const box = /viewBox="([^"]+)"/.exec(svg)?.[1]?.split(/\s+/).map(Number);
  if (box?.length !== 4) throw new Error('wordmark.svg has no viewBox');
  const paths = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return { box: box as [number, number, number, number], paths };
}

/** One cover as an SVG string, SIZE × SIZE. */
export function coverSvg(dna: Dna, art: CoverArt): string {
  const tone = TONES[art.tone];
  const d = starPath(dna);
  const print = printElements(dna, 2 * DNA_R)
    .map((el) => printEl(el, tone.print))
    .join('');
  const wm = wordmark();
  const wmScale = art.wordmark / wm.box[2];
  const wmH = wm.box[3] * wmScale;
  const pad = 64;
  const star =
    `<g transform="translate(${art.x} ${art.y}) rotate(${art.rotate}) scale(${art.scale})">` +
    `<path d="${d}" fill="${tone.shadow}" transform="translate(${SHADOW} ${SHADOW})"/>` +
    `<path d="${d}" fill="${INK}"/>` +
    `<g clip-path="url(#s)"><g transform="translate(${-DNA_R} ${-DNA_R})">${print}</g></g></g>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
    `<defs><clipPath id="s"><path d="${d}"/></clipPath></defs>` +
    `<rect width="${SIZE}" height="${SIZE}" fill="${tone.bg}"/>` +
    grainSvg(SIZE, SIZE).replace('<svg ', '<svg x="0" y="0" ') +
    star +
    `<g fill="${INK}" transform="translate(${pad} ${SIZE - pad - wmH}) scale(${wmScale}) translate(${-wm.box[0]} ${-wm.box[1]})">${wm.paths}</g>` +
    `</svg>`
  );
}

export function renderPng(svg: string): Buffer {
  return new Resvg(svg, { fitTo: { mode: 'width', value: SIZE } }).render().asPng();
}

export function dnaOf(slug: string): Dna {
  const sub = loadOgContent(join(ROOT, 'content'), true).subgenres.find((s) => s.slug === slug);
  if (!sub) throw new Error(`no subgenre "${slug}"`);
  return sub.dna;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(ROOT, 'src/assets/playlists');
  mkdirSync(out, { recursive: true });
  for (const p of PLAYLISTS) {
    writeFileSync(join(out, `${p.id}.png`), renderPng(coverSvg(dnaOf(p.cover.subgenre), p.cover)));
    console.log(`build-playlist-covers: ${p.id}.png (${p.cover.subgenre}, ${p.cover.tone})`);
  }
}
