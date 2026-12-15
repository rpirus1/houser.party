import { describe, expect, it } from 'vitest';
import { MORPH } from './dna-morph';
import { printSpec, starPath } from './dna-shape';
import {
  GLYPHS,
  GLYPH_IDS,
  LISTEN_STEPS,
  OUTLINE_POINTS,
  actAt,
  alignOutline,
  artOutline,
  flowAt,
  lerpOutline,
  liquidOutline,
  morphOutline,
  outlinePath,
  outlineReach,
  pressAt,
  signedArea,
  stabAt,
  swingAt,
  type Outline,
} from './listen-art';

const commands = (d: string) => d.replace(/[^MCZ]/g, '');
const sameShape = (a: Outline, b: Outline) => {
  const key = (o: Outline) =>
    o.pts
      .map(([x, y], i) => `${x.toFixed(3)},${y.toFixed(3)},${(o.k[i] ?? 0).toFixed(3)}`)
      .sort()
      .join(' ');
  return key(a) === key(b);
};
const allOutlines = LISTEN_STEPS.flatMap((s) => [
  artOutline(s, 'star'),
  ...s.glyphs.map((g) => artOutline(s, g)),
]);

describe('the four steps', () => {
  it('lead on tempo, groove, melody and vocals, so they wear dashes, waves, stripes and rings', () => {
    expect(LISTEN_STEPS.map((s) => printSpec(s.dna).motif)).toEqual([
      'dashes',
      'waves',
      'stripes',
      'rings',
    ]);
    expect(LISTEN_STEPS.map((s) => printSpec(s.dna).lead)).toEqual(
      LISTEN_STEPS.map((s) => s.dimension),
    );
  });
  it('each offers three glyphs of its own, and every glyph belongs to one step', () => {
    const used = LISTEN_STEPS.flatMap((s) => s.glyphs);
    expect(used).toHaveLength(12);
    expect(new Set(used).size).toBe(12);
    expect([...used].sort()).toEqual([...GLYPH_IDS].sort());
  });
});

describe('outlines', () => {
  it('every illustration has 12 points and 12 handles, clockwise, inside the print frame', () => {
    for (const o of allOutlines) {
      expect(o.pts).toHaveLength(OUTLINE_POINTS);
      expect(o.k).toHaveLength(OUTLINE_POINTS);
      expect(signedArea(o)).toBeGreaterThan(0);
      // The print covers a 400 × 400 square round the centre.
      expect(Math.max(...o.pts.flat().map(Math.abs))).toBeLessThanOrEqual(185);
      expect(outlineReach(o)).toBeGreaterThan(140);
    }
  });
  it('a Star outline draws exactly the Star', () => {
    const step = LISTEN_STEPS[0];
    if (!step) throw new Error('no steps');
    expect(outlinePath(artOutline(step, 'star'))).toBe(starPath(step.dna));
  });
  it('glyphs are deterministic', () => {
    for (const id of GLYPH_IDS) expect(outlinePath(GLYPHS[id]())).toBe(outlinePath(GLYPHS[id]()));
  });
});

describe('morphing outlines', () => {
  const [a, b] = [GLYPHS.clover(), GLYPHS.ribbon()];
  it('alignment keeps the shape and never travels further than no alignment', () => {
    const al = alignOutline(a, b);
    expect(sameShape(al, b)).toBe(true);
    const cost = (x: Outline, y: Outline) =>
      x.pts.reduce((s, [px, py], i) => {
        const [qx, qy] = y.pts[i] ?? [0, 0];
        return s + (px - qx) ** 2 + (py - qy) ** 2;
      }, 0);
    expect(cost(a, al)).toBeLessThanOrEqual(cost(a, b) + 1e-9);
  });
  it('starts on the first shape, ends on the second, with the same commands every frame', () => {
    expect(outlinePath(morphOutline(a, b, 0, 0.6))).toBe(outlinePath(a));
    expect(sameShape(morphOutline(a, b, 1, 0.6), b)).toBe(true);
    for (let r = 0; r <= 1; r += 0.05) {
      expect(commands(outlinePath(morphOutline(a, b, r, 0.6)))).toBe(commands(outlinePath(a)));
    }
  });
  it('morphs between every pair of illustrations without NaN', () => {
    for (const x of allOutlines)
      for (const y of allOutlines)
        expect(outlinePath(morphOutline(x, y, 0.37, 1))).not.toMatch(/NaN/);
  });
  it('liquid rounds the middle frame and leaves the ends alone', () => {
    const stack = GLYPHS.stack();
    const round = liquidOutline(stack, 1);
    expect(Math.min(...round.k)).toBeCloseTo(0.2);
    const spread = (o: Outline) => {
      const r = o.pts.map(([x, y]) => Math.hypot(x, y));
      return Math.max(...r) - Math.min(...r);
    };
    expect(spread(round)).toBeLessThan(spread(stack));
    expect(liquidOutline(stack, 0)).toBe(stack);
  });
  it('lerp halfway sits between', () => {
    const m = lerpOutline(a, alignOutline(a, b), 0.5);
    expect(m.pts).toHaveLength(12);
  });
});

describe('behaviours', () => {
  it('press: nothing on the hit, a peak of 1 just after, gone by the next beat', () => {
    expect(pressAt(4)).toBeCloseTo(0);
    const peak = Math.max(...Array.from({ length: 50 }, (_, i) => pressAt(4 + i / 500)));
    expect(peak).toBeCloseTo(1, 2);
    expect(pressAt(4.98)).toBeLessThan(0.01);
  });
  it('swing: one side on the beat, the other on a late off-beat, smooth across the bar line', () => {
    expect(swingAt(0)).toBeCloseTo(1);
    expect(swingAt(1)).toBeCloseTo(-1);
    expect(swingAt(0.62)).toBeCloseTo(0);
    expect(swingAt(0.5, 0.5)).toBeCloseTo(0);
    expect(Math.abs(swingAt(2.9999) - swingAt(3))).toBeLessThan(0.01);
  });
  it('stab: hits on the off-beat', () => {
    expect(stabAt(3.5)).toBeCloseTo(0);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => stabAt(3.5 + i / 500)))).toBeCloseTo(
      1,
      2,
    );
    expect(stabAt(3.2)).toBeLessThan(0.05);
  });
  it('flow: four spacings while singing, still while resting, never back', () => {
    expect(flowAt(0)).toBe(0);
    expect(flowAt(4)).toBeCloseTo(4);
    expect(flowAt(7)).toBeCloseTo(4);
    expect(flowAt(12)).toBeCloseTo(8);
    let last = -1;
    for (let p = 0; p < 24; p += 0.1) {
      expect(flowAt(p)).toBeGreaterThanOrEqual(last - 1e-9);
      last = flowAt(p);
    }
  });
  it('act: off while the print grows, clears and morphs; full in the middle', () => {
    const t = { ...MORPH, beatsPerShape: 24, morphBeats: 1 };
    expect(actAt(0.5, t)).toBe(0);
    expect(actAt(10, t)).toBe(1);
    expect(actAt(22.5, t)).toBe(0);
    expect(actAt(23.5, t)).toBe(0);
  });
});
