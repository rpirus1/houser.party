/**
 * "Four things to listen for" (L-01): the Learn page's four listening steps as a slideshow, each
 * with an illustration in the Sound DNA Star's style that acts out its idea on the beat, and Lift
 * & Land (H-02, `dna-morph.ts`) between slides.
 *
 * Pure and deterministic, like `dna-morph.ts`: every frame is a function of the beat position, so
 * the browser driver (`src/lib/listen-motion.ts`) can pause, skip or go back without state.
 *
 * An illustration is an *outline*: 12 points and a handle length at each, drawn as the same
 * closed spline as the Star (`splinePath`), from the top, clockwise. Either a real Star (that
 * step's dimension leads) or a glyph (a pictogram drawn in the Star's way). Any two outlines
 * morph into each other point by point, so a Star can turn into a glyph and back.
 *
 * Each step leads on one Sound DNA dimension and so wears that dimension's print (the same
 * motif the Star uses): pulse = tempo (dashes), groove = groove (waves), bass and chords =
 * melody (stripes), voice = vocals (rings). The behaviours below make the print act it out.
 */
import { MORPH, smootherstep, transitionAt, type MorphTiming } from './dna-morph';
import { splinePath, starPoints, type Point } from './dna-shape';
import type { Dimension, Dna } from './types';

export interface Outline {
  pts: Point[];
  /** Spline handle at each point, as a share of the chord through its neighbours. */
  k: number[];
}

export const OUTLINE_POINTS = 12;

const rad = (deg: number) => (deg * Math.PI) / 180;
const polar = (deg: number, r: number, cx = 0, cy = 0): Point => [
  cx + r * Math.cos(rad(deg)),
  cy + r * Math.sin(rad(deg)),
];
const rotate = (pts: Point[], deg: number): Point[] => {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return pts.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};

/** A rounded square (or, skewed, a leaning one): 4 corners, each with a flank on both sides. */
function roundedBox(h: number, flank: number, skew = 0): Outline {
  const raw: Point[] = [
    [h - flank, -h],
    [h, -h],
    [h, -h + flank],
    [h, h - flank],
    [h, h],
    [h - flank, h],
    [-h + flank, h],
    [-h, h],
    [-h, h - flank],
    [-h, -h + flank],
    [-h, -h],
    [-h + flank, -h],
  ];
  return {
    pts: raw.map(([x, y]) => [x - skew * y, y]),
    k: raw.map((_, i) => (i % 3 === 1 ? 0.1 : 0.12)),
  };
}

/**
 * The glyphs, three per step. All fit the Star's frame (radius 200) and reach about as far as a
 * big Star (≈ 170), so the print and the shadow look the same on both.
 */
export const GLYPHS = {
  /** Four on the floor: a four-leaf clover, one lobe per beat of the bar. */
  clover(): Outline {
    const pts: Point[] = [];
    const k: number[] = [];
    for (let j = 0; j < 4; j++) {
      const c = -90 + 90 * j;
      pts.push(polar(c - 26, 158), polar(c + 26, 158), polar(c + 45, 74));
      k.push(0.3, 0.3, 0.16);
    }
    return { pts, k };
  },
  /** A kick drum's skin, seen from above. */
  disc(): Outline {
    return {
      pts: Array.from({ length: 12 }, (_, i) => polar(-90 + 30 * i, 158)),
      k: Array<number>(12).fill(0.175),
    };
  },
  /** Four corners, four beats: a rounded square, turned a little like a sticker. */
  square(): Outline {
    const box = roundedBox(128, 52);
    return { pts: rotate(box.pts, -6), k: box.k };
  },
  /** A ribbon with a wave through it. */
  ribbon(): Outline {
    const wave = (x: number) => 36 * Math.sin((Math.PI * x) / 140);
    const top = [-140, -70, 0, 70, 140].map((x): Point => [x, -60 + wave(x)]);
    const bottom = [140, 70, 0, -70, -140].map((x): Point => [x, 60 + wave(x)]);
    const pts = [...top, [176, wave(176)] as Point, ...bottom, [-176, wave(-176)] as Point];
    return { pts: rotate(pts, -10), k: pts.map((_, i) => (i === 5 || i === 11 ? 0.2 : 0.17)) };
  },
  /** The shuffle: a square leaning forward, like italic type. */
  lean(): Outline {
    return roundedBox(118, 48, 0.42);
  },
  /** A loose, lopsided blob: the swing of a body on the floor. */
  bean(): Outline {
    const pts = Array.from({ length: 12 }, (_, i) => {
      const a = rad(-90 + 30 * i);
      const r = 142 + 32 * Math.cos(2 * a - 1.1) + 16 * Math.sin(3 * a + 0.4);
      return [r * Math.cos(a), r * Math.sin(a)] as Point;
    });
    return { pts, k: Array<number>(12).fill(0.175) };
  },
  /** Bass at the bottom, chords stacked on it: a three-tier stack, widest at the bottom. */
  stack(): Outline {
    const pts: Point[] = [
      [-70, -135],
      [70, -135],
      [70, -55],
      [122, -55],
      [122, 28],
      [172, 28],
      [172, 135],
      [-172, 135],
      [-172, 28],
      [-122, 28],
      [-122, -55],
      [-70, -55],
    ];
    return { pts, k: Array<number>(12).fill(0.08) };
  },
  /** Three level-meter bars of different heights, joined at the foot. */
  eq(): Outline {
    const pts: Point[] = [
      [-166, -40],
      [-64, -40],
      [-56, 22],
      [-50, -160],
      [50, -160],
      [56, 22],
      [64, -96],
      [166, -96],
      [166, 40],
      [166, 140],
      [-166, 140],
      [-166, 40],
    ];
    return { pts, k: [0.08, 0.08, 0.1, 0.08, 0.08, 0.1, 0.08, 0.08, 0.12, 0.08, 0.08, 0.12] };
  },
  /** Three notes sounding together: three round lobes, one chord. */
  trio(): Outline {
    const pts: Point[] = [];
    const k: number[] = [];
    for (let j = 0; j < 3; j++) {
      const c = -90 + 120 * j;
      const [lx, ly] = polar(c, 68);
      for (const d of [-58, 0, 58]) pts.push(polar(c + d, 102, lx, ly));
      pts.push(polar(c + 60, 84));
      k.push(0.2, 0.2, 0.2, 0.12);
    }
    return { pts, k };
  },
  /** A speech bubble, its tail bottom left. */
  bubble(): Outline {
    const e = (deg: number): Point => [172 * Math.cos(rad(deg)), 122 * Math.sin(rad(deg))];
    const shift = ([x, y]: Point): Point => [x, y - 20];
    const pts: Point[] = [
      ...[-90, -55, -20, 15, 50, 80].map((d) => shift(e(d))),
      shift(e(105)),
      [-122, 168],
      shift(e(140)),
      ...[175, 215, 250].map((d) => shift(e(d))),
    ];
    return { pts, k: [0.18, 0.18, 0.18, 0.18, 0.18, 0.16, 0.08, 0.05, 0.08, 0.16, 0.18, 0.18] };
  },
  /** Lips, a cupid's bow on top. */
  mouth(): Outline {
    const pts: Point[] = [
      [0, -50],
      [48, -96],
      [112, -78],
      [172, -8],
      [122, 58],
      [52, 98],
      [0, 106],
      [-52, 98],
      [-122, 58],
      [-172, -8],
      [-112, -78],
      [-48, -96],
    ];
    return { pts, k: [0.08, 0.17, 0.17, 0.06, 0.17, 0.17, 0.17, 0.17, 0.17, 0.06, 0.17, 0.17] };
  },
  /** A microphone: round head, short handle. */
  mic(): Outline {
    const head = (deg: number) => polar(deg, 104, 0, -52);
    const pts: Point[] = [
      head(-90),
      head(-45),
      head(0),
      head(42),
      [34, 56],
      [30, 164],
      [0, 172],
      [-30, 164],
      [-34, 56],
      head(138),
      head(180),
      head(225),
    ];
    return { pts, k: [0.175, 0.175, 0.175, 0.12, 0.1, 0.12, 0.14, 0.12, 0.1, 0.12, 0.175, 0.175] };
  },
} satisfies Record<string, () => Outline>;

export type GlyphId = keyof typeof GLYPHS;
export const GLYPH_IDS = Object.keys(GLYPHS) as GlyphId[];

/** What a slide shows: its dimension's Star, or a glyph. */
export type ListenArt = 'star' | GlyphId;

export type ListenStepId = 'pulse' | 'groove' | 'chords' | 'voice';

export interface ListenStep {
  id: ListenStepId;
  /** The dimension it leads on: decides the print motif (and the Star's long arm). */
  dimension: Dimension;
  title: string;
  text: string;
  /** The Star for this step, and the print for every illustration of it. */
  dna: Dna;
  /** Glyph choices, best first. */
  glyphs: readonly GlyphId[];
  /** Words for the illustration, for screen readers. */
  artLabel: string;
}

const lead = (dimension: Dimension, runner: Dimension): Dna => ({
  tempo: 5,
  groove: 5,
  percussion: 5,
  melody: 5,
  vocals: 5,
  energy: 5,
  [runner]: 7.5,
  [dimension]: 10,
});

/**
 * The four steps, in order: the Learn page's words live here. Each text is about the same length
 * (110–125 characters), so every slide fits 4 lines on a 360 px phone.
 */
export const LISTEN_STEPS: readonly ListenStep[] = [
  {
    id: 'pulse',
    dimension: 'tempo',
    title: 'Find the pulse',
    text: 'Most house has a kick on every beat, called four-on-the-floor. Tap along: slow sits near 118 BPM, fast near 130.',
    dna: lead('tempo', 'percussion'),
    glyphs: ['disc', 'clover', 'square'],
    artLabel: 'A shape pressing down on every beat.',
  },
  {
    id: 'groove',
    dimension: 'groove',
    title: 'Listen for the groove',
    text: 'Does the rhythm march straight, or does it swing and shuffle? Hi-hats, shakers and hand drums usually give it away.',
    dna: lead('groove', 'energy'),
    glyphs: ['ribbon', 'lean', 'bean'],
    artLabel: 'Waves swaying with a shuffle.',
  },
  {
    id: 'chords',
    dimension: 'melody',
    title: 'Follow the bass and chords',
    text: 'Is a warm bassline in charge, or big chords and a melody you could hum? Melody is what splits deep house from melodic house.',
    dna: lead('melody', 'percussion'),
    glyphs: ['eq', 'stack', 'trio'],
    artLabel: 'Stripes stabbing like chords over a bouncing bass.',
  },
  {
    id: 'voice',
    dimension: 'vocals',
    title: 'Notice the voice',
    text: 'No vocals, a chopped-up sample, or a full song with a chorus? How a track uses the voice narrows the field fast.',
    dna: lead('vocals', 'melody'),
    glyphs: ['mouth', 'bubble', 'mic'],
    artLabel: 'Rings rippling out in phrases, like a singer.',
  },
];

/** A step's illustration as an outline. */
export function artOutline(step: ListenStep, art: ListenArt): Outline {
  return art === 'star' ? starPoints(step.dna) : GLYPHS[art]();
}

export const outlinePath = (o: Outline): string => splinePath(o.pts, o.k);

/** How far the outline reaches from the centre. */
export const outlineReach = (o: Outline): number =>
  Math.max(...o.pts.map(([x, y]) => Math.hypot(x, y)));

/** Twice the signed area; positive = clockwise on screen (y down). */
export function signedArea(o: Outline): number {
  return o.pts.reduce((s, [x, y], i) => {
    const [nx, ny] = o.pts[(i + 1) % o.pts.length] as Point;
    return s + x * ny - nx * y;
  }, 0);
}

const cyc = <T>(a: readonly T[], s: number): T[] => a.map((_, i) => a[(i + s) % a.length] as T);

/**
 * `b`, renumbered so its points travel as little as possible on the way from `a` (same shape,
 * another start point). Without it a morph can twist round.
 */
export function alignOutline(a: Outline, b: Outline): Outline {
  let best = 0;
  let bestCost = Infinity;
  for (let s = 0; s < b.pts.length; s++) {
    let cost = 0;
    a.pts.forEach(([x, y], i) => {
      const [bx, by] = b.pts[(i + s) % b.pts.length] as Point;
      cost += (x - bx) ** 2 + (y - by) ** 2;
    });
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best = s;
    }
  }
  return { pts: cyc(b.pts, best), k: cyc(b.k, best) };
}

export function lerpOutline(a: Outline, b: Outline, t: number): Outline {
  return {
    pts: a.pts.map(([x, y], i) => {
      const [bx, by] = b.pts[i] as Point;
      return [x + (bx - x) * t, y + (by - y) * t];
    }),
    k: a.k.map((v, i) => v + ((b.k[i] as number) - v) * t),
  };
}

/** Softer and rounder by `bump` (0–1): points drift to the mean radius, every handle rounds. */
export function liquidOutline(o: Outline, bump: number): Outline {
  if (bump < 1e-6) return o;
  const radii = o.pts.map(([x, y]) => Math.hypot(x, y));
  const mean = radii.reduce((s, r) => s + r, 0) / radii.length;
  return {
    pts: o.pts.map(([x, y], i) => {
      const r = radii[i] as number;
      if (r < 1e-6) return [x, y];
      const f = (r + (mean - r) * 0.45 * bump) / r;
      return [x * f, y * f];
    }),
    k: o.k.map((v) => v + (0.2 - v) * bump),
  };
}

/** An outline mid-morph: eased, renumbered to travel least, rounder towards the middle. */
export function morphOutline(a: Outline, b: Outline, raw: number, liquid: number): Outline {
  const r = Math.min(1, Math.max(0, raw));
  if (r === 0) return a;
  const mid = lerpOutline(a, alignOutline(a, b), smootherstep(r));
  return liquidOutline(mid, Math.sin(Math.PI * r) * Math.min(1, Math.max(0, liquid)));
}

// ---------- Behaviours: what each illustration does while it holds ----------

const frac = (n: number) => n - Math.floor(n);
/** A quick hit that decays: 0 at the hit, peak 1 soon after, back to ~0 by `d` = 1. */
const hit = (d: number, decay: number) => {
  const peakAt = Math.log((decay + 60) / decay) / 60;
  const f = (x: number) => Math.exp(-decay * x) - Math.exp(-(decay + 60) * x);
  return Math.max(0, f(d) / f(peakAt));
};

/** Pulse: a press on every beat (four on the floor). 0–1. */
export const pressAt = (position: number) => hit(frac(position), 6);

/**
 * Groove: a sway from one side (+1, on the beat) to the other (−1, on the off-beat) and back,
 * swung: the off-beat lands late (`swing` of the beat, 0.5 = straight), so it lingers, then
 * rushes. Two beats per there-and-back.
 */
export function swingAt(position: number, swing = 0.62): number {
  const x = frac(position);
  const warp = x < swing ? (0.5 * x) / swing : 0.5 + (0.5 * (x - swing)) / (1 - swing);
  return Math.cos(Math.PI * (Math.floor(position) + warp));
}

/** Chords: a stab on every off-beat (the "and"), as deep-house chords often sit. 0–1. */
export const stabAt = (position: number) => hit(frac(position - 0.5), 7);

/**
 * Voice: how far the rings have flowed out, in ring spacings. They flow for `singBeats` (one
 * spacing a beat, easing in and out, like a sung line), then rest, every `phraseBeats`.
 * Continuous and never going back.
 */
export function flowAt(position: number, phraseBeats = 8, singBeats = 4): number {
  const n = Math.floor(position / phraseBeats);
  const x = position - n * phraseBeats;
  return singBeats * (n + smootherstep(x / singBeats));
}

/**
 * How much the behaviour shows at a beat position (0–1): none while the print grows in, clears
 * or the shape morphs; it eases in over a beat after the print is in and out over a beat before
 * it clears.
 */
export function actAt(position: number, timing: MorphTiming = MORPH): number {
  const t = transitionAt(position, timing);
  if (t.raw > 0) return 0;
  const start = timing.bloomBeats;
  const end = timing.beatsPerShape - timing.morphBeats - timing.clearBeats;
  return smootherstep(t.beat - start) * (1 - smootherstep(t.beat - (end - 1)));
}
