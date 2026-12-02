import { describe, expect, it } from 'vitest';
import {
  DNA_R,
  MOTIFS,
  STAR,
  angleOf,
  driftOf,
  gridRing,
  printElements,
  printSpec,
  radiusOf,
  starPath,
  starReach,
  starTips,
  type PrintElement,
} from './dna-shape';
import { DIMENSIONS, uniformDna, type Dna } from './types';

const deep: Dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };
const organic: Dna = { tempo: 3, groove: 5, percussion: 8, melody: 7, vocals: 3, energy: 3 };
const soulful: Dna = { tempo: 5, groove: 5, percussion: 5, melody: 8, vocals: 9, energy: 4 };
const garage: Dna = { tempo: 9, groove: 9, percussion: 3, melody: 6, vocals: 8, energy: 6 };
const zero = uniformDna(0);

const len = ([x, y]: readonly [number, number]) => Math.hypot(x, y);
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('radiusOf', () => {
  it('is linear from the hub (0) to the rim (10)', () => {
    expect(radiusOf(0)).toBeCloseTo(DNA_R * STAR.hub);
    expect(radiusOf(10)).toBeCloseTo(DNA_R * STAR.rim);
    expect(radiusOf(5)).toBeCloseTo((radiusOf(0) + radiusOf(10)) / 2);
  });

  it('clamps out-of-range values and treats NaN as the midpoint', () => {
    expect(radiusOf(-3)).toBe(radiusOf(0));
    expect(radiusOf(14)).toBe(radiusOf(10));
    expect(radiusOf(Number.NaN)).toBe(radiusOf(5));
  });
});

describe('starTips', () => {
  it('puts each arm on its axis, as long as its value (a true measure, not stretched)', () => {
    const tips = starTips(deep);
    DIMENSIONS.forEach((d, i) => {
      const tip = tips[i] ?? [0, 0];
      expect(len(tip)).toBeCloseTo(radiusOf(deep[d]));
      expect(tip[0] / len(tip)).toBeCloseTo(Math.cos(angleOf(i)));
      expect(tip[1] / len(tip)).toBeCloseTo(Math.sin(angleOf(i)));
    });
  });

  it('starts with tempo straight up', () => {
    const [x, y] = starTips(garage)[0] ?? [Number.NaN, Number.NaN];
    expect(x).toBeCloseTo(0);
    expect(y).toBeLessThan(0);
  });
});

describe('starPath', () => {
  it('is a closed path of twelve curves (six tips, six valleys) with finite numbers', () => {
    const d = starPath(organic);
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(12);
    expect(numbers(d).every(Number.isFinite)).toBe(true);
  });

  it('stays inside the frame for every DNA, including all zeros and all tens', () => {
    for (const dna of [zero, uniformDna(10), garage, organic]) {
      for (const n of numbers(starPath(dna))) expect(Math.abs(n)).toBeLessThanOrEqual(DNA_R);
    }
  });

  it('is deterministic and differs between styles', () => {
    expect(starPath(garage)).toBe(starPath(garage));
    expect(starPath(deep)).not.toBe(starPath(organic));
  });
});

describe('starReach', () => {
  it('is the longest arm', () => {
    expect(starReach(soulful)).toBeCloseTo(radiusOf(9));
    expect(starReach(zero)).toBeCloseTo(radiusOf(0));
  });
});

describe('gridRing', () => {
  it('is a hexagon through the six axes at that value', () => {
    const d = gridRing(5);
    expect(d.match(/[ML]/g)).toHaveLength(6);
    const n = numbers(d);
    expect(Math.hypot(n[0] ?? 0, n[1] ?? 0)).toBeCloseTo(radiusOf(5), 0);
  });
});

describe('driftOf', () => {
  it('is deterministic per style', () => {
    expect(driftOf(deep, 'Deep House')).toEqual(driftOf(deep, 'Deep House'));
  });

  it('differs between styles', () => {
    expect(driftOf(deep, 'Deep House')).not.toEqual(driftOf(organic, 'Organic House'));
  });

  it('stays subtle and around four beats per loop', () => {
    for (const [dna, name] of [
      [deep, 'a'],
      [garage, 'b'],
      [zero, ''],
      [soulful, 'Soulful House'],
    ] as const) {
      const d = driftOf(dna, name);
      expect(d.loop).toBeGreaterThanOrEqual(3);
      expect(d.loop).toBeLessThanOrEqual(5.5);
      expect(d.phase).toBeGreaterThanOrEqual(0);
      expect(d.phase).toBeLessThanOrEqual(1);
      for (const r of [d.rx, d.ry]) {
        expect(r).toBeGreaterThanOrEqual(2);
        expect(r).toBeLessThanOrEqual(4);
      }
      expect(['normal', 'reverse']).toContain(d.direction);
    }
  });
});

describe('printSpec', () => {
  it('picks the motif from the strongest dimension and the fade from the runner-up', () => {
    expect(printSpec(organic)).toEqual({ lead: 'percussion', runner: 'melody', motif: 'dots' });
    expect(printSpec(soulful)).toEqual({ lead: 'vocals', runner: 'melody', motif: 'rings' });
    expect(printSpec(deep).motif).toBe('stripes');
  });

  it('breaks ties by DIMENSIONS order', () => {
    // tempo and groove are both 9: tempo comes first.
    expect(printSpec(garage)).toMatchObject({ lead: 'tempo', runner: 'groove', motif: 'dashes' });
    expect(printSpec(zero)).toMatchObject({ lead: 'tempo', runner: 'groove' });
  });

  it('has one motif per dimension, all different', () => {
    expect(new Set(Object.values(MOTIFS)).size).toBe(DIMENSIONS.length);
  });
});

describe('printElements', () => {
  const all: Dna[] = DIMENSIONS.map((lead) => ({ ...uniformDna(3), [lead]: 9 }));

  it('draws every motif with a sensible number of elements', () => {
    for (const dna of all) {
      const els = printElements(dna, 400);
      expect(els.length).toBeGreaterThan(5);
      expect(els.length).toBeLessThan(400);
    }
  });

  it('uses the element kind that belongs to the motif', () => {
    const kind = (dna: Dna) => new Set(printElements(dna, 400).map((e) => e.kind));
    expect(kind(organic)).toEqual(new Set(['circle']));
    expect(kind(deep)).toEqual(new Set(['line']));
    expect(kind({ ...uniformDna(3), groove: 9 })).toEqual(new Set(['polyline']));
    expect(kind(soulful)).toEqual(new Set(['ring']));
    expect(kind({ ...uniformDna(3), energy: 9 })).toEqual(new Set(['polygon']));
    expect(kind(garage)).toEqual(new Set(['line']));
  });

  it('fades: elements near the runner-up side are bigger than those far from it', () => {
    const dots = printElements(organic, 400).filter(
      (e): e is Extract<PrintElement, { kind: 'circle' }> => e.kind === 'circle',
    );
    const radii = dots.map((d) => d.r);
    expect(Math.max(...radii)).toBeGreaterThan(Math.min(...radii) * 3);
  });

  it('gets denser with tempo', () => {
    const slow = printElements({ ...organic, tempo: 1 }, 400).length;
    const fast = printElements({ ...organic, tempo: 7 }, 400).length;
    expect(fast).toBeGreaterThan(slow);
  });

  it('only produces finite numbers', () => {
    for (const dna of [...all, zero]) {
      expect(JSON.stringify(printElements(dna, 200))).not.toMatch(/null|NaN/);
    }
  });

  it('is deterministic', () => {
    expect(printElements(soulful, 300)).toEqual(printElements(soulful, 300));
  });
});
