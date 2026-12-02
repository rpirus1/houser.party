/**
 * Sound DNA as a shape (P-02, D42): the six DNA values become a smooth closed blob, and a
 * print pattern inside it says what leads the sound. Pure and deterministic; rendering lives in
 * `src/components/dna/SoundDna.astro` (and a React twin for the game screens).
 *
 * Shape: each dimension pushes one control point outwards (tempo at the top, then clockwise in
 * DIMENSIONS order), joined by a closed Catmull-Rom spline. Values are stretched away from the
 * style's own mean so similar styles still get different silhouettes, then scaled so the
 * strongest dimension always reaches the edge: the shape is an identity, the exact numbers live
 * in the labels and the table next to it.
 *
 * Print: the motif comes from the strongest dimension, the fade starts on the runner-up's side
 * and dies out across the shape (halftone: elements shrink, there is no colour gradient), and
 * the density follows tempo.
 */
import { DIMENSIONS, clampDna, type Dimension, type Dna } from './types';

/** Radii as a share of the frame size. */
export const BLOB_MIN = 0.22;
export const BLOB_MAX = 0.46;
/** How far values are pushed away from the style's mean before scaling. */
const STRETCH = 1.5;
const FLOOR = 0.6;
/** Spline tension: 1 is plain Catmull-Rom, higher is rounder. */
const TENSION = 1.1;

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

const angleOf = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / DIMENSIONS.length;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Control points of the blob in a `size` × `size` frame, centred. */
export function blobPoints(dna: Dna, size = 400): Point[] {
  const v = clampDna(dna);
  const c = size / 2;
  const mean = DIMENSIONS.reduce((s, d) => s + v[d], 0) / DIMENSIONS.length;
  const stretched = DIMENSIONS.map((d) => Math.max(FLOOR, mean + (v[d] - mean) * STRETCH));
  const scale = 10 / Math.max(...stretched);
  return stretched.map((s, i) => {
    const r = size * (BLOB_MIN + (BLOB_MAX - BLOB_MIN) * Math.min(1, (s * scale) / 10));
    const a = angleOf(i);
    return [c + r * Math.cos(a), c + r * Math.sin(a)] as const;
  });
}

/** SVG path data for the blob: a closed Catmull-Rom spline as six cubic Béziers. */
export function blobPath(dna: Dna, size = 400): string {
  const p = blobPoints(dna, size);
  const n = p.length;
  const k = TENSION / 6;
  const at = (i: number) => p[(i + n) % n] as Point;
  let d = `M${round1(at(0)[0])},${round1(at(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1: Point = [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
    d += ` C${round1(c1[0])},${round1(c1[1])} ${round1(c2[0])},${round1(c2[1])} ${round1(p2[0])},${round1(p2[1])}`;
  }
  return `${d}Z`;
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
 * The print, in the same frame as `blobPath`. It covers the whole frame; clip it to the blob.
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
