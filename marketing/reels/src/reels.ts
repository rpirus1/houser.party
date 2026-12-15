/**
 * The first two reels (MKT-01), silent: Ruslan adds music from Instagram's library when posting.
 * Both run at one steady tempo (124 BPM, inside deep and tech house's ranges) so a house track
 * from the library sits under them, and both loop (they end on the shape they start with).
 *
 * The Star is the real one: the page is served by Astro's dev server, so the site's CSS and the
 * home hero's driver (`src/lib/star-motion.ts`, "Lift & Land", D66) draw it. This file gives the
 * markup around it and, for every beat position, the state of the words on screen.
 *
 * Frame: 1080 × 1920. Text stays out of the top 250 px and the bottom 380 px (app chrome); the
 * middle 1080 × 1440 is the grid cover.
 */
import { loadOgContent, type CardSubgenre } from '../../../scripts/lib/og-content';
import { starModel } from '../../../src/components/dna/star-model';
import { DNA_R, starReach } from '../../../src/core/dna-shape';
import { HERO_CYCLE } from '../../../src/core/home-hero';
import type { Dna } from '../../../src/core/types';
import { C, FONT_CSS, GRAIN, pair } from '../../instagram/src/kit';

export const REEL = { width: 1080, height: 1920, fps: 30, bpm: 124 } as const;

/** What one element shows in a frame. */
export interface Layer {
  opacity?: number;
  transform?: string;
  text?: string;
}
export type FrameState = Record<string, Layer>;

export interface ReelSpec {
  slug: string;
  /** Body markup: one 1080 × 1920 box with a `svg.dna` for the driver (id `star`). */
  html: string;
  shapes: { dna: Dna; bpm: number; label: string }[];
  /** `startStarMotion` options (serialisable). */
  motion: Record<string, number | string>;
  /**
   * Beat positions covered, `start` to `end`. The driver starts at 1; the reels start on a
   * downbeat (4) and last whole bars, so with a track starting on a downbeat every landing falls
   * on the "one" and the loop stays in time.
   */
  start: number;
  end: number;
  frame: (position: number) => FrameState;
}

const PAD = 88;
const STAR_TOP = 520;
const STAR_SIZE = 940;

/** 0 before `a`, 1 after `b`, smooth in between. */
const ramp = (p: number, a: number, b: number) => {
  const x = Math.min(1, Math.max(0, (p - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
/** Visible between `a` and `b`, fading over `f` beats at each end. */
const window_ = (p: number, a: number, b: number, f = 0.3) =>
  Math.min(ramp(p, a, a + f), 1 - ramp(p, b - f, b));

/** The markup `SoundDna.astro` renders for a solo Star (the driver redraws the print). */
function starSvg(dna: Dna, tone: 'pink' | 'green'): string {
  const m = starModel({ dna, bpm: REEL.bpm, label: 'reel' });
  return `<svg class="dna" id="star-svg" viewBox="${m.viewBox}" data-motion="solo" data-tone="${tone}" style="--bpm:${REEL.bpm}">
<defs><clipPath id="reel-clip"><path d="${m.path}"/></clipPath></defs>
<g><path class="dna__echo" d="${m.path}"/><path class="dna__shadow" d="${m.path}"/><path class="dna__body" d="${m.path}"/>
<g class="dna__print" clip-path="url(#reel-clip)"><g transform="translate(${-DNA_R} ${-DNA_R})"></g></g></g></svg>`;
}

const css = `${FONT_CSS}
html,body{margin:0;padding:0;background:#000;overflow:hidden}
#reel{position:absolute;left:0;top:0;width:${REEL.width}px;height:${REEL.height}px;overflow:hidden;padding:0;border-radius:0;font-family:'Inter',sans-serif;-webkit-font-smoothing:antialiased}
#reel .grain{position:absolute;inset:0;background-image:${GRAIN};background-size:360px 360px}
#reel .abs{position:absolute}
#reel .eyebrow{font:600 34px/1.3 'Inter';letter-spacing:.08em;text-transform:uppercase;margin:0}
#reel .display{font-family:'Houser Display';font-weight:800;line-height:.86;letter-spacing:-.03em;margin:0;text-wrap:balance}
#star{position:absolute;left:${(REEL.width - STAR_SIZE) / 2}px;top:${STAR_TOP}px;width:${STAR_SIZE}px}
#q{position:absolute;width:150px;height:150px;border-radius:50%;background:${C.green};color:${C.ink};display:grid;place-items:center;font:800 72px/1 'Houser Display';box-shadow:9px 9px 0 ${C.ink};rotate:10deg}`;

const page = (tone: 'paper' | 'green', inner: string) =>
  `<style>${css}</style><div id="reel" class="panel-${tone}" style="background:${tone === 'paper' ? C.paper : C.green};color:${C.ink}"><div class="grain"></div>${inner}</div>`;

const text = (id: string, top: number, style: string, content: string) =>
  `<div id="${id}" class="abs" style="left:${PAD}px;top:${top}px;width:${REEL.width - 2 * PAD}px;${style}">${content}</div>`;

const bpmRange = (s: CardSubgenre) => `${s.bpm_min}–${s.bpm_max} BPM`;
const short = (s: CardSubgenre) => s.name.replace(/ \(Classic\)$/, '');

// ------------------------------------------------------------------------------------ reel 1

/** "Every house style has a shape.": the home hero's 8 styles, Lift & Land, one every 8 beats. */
function shapesReel(subs: CardSubgenre[]): ReelSpec {
  const cycle = HERO_CYCLE.map((slug) => {
    const s = subs.find((x) => x.slug === slug);
    if (!s) throw new Error(`no reviewed subgenre "${slug}"`);
    return s;
  });
  const first = cycle[0];
  if (!first) throw new Error('HERO_CYCLE is empty');
  const n = cycle.length;
  const end = n * 8 + 4; // the 9th landing is deep house again; the end card holds a bar
  const inner =
    text('eyebrow', 270, `color:${C.inkMuted}`, '<p class="eyebrow">Sound DNA</p>') +
    text(
      'head',
      326,
      'font-size:132px;font-stretch:76%',
      '<p class="display">Every house style has a shape.</p>',
    ) +
    `<div id="star">${starSvg(first.dna, 'pink')}</div>` +
    `<div id="q" style="left:250px;top:${STAR_TOP + 530}px">?</div>` +
    text(
      'name',
      1392,
      'text-align:center;font-size:112px;font-stretch:78%',
      '<p class="display" id="name-t"></p>',
    ) +
    text(
      'sub',
      1494,
      `text-align:center;color:${C.ink};font:700 40px/1.2 Inter`,
      '<span id="sub-t"></span>',
    );
  return {
    slug: 'reel-1-every-style-has-a-shape',
    html: page('paper', inner),
    shapes: cycle.map((s) => ({ dna: s.dna, bpm: REEL.bpm, label: s.name })),
    motion: { morphBeats: 1, liquid: 0.6, tones: 'alternate', box: 'fit' },
    start: 4,
    end,
    frame(p) {
      const k = Math.floor(p / 8);
      const outro = k >= n;
      const s = cycle[k % n] ?? first;
      const shown = outro
        ? ramp(p, k * 8 + 0.2, k * 8 + 0.5)
        : window_(p, k ? k * 8 + 0.2 : 0, k * 8 + 6.5);
      const breathe = 1 + 0.07 * Math.sin((Math.PI * 2 * p) / 4) ** 2;
      const q = Math.max(window_(p, 0, 6.5), outro ? ramp(p, k * 8 + 0.3, k * 8 + 0.6) : 0);
      return {
        name: {
          opacity: shown,
          transform: `translateY(${(1 - shown) * 24}px)`,
          text: outro ? 'Which one’s yours?' : short(s),
        },
        sub: { opacity: shown, text: outro ? 'Find out at houser.party' : bpmRange(s) },
        q: { opacity: q, transform: `scale(${(q * breathe).toFixed(3)})` },
      };
    },
  };
}

// ------------------------------------------------------------------------------------ reel 2

/** "Deep or tech?": the Star switches between the two, then the overprint and the takeaway. */
function compareReel(subs: CardSubgenre[]): ReelSpec {
  const get = (slug: string) => {
    const s = subs.find((x) => x.slug === slug);
    if (!s) throw new Error(`no reviewed subgenre "${slug}"`);
    return s;
  };
  const deep = get('deep-house');
  const tech = get('tech-house');
  // Two compact styles fill a `fit` box, so this Star is drawn smaller than reel 1's. The
  // overprint's box is the full frame (radius DNA_R), the driver's the shapes' reach: match them.
  const SMALL = 820;
  const SMALL_TOP = 540;
  const half = Math.max(starReach(deep.dna), starReach(tech.dna)) * 1.05 + 24;
  const pairSize = Math.round((SMALL * DNA_R) / half);
  // Cues from the compare page's summary (content/comparisons/deep-house-vs-tech-house.md).
  const cue = [
    `Soft, jazzy chords · ${bpmRange(deep)}`,
    `No chords, a rubbery bass riff · ${bpmRange(tech)}`,
  ];
  const names = ['Deep House', 'Tech House'];
  const swatch = (fill: string, dashed: boolean) =>
    `<span style="display:inline-block;width:38px;height:38px;border-radius:50%;background:${fill};border:4px ${dashed ? 'dashed' : 'solid'} ${C.ink};vertical-align:-8px;margin-right:14px"></span>`;
  const inner =
    text('eyebrow', 270, `color:${C.inkMuted}`, '<p class="eyebrow">Compare</p>') +
    text('head', 326, 'font-size:168px;font-stretch:75%', '<p class="display">Deep or tech?</p>') +
    text('lead', 486, `font:700 52px/1.2 Inter`, 'Listen for chords.') +
    `<div id="star" style="left:${(REEL.width - SMALL) / 2}px;top:${SMALL_TOP}px;width:${SMALL}px">${starSvg(deep.dna, 'pink')}</div>` +
    `<div id="pair" class="abs" style="left:${(REEL.width - pairSize) / 2}px;top:${SMALL_TOP + (SMALL - pairSize) / 2}px;width:${pairSize}px;opacity:0">${pair(deep.dna, tech.dna, { a: C.pink, b: C.paper, both: C.ink, line: C.ink, stroke: 3.5 })}</div>` +
    text(
      'name',
      1392,
      'text-align:center;font-size:112px;font-stretch:78%',
      '<p class="display" id="name-t"></p>',
    ) +
    text('sub', 1494, `text-align:center;font:700 40px/1.2 Inter`, '<span id="sub-t"></span>') +
    text(
      'key',
      1384,
      `text-align:center;font:700 40px/1.3 Inter;opacity:0`,
      `${swatch(C.pink, false)}Deep house&nbsp;&nbsp;&nbsp;${swatch(C.paper, true)}Tech house<br><span style="font-size:44px">Same club, different rooms.</span><br>houser.party`,
    );
  const outroAt = 30;
  return {
    slug: 'reel-2-deep-or-tech',
    html: page('green', inner),
    shapes: [deep, tech].map((s) => ({ dna: s.dna, bpm: REEL.bpm, label: s.name })),
    motion: { morphBeats: 1, liquid: 0.6, tones: 'alternate', box: 'fit' },
    start: 4,
    end: outroAt + 6,
    frame(p) {
      const k = Math.floor(p / 8);
      const i = k % 2;
      const shown =
        p < outroAt ? window_(p, k ? k * 8 + 0.2 : 0, Math.min(k * 8 + 6.5, outroAt)) : 0;
      const out = ramp(p, outroAt, outroAt + 1);
      return {
        star: { opacity: 1 - out },
        pair: { opacity: out, transform: `scale(${(0.94 + 0.06 * out).toFixed(3)})` },
        name: { opacity: shown, transform: `translateY(${(1 - shown) * 24}px)`, text: names[i] },
        sub: { opacity: shown, text: cue[i] },
        key: { opacity: ramp(p, outroAt + 0.5, outroAt + 1.2) },
      };
    },
  };
}

export function reels(contentDir: string): ReelSpec[] {
  const { subgenres } = loadOgContent(contentDir, false);
  return [shapesReel(subgenres), compareReel(subgenres)];
}
