/* eslint-disable @typescript-eslint/no-non-null-assertion -- throwaway lab (P-02) */
/**
 * Sound DNA lab (P-02, dev only): geometry for three candidate directions. Throwaway until one
 * is picked; the winner moves into src/core/dna-shape.ts with tests.
 *
 * Everything is centred on (0, 0) in a frame of radius R. Axes: tempo at the top, then clockwise
 * in DIMENSIONS order. Unlike the current print, values are NOT stretched: the shape is a true
 * measure, so a grid or labels behind it can be read.
 *
 *  1 · Star   — six pointed arms, one per dimension; arm length = value.
 *  2 · Petals — six separate petals from a hub, each with its own pattern (one per dimension).
 *  3 · Wave   — a round sound wave: bumps = the six values, spikes = drums, ripples = groove.
 */
import { DIMENSIONS, clampDna, type Dimension, type Dna } from '../../../core/types';

export const R = 200;
/** Radius of value 0 (the hub) as a share of R; value 10 reaches RIM. */
export const HUB = 0.28;
export const RIM = 0.9;

export type P = readonly [number, number];

const f = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};
const fi = (n: number) => String(Math.round(n) || 0);

export const angleOf = (i: number) => -Math.PI / 2 + (i * Math.PI) / 3;
export const degOf = (i: number) => -90 + i * 60;
export const radiusOf = (v: number) =>
  R * (HUB + ((RIM - HUB) * Math.min(10, Math.max(0, v))) / 10);
export const polar = (a: number, r: number): P => [r * Math.cos(a), r * Math.sin(a)];

/** Deterministic 0–1 noise. */
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Closed Catmull-Rom-style spline through `pts`; `k[i]` is the handle length at point i
 *  (about 0.17 is round, near 0 is a sharp corner). */
export function spline(pts: readonly P[], k: readonly number[]): string {
  const n = pts.length;
  const at = (i: number) => pts[(i + n) % n] as P;
  const kt = (i: number) => k[(i + n) % n] as number;
  let d = `M${f(at(0)[0])},${f(at(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) * kt(i), p1[1] + (p2[1] - p0[1]) * kt(i)];
    const c2 = [p2[0] - (p3[0] - p1[0]) * kt(i + 1), p2[1] - (p3[1] - p1[1]) * kt(i + 1)];
    d += ` C${f(c1[0]!)},${f(c1[1]!)} ${f(c2[0]!)},${f(c2[1]!)} ${f(p2[0])},${f(p2[1])}`;
  }
  return `${d}Z`;
}

const values = (dna: Dna) => {
  const v = clampDna(dna);
  return DIMENSIONS.map((d) => v[d]);
};

export function lead(dna: Dna): { dim: Dimension; index: number } {
  const v = values(dna);
  let index = 0;
  v.forEach((x, i) => {
    if (x > (v[index] as number)) index = i;
  });
  return { dim: DIMENSIONS[index] as Dimension, index };
}

/* ---------------------------------------------------------------- 1 · Star */

/** Tip of each arm. */
export function starTips(dna: Dna): P[] {
  return values(dna).map((v, i) => polar(angleOf(i), radiusOf(v)));
}

/**
 * Six arms with rounded points and soft, concave valleys. `pointy` 0–1: how deep the valleys
 * cut (0 ≈ a rounded hexagon, 1 = a spiky star).
 */
export function starPath(dna: Dna, pointy = 0.6): string {
  const v = values(dna);
  const pts: P[] = [];
  const k: number[] = [];
  v.forEach((x, i) => {
    const t = radiusOf(x);
    const next = radiusOf(v[(i + 1) % 6] as number);
    pts.push(polar(angleOf(i), t));
    k.push(0.06);
    const valley = Math.max(R * HUB * 1.1, Math.min(t, next) * (0.86 - 0.42 * pointy));
    pts.push(polar(angleOf(i) + Math.PI / 6, valley));
    k.push(0.15);
  });
  return spline(pts, k);
}

/** Hexagonal grid rings (values 2.5 / 5 / 7.5 / 10) and the six spokes. */
export function hexRing(value: number): string {
  const r = radiusOf(value);
  return (
    DIMENSIONS.map((_, i) => {
      const [x, y] = polar(angleOf(i), r);
      return `${i ? 'L' : 'M'}${f(x)},${f(y)}`;
    }).join(' ') + 'Z'
  );
}

/* -------------------------------------------------------------- 2 · Petals */

/** One petal along +x from the hub: narrow at the root, full in the middle, pointed tip. */
export function petalPath(value: number, width = 0.17): string {
  const L = radiusOf(value);
  const w = Math.min(R * width, L * 0.48);
  return (
    `M0,0 C${f(L * 0.26)},${f(-w * 1.3)} ${f(L * 0.8)},${f(-w * 1.02)} ${f(L)},0 ` +
    `C${f(L * 0.8)},${f(w * 1.02)} ${f(L * 0.26)},${f(w * 1.3)} 0,0Z`
  );
}

/* ---------------------------------------------------------------- 3 · Wave */

/** Periodic Catmull-Rom over the six radii, at angle `a`. */
function baseRadius(radii: readonly number[], a: number, scale: number): number {
  const u = ((((a + Math.PI / 2) / (Math.PI / 3)) % 6) + 6) % 6;
  const i = Math.floor(u);
  const t = u - i;
  const at = (j: number) => (radii[(j + 6) % 6] as number) * scale;
  const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  );
}

/** Body size as a share of the value radius: leaves room for the meter bars. */
const BODY = 0.8;

const bodyRadius = (dna: Dna, a: number, texture: number) => {
  const v = clampDna(dna);
  const ripple = R * 0.0045 * v.groove * texture * Math.sin(a * 9);
  return baseRadius(values(dna).map(radiusOf), a, BODY) + ripple;
};

/** The body: six smooth bumps (the values), with a soft ripple on the edge from the groove. */
export function waveBody(dna: Dna, texture = 1): string {
  let d = '';
  for (let s = 0; s < 180; s++) {
    const a = -Math.PI / 2 + (s / 180) * Math.PI * 2;
    const [x, y] = polar(a, bodyRadius(dna, a, texture));
    d += `${s ? 'L' : 'M'}${f(x)},${f(y)}`;
  }
  return `${d}Z`;
}

/**
 * Level-meter bars around the body, one path per frame. Taller with more percussion, denser with
 * more energy; each frame re-rolls the heights, so stepping through them looks like a live meter.
 */
export function waveBars(
  dna: Dna,
  { frames = 4, texture = 1 }: { frames?: number; texture?: number } = {},
): { frames: string[]; width: number } {
  const v = clampDna(dna);
  const n = 56 + Math.round(v.energy * 2);
  const out: string[] = [];
  for (let k = 0; k < frames; k++) {
    let d = '';
    for (let j = 0; j < n; j++) {
      const a = -Math.PI / 2 + ((j + 0.5) / n) * Math.PI * 2;
      const r0 = bodyRadius(dna, a, texture) + 11;
      const len = (4 + v.percussion * 2.6 * texture) * (0.15 + 0.85 * hash(j, k + 1) ** 1.4);
      const [x0, y0] = polar(a, r0);
      const [x1, y1] = polar(a, r0 + len);
      d += `M${fi(x0)},${fi(y0)}L${fi(x1)},${fi(y1)}`;
    }
    out.push(d);
  }
  return { frames: out, width: Math.round(((Math.PI * 2 * R * 0.6) / n) * 0.42 * 10) / 10 };
}

/** Droplets that splash out of the lead bump (on the claps). */
export function splash(
  dna: Dna,
  count = 7,
): { x: number; y: number; r: number; tx: number; ty: number }[] {
  const { index } = lead(dna);
  const a0 = angleOf(index);
  const tip = radiusOf(values(dna)[index] as number) * 0.9;
  return Array.from({ length: count }, (_, j) => {
    const a = a0 + (j - (count - 1) / 2) * 0.16 + (hash(j, 9) - 0.5) * 0.1;
    const [x, y] = polar(a, tip + 6);
    const dist = 28 + hash(j, 3) * 40;
    return {
      x: Math.round(x),
      y: Math.round(y),
      r: Math.round(4 + hash(j, 5) * 7),
      tx: Math.round(Math.cos(a) * dist),
      ty: Math.round(Math.sin(a) * dist),
    };
  });
}

/* ---------------------------------------------------------------- shared */

/** Where the dimension labels go (outside the rim). */
export function labelSpots(pad = 20) {
  return DIMENSIONS.map((dim, i) => {
    const a = angleOf(i);
    const [x, y] = polar(a, R * RIM + pad);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return {
      dim,
      x,
      y: y + (sin < -0.9 ? -22 : sin > 0.9 ? 6 : -10),
      anchor: cos > 0.1 ? 'start' : cos < -0.1 ? 'end' : 'middle',
    } as const;
  });
}

/**
 * A star's own shadow drift, seeded from its DNA and name so every style moves a little
 * differently, and the same style always the same way: loop length (beats), direction, start
 * point and the ellipse it traces (px).
 */
export function driftOf(dna: Dna, label: string) {
  const seed =
    values(dna).reduce((s, x, i) => s + x * (i + 1) * 7.3, 0) +
    [...label].reduce((s, ch) => s + (ch.codePointAt(0) ?? 0), 0);
  const h = (n: number) => hash(seed, n);
  return {
    loop: Math.round((3 + h(1) * 2.5) * 100) / 100,
    dir: h(2) > 0.5 ? 'reverse' : 'normal',
    phase: Math.round(h(3) * 100) / 100,
    rx: Math.round((2 + h(4) * 2) * 10) / 10,
    ry: Math.round((2 + h(5) * 2) * 10) / 10,
  };
}
