import { describe, expect, it } from 'vitest';
import {
  MORPH,
  backOut,
  bpmAt,
  echoesAt,
  liftAt,
  lerpDna,
  morphLook,
  morphStar,
  printOrigin,
  printPhase,
  printStagger,
  smootherstep,
  staggerK,
  transitionAt,
} from './dna-morph';
import { printElements, starPath } from './dna-shape';
import type { Dna } from './types';

const deep: Dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };
const bass: Dna = { tempo: 7, groove: 4, percussion: 1, melody: 2, vocals: 3, energy: 9 };
const afro: Dna = { tempo: 4, groove: 6, percussion: 9, melody: 5, vocals: 5, energy: 5 };
const soulful: Dna = { tempo: 5, groove: 5, percussion: 5, melody: 8, vocals: 9, energy: 4 };
const minimal: Dna = { tempo: 6, groove: 7, percussion: 4, melody: 1, vocals: 1, energy: 5 };
const garage: Dna = { tempo: 9, groove: 9, percussion: 3, melody: 6, vocals: 8, energy: 6 };

const commands = (d: string) => d.replace(/[^MCZ]/g, '');

describe('easing', () => {
  it('smootherstep runs 0 → 1, clamped, symmetric', () => {
    expect(smootherstep(-1)).toBe(0);
    expect(smootherstep(0)).toBe(0);
    expect(smootherstep(0.5)).toBeCloseTo(0.5);
    expect(smootherstep(1)).toBe(1);
    expect(smootherstep(2)).toBe(1);
    expect(smootherstep(0.2) + smootherstep(0.8)).toBeCloseTo(1);
  });
  it('backOut ends at 1 and overshoots on the way', () => {
    expect(backOut(0)).toBeCloseTo(0);
    expect(backOut(1)).toBeCloseTo(1);
    expect(Math.max(...[0.6, 0.7, 0.8, 0.9].map((t) => backOut(t)))).toBeGreaterThan(1);
  });
});

describe('transitionAt', () => {
  it('holds for the first 8 - morphBeats beats, then morphs to the next shape', () => {
    expect(transitionAt(0)).toEqual({ from: 0, to: 0, raw: 0, beat: 0 });
    expect(transitionAt(6.4)).toMatchObject({ from: 0, to: 0, raw: 0 });
    expect(transitionAt(6.5)).toMatchObject({ from: 0, to: 1, raw: 0 });
    expect(transitionAt(7.25).raw).toBeCloseTo(0.5);
    expect(transitionAt(8)).toMatchObject({ from: 1, to: 1, raw: 0, beat: 0 });
    expect(transitionAt(19)).toMatchObject({ from: 2, to: 2, beat: 3 });
  });
  it('follows the timing it is given', () => {
    const t = { ...MORPH, morphBeats: 2 };
    expect(transitionAt(6, t)).toMatchObject({ to: 1, raw: 0 });
    expect(transitionAt(7, t).raw).toBeCloseTo(0.5);
  });
});

describe('morphStar', () => {
  it('starts and ends on the two real Stars', () => {
    const a = morphStar(deep, garage, 0, 1);
    const b = morphStar(deep, garage, 1, 1);
    expect(starPath(a.dna, a.look)).toBe(starPath(deep));
    expect(starPath(b.dna, b.look)).toBe(starPath(garage));
  });
  it('every frame is the same 12-segment spline, so the browser can draw any in-between', () => {
    const shape = commands(starPath(deep));
    for (let raw = 0; raw <= 1; raw += 0.05) {
      const s = morphStar(bass, soulful, raw, 1);
      expect(commands(starPath(s.dna, s.look))).toBe(shape);
    }
  });
  it('is rounder in the middle when liquid, and untouched when not', () => {
    expect(morphLook(0.5, 0)).toEqual({});
    const mid = morphLook(0.5, 1);
    expect(mid.pointy).toBeCloseTo(0);
    expect(mid.tipRound).toBeCloseTo(0.2);
    expect(morphLook(0, 1)).toEqual({});
  });
  it('blends the DNA itself', () => {
    expect(lerpDna(deep, garage, 0.5).tempo).toBeCloseTo(6.5);
    expect(lerpDna(deep, garage, 0)).toEqual(deep);
  });
});

describe('liftAt', () => {
  it('rises during the morph and peaks in the middle', () => {
    expect(liftAt(6)).toBe(0);
    expect(liftAt(7.25)).toBeCloseTo(1);
  });
  it('lands with a press: briefly below 0, then settles', () => {
    const after = [0.05, 0.1, 0.2, 0.3].map((b) => liftAt(8 + b));
    expect(Math.min(...after)).toBeLessThan(-0.05);
    expect(Math.abs(liftAt(8 + 2.5))).toBeLessThan(0.001);
  });
  it('has no jump at the landing', () => {
    expect(Math.abs(liftAt(7.999) - liftAt(8.001))).toBeLessThan(0.02);
  });
});

describe('bpmAt', () => {
  const bpms = [121, 128, 120];
  it("is each shape's own BPM while it holds", () => {
    expect(bpmAt(3, bpms)).toBe(121);
    expect(bpmAt(11, bpms)).toBe(128);
    expect(bpmAt(27, bpms)).toBe(121); // wraps round
  });
  it('glides to the next during the morph', () => {
    const mid = bpmAt(7.25, bpms);
    expect(mid).toBeGreaterThan(121);
    expect(mid).toBeLessThan(128);
  });
});

describe('echoesAt', () => {
  it('throws one echo per beat while the shape holds', () => {
    const [a, b] = echoesAt(3.1);
    expect(a.opacity).toBeGreaterThan(0.5);
    expect(b.opacity).toBe(0);
    expect(echoesAt(3.9)[0].opacity).toBe(0);
  });
  it('goes quiet during the morph', () => {
    expect(echoesAt(7.1)[0].opacity).toBe(0);
  });
  it('doubles and widens the landing echo', () => {
    const [a, b] = echoesAt(8.3);
    expect(a.opacity).toBeGreaterThan(0);
    expect(b.opacity).toBeGreaterThan(0);
    expect(a.width).toBeGreaterThan(1);
  });
});

describe('printPhase', () => {
  it('grows in after landing, holds, then clears right before the morph', () => {
    expect(printPhase(8)).toMatchObject({ shape: 1, grow: 0, clear: 0 });
    expect(printPhase(8.5).grow).toBeCloseTo(0.5);
    expect(printPhase(11)).toMatchObject({ grow: 1, clear: 0 });
    expect(printPhase(13.5)).toMatchObject({ clear: 0 }); // clear starts at 8 - 1.5 - 1
    expect(printPhase(14).clear).toBeCloseTo(0.5);
    expect(printPhase(14.5).clear).toBe(1);
    expect(printPhase(15)).toMatchObject({ shape: 1, clear: 1 });
  });
});

describe('printStagger', () => {
  it('gives every element a place from 0 to 1, for every motif', () => {
    for (const dna of [deep, bass, afro, soulful, minimal, garage]) {
      const els = printElements(dna);
      const t = printStagger(dna, els);
      expect(t).toHaveLength(els.length);
      expect(Math.min(...t)).toBe(0);
      expect(Math.max(...t)).toBe(1);
    }
  });
  it('puts the dense side first: big dots get small stagger values', () => {
    const els = printElements(afro);
    const t = printStagger(afro, els);
    const r = els.map((e) => (e.kind === 'circle' ? e.r : 0));
    const big = t[r.indexOf(Math.max(...r))] ?? 1;
    const small = t[r.indexOf(Math.min(...r))] ?? 0;
    expect(big).toBeLessThan(small);
  });
  it('rays grow from the print origin', () => {
    const [x, y] = printOrigin(bass);
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  });
});

describe('staggerK', () => {
  it('runs 0 → 1 for every element within the window', () => {
    for (const t of [0, 0.5, 1]) {
      expect(staggerK(0, t)).toBe(0);
      expect(staggerK(1, t)).toBe(1);
    }
  });
  it('starts the early elements first', () => {
    expect(staggerK(0.3, 0)).toBeGreaterThan(staggerK(0.3, 1));
  });
});
