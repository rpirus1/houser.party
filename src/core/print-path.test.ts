import { describe, expect, it } from 'vitest';
import { DNA_R, MOTIFS, printElements, printSpec, type PrintElement } from './dna-shape';
import { printPaths } from './print-path';
import { DIMENSIONS, uniformDna, type Dimension, type Dna } from './types';

/** A DNA whose lead is `lead` (so its print uses that dimension's motif). */
const led = (lead: Dimension, runner: Dimension): Dna => ({
  ...uniformDna(3),
  [lead]: 9,
  [runner]: 6,
});

/** Subpaths of a `d`, each as its list of numbers. */
const subpaths = (d: string) =>
  d
    .split('M')
    .filter(Boolean)
    .map((s) => (s.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number));

describe('printPaths', () => {
  for (const lead of DIMENSIONS) {
    const runner = lead === 'tempo' ? 'groove' : 'tempo';
    const dna = led(lead, runner);
    const els = printElements(dna, 2 * DNA_R);

    it(`${MOTIFS[lead]}: draws every shape, in far fewer elements`, () => {
      expect(printSpec(dna).motif).toBe(MOTIFS[lead]);
      const paths = printPaths(els);
      const subs = paths.flatMap((p) => (p.kind === 'ring' ? [] : subpaths(p.d)));
      const drawn = els.filter((e) => e.kind !== 'ring' && !(e.kind === 'circle' && e.r <= 0));
      // One subpath per dot, dash, stripe, wave and ray; every ring kept as a circle.
      expect(subs.length).toBe(drawn.length);
      expect(paths.filter((p) => p.kind === 'ring').length).toBe(
        els.filter((e) => e.kind === 'ring').length,
      );
      const widths = new Set(
        els.flatMap((e) => ('width' in e && e.kind !== 'ring' ? [e.width] : [])),
      );
      expect(paths.filter((p) => p.kind === 'stroke').length).toBe(widths.size);
      expect(paths.filter((p) => p.kind === 'fill').length).toBe(
        els.some((e) => e.kind === 'circle' || e.kind === 'polygon') ? 1 : 0,
      );
    });
  }

  it('keeps the geometry: a dash is its two ends, a dot its centre and radius, a ray its corners', () => {
    const els: PrintElement[] = [
      { kind: 'line', x1: 1.5, y1: -2, x2: 3, y2: 4.2, width: 2 },
      { kind: 'line', x1: 5, y1: 5, x2: 6, y2: 6, width: 2 },
      { kind: 'line', x1: 0, y1: 0, x2: 9, y2: 9, width: 3 },
      { kind: 'circle', cx: 10, cy: 20, r: 2.5 },
      { kind: 'circle', cx: 1, cy: 1, r: 0 },
      { kind: 'polygon', points: '0,0 4,0 2,3.5' },
      { kind: 'polyline', points: '0,0 1,1 2,0', width: 2 },
      { kind: 'ring', cx: 1, cy: 2, r: 30, width: 4 },
    ];
    expect(printPaths(els)).toEqual([
      { kind: 'fill', d: 'M7.5 20a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M0 0L4 0L2 3.5Z' },
      { kind: 'stroke', width: 2, d: 'M1.5 -2L3 4.2M5 5L6 6M0 0L1 1L2 0' },
      { kind: 'stroke', width: 3, d: 'M0 0L9 9' },
      { kind: 'ring', cx: 1, cy: 2, r: 30, width: 4 },
    ]);
  });
});
