/**
 * Sound DNA as a shape (P-02, D42, D45): the "Star". Six arms, one per DNA dimension (tempo at
 * the top, then clockwise in DIMENSIONS order); each arm is as long as its value, on a true scale,
 * so a grid or labels behind it can be read. A print pattern inside says what leads the sound.
 * Pure and deterministic; rendering lives in `src/components/dna/SoundDna.astro`.
 *
 * To change the look everywhere, tune `STAR` (shape) here and the `.dna` styles in
 * `src/styles/components.css` (colours, motion). Every page draws the DNA through `SoundDna`, and
 * `/dev/sound-dna` previews it in each place it is used.
 *
 * Frame: centred on (0, 0) with radius `DNA_R`. The print (`printElements`) is drawn in a
 * `size` × `size` frame from (0, 0); shift it by -size / 2 to centre it.
 *
 * Print: the motif comes from the strongest dimension, the fade starts on the runner-up's side
 * and dies out across the shape (halftone: elements shrink, there is no colour gradient), and
 * the density follows tempo.
 */
import { DIMENSIONS, clampDna, type Dimension, type Dna } from './types';

/** Frame radius (user units). */
export const DNA_R = 200;

/** Every knob of the star's look, as shares of DNA_R where they are lengths. */
export const STAR = {
  /** Radius of value 0 (the arms start here). */
  hub: 0.28,
  /** Radius of value 10. */
  rim: 0.9,
  /** How deep the valleys between arms cut: 0 is a rounded hexagon, 1 a spiky star. */
  pointy: 0.3,
  /** Spline handle at the tips (0 = sharp point) and in the valleys (about 0.17 = round). */
  tipRound: 0.06,
  valleyRound: 0.15,
} as const;

export type Point = readonly [number, number];
export type Motif = 'dots' | 'stripes' | 'waves' | 'rings' | 'rays' | 'dashes';

export const MOTIFS: Readonly<Record<Dimension, Motif>> = {
  percussion: 'dots',
  melody: 'stripes',
  groove: 'waves',
  vocals: 'rings',
  energy: 'rays',
  tempo: 'dashes',
};

/** Angle of dimension `i` (radians): tempo straight up, then clockwise. */
export const angleOf = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / DIMENSIONS.length;
const round1 = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
};
const polar = (a: number, r: number): Point => [r * Math.cos(a), r * Math.sin(a)];

/** Distance from the centre for a value (0–10, clamped). Linear, so the shape is a measure. */
export function radiusOf(value: number): number {
  const v = Math.min(10, Math.max(0, Number.isNaN(value) ? 5 : value));
  return DNA_R * (STAR.hub + ((STAR.rim - STAR.hub) * v) / 10);
}

/** The point on axis `i` at `value`. */
export const axisPoint = (i: number, value: number): Point => polar(angleOf(i), radiusOf(value));

/** Tip of each arm, in DIMENSIONS order. */
export function starTips(dna: Dna): Point[] {
  const v = clampDna(dna);
  return DIMENSIONS.map((d, i) => axisPoint(i, v[d]));
}

/** Closed spline through `pts`; `k[i]` is the handle length at point i (shares of the chord). */
export function splinePath(pts: readonly Point[], k: readonly number[]): string {
  const n = pts.length;
  const at = (i: number) => pts[(i + n) % n] as Point;
  const kt = (i: number) => k[(i + n) % n] as number;
  const p = (x: number, y: number) => `${round1(x)},${round1(y)}`;
  let d = `M${p(...at(0))}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) * kt(i);
    const c1y = p1[1] + (p2[1] - p0[1]) * kt(i);
    const c2x = p2[0] - (p3[0] - p1[0]) * kt(i + 1);
    const c2y = p2[1] - (p3[1] - p1[1]) * kt(i + 1);
    d += ` C${p(c1x, c1y)} ${p(c2x, c2y)} ${p(...p2)}`;
  }
  return `${d}Z`;
}

/** The knobs `starPath` reads; a caller can override some. */
export type StarLook = { readonly [K in keyof typeof STAR]: number };

/**
 * The star's spline points: tip of arm 0, the valley after it, tip of arm 1, … (12 points, from
 * the top, clockwise), with the handle length at each. `look` overrides the `STAR` knobs.
 */
export function starPoints(dna: Dna, look: Partial<StarLook> = {}): { pts: Point[]; k: number[] } {
  const star = { ...STAR, ...look };
  const radius = (value: number) => DNA_R * (star.hub + ((star.rim - star.hub) * value) / 10);
  const v = clampDna(dna);
  const r = DIMENSIONS.map((d) => radius(v[d]));
  const pts: Point[] = [];
  const k: number[] = [];
  r.forEach((t, i) => {
    const next = r[(i + 1) % r.length] as number;
    pts.push(polar(angleOf(i), t));
    k.push(star.tipRound);
    const valley = Math.max(
      DNA_R * star.hub * 1.1,
      Math.min(t, next) * (0.86 - 0.42 * star.pointy),
    );
    pts.push(polar(angleOf(i) + Math.PI / DIMENSIONS.length, valley));
    k.push(star.valleyRound);
  });
  return { pts, k };
}

/**
 * The star outline: six rounded tips with a soft valley between each pair. A valley sits halfway
 * between two axes, cut in from the shorter neighbour by `STAR.pointy`.
 */
export function starPath(dna: Dna, look: Partial<StarLook> = {}): string {
  const { pts, k } = starPoints(dna, look);
  return splinePath(pts, k);
}

/** Grid ring at `value` (a hexagon through the six axes). */
export function gridRing(value: number): string {
  return (
    DIMENSIONS.map((_, i) => {
      const [x, y] = axisPoint(i, value);
      return `${i ? 'L' : 'M'}${round1(x)},${round1(y)}`;
    }).join(' ') + 'Z'
  );
}

/** Largest arm radius: how far the shape reaches from the centre. */
export function starReach(dna: Dna): number {
  return Math.max(...starTips(dna).map(([x, y]) => Math.hypot(x, y)));
}

/** Deterministic 0–1 noise. */
const noise = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export interface Drift {
  /** Beats per loop. */
  loop: number;
  direction: 'normal' | 'reverse';
  /** Where in the loop it starts, 0–1. */
  phase: number;
  /** Ellipse radii in user units. */
  rx: number;
  ry: number;
}

/**
 * How the offset shadow drifts: seeded from the DNA and a name, so every style moves a little
 * differently and the same style always the same way. About one loop per 4 beats.
 */
export function driftOf(dna: Dna, name: string): Drift {
  const v = clampDna(dna);
  const seed =
    DIMENSIONS.reduce((s, d, i) => s + v[d] * (i + 1) * 7.3, 0) +
    [...name].reduce((s, ch) => s + (ch.codePointAt(0) ?? 0), 0);
  const h = (n: number) => noise(seed, n);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    loop: r2(3 + h(1) * 2.5),
    direction: h(2) > 0.5 ? 'reverse' : 'normal',
    phase: r2(h(3)),
    rx: r2(2 + h(4) * 2),
    ry: r2(2 + h(5) * 2),
  };
}

export interface PrintSpec {
  /** Strongest dimension: decides the motif. Ties go to the earlier dimension. */
  lead: Dimension;
  /** Second strongest: the fade starts on its side. */
  runner: Dimension;
  motif: Motif;
}

export function printSpec(dna: Dna): PrintSpec {
  const v = clampDna(dna);
  const ranked = [...DIMENSIONS].sort(
    (a, b) => v[b] - v[a] || DIMENSIONS.indexOf(a) - DIMENSIONS.indexOf(b),
  );
  const lead = ranked[0] as Dimension;
  return { lead, runner: ranked[1] as Dimension, motif: MOTIFS[lead] };
}

export type PrintElement =
  | { kind: 'circle'; cx: number; cy: number; r: number }
  | { kind: 'ring'; cx: number; cy: number; r: number; width: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number }
  | { kind: 'polyline'; points: string; width: number }
  | { kind: 'polygon'; points: string };

/**
 * The print, in a `size` × `size` frame from (0, 0) (centre it with a -size / 2 shift). It covers
 * the whole frame; clip it to the star.
 * Fills and strokes are left to the renderer (one ink).
 */
export function printElements(dna: Dna, size = 400): PrintElement[] {
  const v = clampDna(dna);
  const { runner, motif } = printSpec(v);
  const c = size / 2;
  const a = angleOf(DIMENSIONS.indexOf(runner));
  const O: Point = [c + Math.cos(a) * size * 0.5, c + Math.sin(a) * size * 0.5];
  const u: Point = [-Math.cos(a), -Math.sin(a)]; // fade direction, into the shape
  const w: Point = [-u[1], u[0]]; // across the fade
  const s = size / (9 + v.tempo * 0.8); // spacing: denser when faster
  const span = size * 0.95;
  const fade = (t: number) => Math.max(0, 1 - t) ** 1.15;
  const tAt = (x: number, y: number) => ((x - O[0]) * u[0] + (y - O[1]) * u[1]) / span;
  const visible = (k: number) => k >= 0.08;
  const out: PrintElement[] = [];

  if (motif === 'dots' || motif === 'dashes') {
    for (let row = -1; row * s * 0.87 < size + s; row++) {
      for (let col = -1; col * s < size + s; col++) {
        const x = col * s + (row % 2 ? s / 2 : 0);
        const y = row * s * 0.87;
        const k = fade(tAt(x, y));
        if (!visible(k)) continue;
        if (motif === 'dots') {
          out.push({ kind: 'circle', cx: round1(x), cy: round1(y), r: round1(s * 0.46 * k) });
        } else {
          const L = s * 0.42 * k;
          out.push({
            kind: 'line',
            x1: round1(x - w[0] * L),
            y1: round1(y - w[1] * L),
            x2: round1(x + w[0] * L),
            y2: round1(y + w[1] * L),
            width: round1(s * 0.26),
          });
        }
      }
    }
  } else if (motif === 'stripes' || motif === 'waves') {
    for (let d = s * 0.4; d < size * 1.1; d += s) {
      const k = fade(d / span);
      if (!visible(k)) continue;
      const P: Point = [O[0] + u[0] * d, O[1] + u[1] * d];
      if (motif === 'stripes') {
        out.push({
          kind: 'line',
          x1: round1(P[0] - w[0] * size),
          y1: round1(P[1] - w[1] * size),
          x2: round1(P[0] + w[0] * size),
          y2: round1(P[1] + w[1] * size),
          width: round1(s * 0.55 * k),
        });
      } else {
        const pts: string[] = [];
        for (let q = -size; q <= size; q += size / 48) {
          const amp = s * 0.32 * Math.sin(q / (s * 0.55));
          pts.push(
            `${round1(P[0] + w[0] * q + u[0] * amp)},${round1(P[1] + w[1] * q + u[1] * amp)}`,
          );
        }
        out.push({ kind: 'polyline', points: pts.join(' '), width: round1(s * 0.42 * k) });
      }
    }
  } else if (motif === 'rings') {
    for (let r = s * 0.6; r < size * 1.2; r += s) {
      const k = fade(r / span);
      if (!visible(k)) continue;
      out.push({
        kind: 'ring',
        cx: round1(O[0]),
        cy: round1(O[1]),
        r: round1(r),
        width: round1(s * 0.5 * k),
      });
    }
  } else {
    // rays: thin tapered wedges fanning out from the runner-up side, like a flyer sunburst
    const base = Math.atan2(u[1], u[0]);
    const n = 17;
    const half = s * 0.32;
    const L = size * 1.05;
    for (let i = 0; i < n; i++) {
      const ang = base - 1.35 + (2.7 * i) / (n - 1);
      const d: Point = [Math.cos(ang), Math.sin(ang)];
      const p: Point = [-d[1], d[0]];
      const pts: Point[] = [
        [O[0] + p[0] * half, O[1] + p[1] * half],
        [O[0] - p[0] * half, O[1] - p[1] * half],
        [O[0] + d[0] * L, O[1] + d[1] * L],
      ];
      out.push({
        kind: 'polygon',
        points: pts.map(([x, y]) => `${round1(x)},${round1(y)}`).join(' '),
      });
    }
  }
  return out;
}
