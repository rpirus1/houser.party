import { describe, expect, it } from 'vitest';
import {
  BLOB_MAX,
  BLOB_MIN,
  MOTIFS,
  blobPath,
  blobPoints,
  printElements,
  printSpec,
  type PrintElement,
} from './dna-shape';
import { DIMENSIONS, uniformDna, type Dna } from './types';

const deep: Dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };
const organic: Dna = { tempo: 3, groove: 5, percussion: 8, melody: 7, vocals: 3, energy: 3 };
const soulful: Dna = { tempo: 5, groove: 5, percussion: 5, melody: 8, vocals: 9, energy: 4 };
const garage: Dna = { tempo: 9, groove: 9, percussion: 3, melody: 6, vocals: 8, energy: 6 };
const zero = uniformDna(0);

const dist = ([x, y]: readonly [number, number], c = 50) => Math.hypot(x - c, y - c);

describe('blobPoints', () => {
  it('returns one point per dimension, in DIMENSIONS order, starting at the top', () => {
    const p = blobPoints(deep, 100);
    expect(p).toHaveLength(DIMENSIONS.length);
    const [top] = p;
    expect(top?.[0]).toBeCloseTo(50);
    expect(top?.[1]).toBeLessThan(50);
  });

  it('always fills its frame: the strongest dimension reaches the maximum radius', () => {
    for (const dna of [deep, organic, soulful, garage]) {
      const radii = blobPoints(dna, 100).map((pt) => dist(pt));
      expect(Math.max(...radii)).toBeCloseTo(BLOB_MAX * 100);
    }
  });

  it('keeps every point between the minimum and maximum radius', () => {
    for (const dna of [deep, organic, zero, uniformDna(10)]) {
      for (const pt of blobPoints(dna, 100)) {
        expect(dist(pt)).toBeGreaterThanOrEqual(BLOB_MIN * 100 - 1e-9);
        expect(dist(pt)).toBeLessThanOrEqual(BLOB_MAX * 100 + 1e-9);
      }
    }
  });

  it('keeps the order of values: a bigger value never gets a smaller radius', () => {
    const radii = blobPoints(organic, 100).map((pt) => dist(pt));
    DIMENSIONS.forEach((a, i) =>
      DIMENSIONS.forEach((b, j) => {
        if (organic[a] > organic[b]) expect(radii[i]).toBeGreaterThanOrEqual(radii[j] ?? Infinity);
      }),
    );
  });

  it('gives an all-zero or flat DNA a round shape, not a crash', () => {
    for (const dna of [zero, uniformDna(5)]) {
      const radii = blobPoints(dna, 100).map((pt) => dist(pt));
      for (const r of radii) expect(r).toBeCloseTo(radii[0] ?? NaN);
    }
  });

  it('clamps out-of-range values', () => {
    const wild = { ...deep, melody: 50, energy: -3 };
    expect(blobPoints(wild, 100)).toEqual(blobPoints({ ...deep, melody: 10, energy: 0 }, 100));
  });
});

describe('blobPath', () => {
  it('is a closed path of six cubic segments with finite numbers', () => {
    const d = blobPath(organic, 400);
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(6);
    expect(d).not.toMatch(/NaN|Infinity/);
  });

  it('is deterministic', () => {
    expect(blobPath(garage, 200)).toBe(blobPath(garage, 200));
  });

  it('differs between subgenres', () => {
    expect(blobPath(deep)).not.toBe(blobPath(organic));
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
