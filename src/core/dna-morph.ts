/**
 * "Lift & Land" (H-02): the Sound DNA Star changing from one style into another, timed to the
 * beat. Pure and deterministic: every frame is a function of one number, the beat position, so
 * the browser driver (`src/lib/star-motion.ts`) can pause, slow down or skip without state.
 *
 * The metaphor is a sticker: it is lifted off the page (bigger, shadow further out), reshaped in
 * the air and pressed back down on the "one" of the next bar, with a small spring.
 *
 * One shape lasts `beatsPerShape` beats (8). Counting from its landing at beat 0:
 *  - 0 … `bloomBeats`: the new print grows in from its runner-up side (halftone, no fade).
 *  - then a hold: one echo outline per beat.
 *  - `clearBeats` before the morph: the print shrinks away, faint end first.
 *  - the last `morphBeats` (≤ 2): lift and morph into the next shape. Halfway through, the Star
 *    softens towards a rounded hexagon (`liquid`), so no frame is sharp. The shadow follows a
 *    little late (`shadowLag`), the tempo glides to the next style's BPM.
 *
 * Shapes blend in DNA space, so every in-between frame is a real Star (same 12-point spline,
 * tempo on top), never a cross-fade of two outlines.
 */
import { DNA_R, STAR, angleOf, printSpec, type PrintElement, type StarLook } from './dna-shape';
import { DIMENSIONS, clampDna, type Dna } from './types';

export interface MorphTiming {
  /** Beats each shape lasts, landing to landing. */
  beatsPerShape: number;
  /** Beats the morph takes (the end of each shape). */
  morphBeats: number;
  /** Beats the old print takes to clear, just before the morph. */
  clearBeats: number;
  /** Beats the new print takes to grow in, right after landing. */
  bloomBeats: number;
  /** How round the Star gets mid-morph: 0 = not at all, 1 = a rounded hexagon. */
  liquid: number;
  /** Share of the morph the shadow trails the body by. */
  shadowLag: number;
}

export const MORPH: MorphTiming = {
  beatsPerShape: 8,
  morphBeats: 1.5,
  clearBeats: 1,
  bloomBeats: 1,
  liquid: 0.6,
  shadowLag: 0.15,
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Ease with zero speed at both ends (C2): soft starts and stops. */
export const smootherstep = (t: number) => {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** Ease out with a small overshoot past 1 (for things popping in). */
export const backOut = (t: number, s = 1.2) => {
  const x = clamp01(t) - 1;
  return 1 + x * x * ((s + 1) * x + s);
};

export function lerpDna(a: Dna, b: Dna, t: number): Dna {
  const x = clampDna(a);
  const y = clampDna(b);
  return Object.fromEntries(DIMENSIONS.map((d) => [d, x[d] + (y[d] - x[d]) * t])) as Dna;
}

/** Where a beat position sits: which shape, and how far into the morph to the next one. */
export interface Transition {
  /** Index of the shape being left (or held), not wrapped. */
  from: number;
  /** Index of the shape coming in; equals `from` outside the morph. */
  to: number;
  /** Morph progress 0–1, linear; 0 outside the morph. */
  raw: number;
  /** Beat within the current shape, 0 to `beatsPerShape`. */
  beat: number;
}

export function transitionAt(position: number, timing: MorphTiming = MORPH): Transition {
  const { beatsPerShape: n, morphBeats: m } = timing;
  const from = Math.floor(position / n);
  const beat = position - from * n;
  if (beat < n - m) return { from, to: from, raw: 0, beat };
  return { from, to: from + 1, raw: (beat - (n - m)) / m, beat };
}

/** The STAR knobs mid-morph: rounder towards the middle, back to normal at both ends. */
export function morphLook(raw: number, liquid: number): Partial<StarLook> {
  const bump = Math.sin(Math.PI * clamp01(raw)) * clamp01(liquid);
  if (bump < 1e-6) return {};
  return {
    pointy: STAR.pointy * (1 - bump),
    tipRound: STAR.tipRound + (0.2 - STAR.tipRound) * bump,
    valleyRound: STAR.valleyRound + (0.19 - STAR.valleyRound) * bump,
  };
}

/** A Star mid-morph: the DNA and look to draw with `starPath`. */
export function morphStar(a: Dna, b: Dna, raw: number, liquid: number) {
  return { dna: lerpDna(a, b, smootherstep(raw)), look: morphLook(raw, liquid) };
}

/**
 * How lifted the Star is (0 on the page, 1 fully lifted, negative = pressed in by the landing).
 * Up and down as a half sine over the morph; after landing a damped spring whose first speed
 * matches the drop, so the landing has weight instead of stopping dead.
 */
export function liftAt(position: number, timing: MorphTiming = MORPH): number {
  const t = transitionAt(position, timing);
  if (t.raw > 0) return Math.sin(Math.PI * t.raw);
  const x = t.beat; // beats since landing
  const omega = (2 * Math.PI) / 0.8;
  const amp = Math.PI / timing.morphBeats / omega; // matches the drop's speed at landing
  const spring = -amp * Math.exp(-4 * x) * Math.sin(omega * x);
  return Math.abs(spring) < 1e-4 ? 0 : spring;
}

/** Tempo at a beat position: each shape's own BPM, gliding to the next one during the morph. */
export function bpmAt(position: number, bpms: readonly number[], timing: MorphTiming = MORPH) {
  const t = transitionAt(position, timing);
  const at = (i: number) => bpms[((i % bpms.length) + bpms.length) % bpms.length] as number;
  return at(t.from) + (at(t.to) - at(t.from)) * smootherstep(t.raw);
}

export interface Echo {
  /** Scale about the Star's centre. */
  scale: number;
  opacity: number;
  /** Stroke width multiplier. */
  width: number;
}

/**
 * The two echo outlines at a beat position. One per beat while the shape holds; none while it
 * morphs; on the landing beat a stronger, wider one with a second right behind it.
 */
export function echoesAt(position: number, timing: MorphTiming = MORPH): [Echo, Echo] {
  const t = transitionAt(position, timing);
  const off: Echo = { scale: 1, opacity: 0, width: 1 };
  const ring = (e: number, reach: number, strength: number, width: number): Echo => {
    if (e < 0 || e >= 0.75) return off;
    const k = e / 0.75;
    return {
      scale: 1 + reach * (1 - (1 - k) ** 3),
      opacity: strength * (1 - k),
      width,
    };
  };
  const quiet = t.raw > 0 ? 1 - clamp01(t.raw * 4) : 1;
  const e = t.beat - Math.floor(t.beat);
  if (t.beat < 1) {
    // The landing: wider, stronger, doubled.
    return [ring(e, 0.4, 1, 1.4), ring(e - 0.2, 0.3, 0.7, 1)];
  }
  const one = ring(e, 0.28, 0.9, 1);
  return [{ ...one, opacity: one.opacity * quiet }, off];
}

/** Print visibility windows at a beat position: `in` grows 0→1, `out` shrinks 0→1. */
export function printPhase(position: number, timing: MorphTiming = MORPH) {
  const t = transitionAt(position, timing);
  const { beatsPerShape: n, morphBeats: m, clearBeats: c, bloomBeats: b } = timing;
  if (t.raw > 0) return { shape: t.from, grow: 0, clear: 1 };
  const clearStart = n - m - c;
  return {
    shape: t.from,
    grow: clamp01(t.beat / b),
    clear: clamp01((t.beat - clearStart) / c),
  };
}

/**
 * Each print element's place in the reveal, 0 to 1: 0 on the runner-up side (where the print is
 * densest), 1 at the faint end. The print grows in from 0 and clears from 1. Rays (which fan out
 * from one point) go by angle: the middle ray first.
 */
export function printStagger(dna: Dna, elements: readonly PrintElement[], size = 2 * DNA_R) {
  const a = angleOf(DIMENSIONS.indexOf(printSpec(dna).runner));
  const O = printOrigin(dna, size);
  const u = [-Math.cos(a), -Math.sin(a)] as const;
  const along = (x: number, y: number) => (x - O[0]) * u[0] + (y - O[1]) * u[1];
  const keys = elements.map((el) => {
    switch (el.kind) {
      case 'circle':
        return along(el.cx, el.cy);
      case 'ring':
        return el.r;
      case 'line':
        return along((el.x1 + el.x2) / 2, (el.y1 + el.y2) / 2);
      case 'polyline': {
        const pts = el.points.split(' ');
        const [x0, y0] = (pts[0] ?? '0,0').split(',').map(Number);
        const [x1, y1] = (pts.at(-1) ?? '0,0').split(',').map(Number);
        return along(((x0 ?? 0) + (x1 ?? 0)) / 2, ((y0 ?? 0) + (y1 ?? 0)) / 2);
      }
      case 'polygon': {
        const p = el.points.split(' ').map((s) => s.split(',').map(Number));
        const [tx = 0, ty = 0] = p[2] ?? [];
        const dir = Math.atan2(ty - O[1], tx - O[0]);
        const base = Math.atan2(u[1], u[0]);
        return Math.abs(Math.atan2(Math.sin(dir - base), Math.cos(dir - base)));
      }
    }
  });
  const lo = Math.min(...keys);
  const hi = Math.max(...keys);
  return keys.map((k) => (hi - lo < 1e-9 ? 0 : (k - lo) / (hi - lo)));
}

/**
 * One element's size (0–1) in a staggered reveal at progress `p` (0–1), for an element at stagger
 * `t` (0–1). `spread` is how much of the window the stagger takes: 0 = all at once.
 */
export function staggerK(p: number, t: number, spread = 0.6) {
  return clamp01(p * (1 + spread) - t * spread);
}

/** Point every rays wedge grows from (the print's origin on the runner-up side), 0..size frame. */
export function printOrigin(dna: Dna, size = 2 * DNA_R): readonly [number, number] {
  const { runner } = printSpec(dna);
  const a = angleOf(DIMENSIONS.indexOf(runner));
  const c = size / 2;
  return [c + Math.cos(a) * c, c + Math.sin(a) * c];
}
