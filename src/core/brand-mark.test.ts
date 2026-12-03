import { describe, expect, it } from 'vitest';
import { MARK, markSvg } from './brand-mark';
import { starPath, starPoints } from './dna-shape';

describe('brand mark', () => {
  it('is the deep house Star as chosen (fixed values, not read from content)', () => {
    expect(MARK.path).toBe(
      starPath({ tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 }),
    );
  });

  it('cuts the shadow off above the valley right of the top arm', () => {
    const valley = starPoints(MARK.dna).pts[1];
    expect(valley).toBeDefined();
    expect(MARK.shadowTop).toBeCloseTo((valley?.[1] ?? 0) + MARK.offset, 1);
    // The valley is in the upper half, right of centre.
    expect(valley?.[0]).toBeGreaterThan(0);
    expect(valley?.[1]).toBeLessThan(0);
  });

  it('frames body and shadow in a square box', () => {
    const [, , w, h] = MARK.viewBox.split(' ').map(Number);
    expect(w).toBe(h);
    expect(w).toBeGreaterThan(0);
  });

  it('writes a standalone SVG with the given colours, deterministic', () => {
    const a = markSvg({ body: '#ff6fa8', shadow: '#9be88b' });
    expect(a).toBe(markSvg({ body: '#ff6fa8', shadow: '#9be88b' }));
    expect(a).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(a).toContain('fill="#ff6fa8"');
    expect(a).toContain('fill="#9be88b"');
    expect(a).toContain('clip-path="url(#');
    expect(a).not.toContain('<rect width="100%"');
  });

  it('can add a background and padding (app icons)', () => {
    const a = markSvg({ body: '#ff6fa8', shadow: '#9be88b', background: '#14110f', scale: 0.6 });
    expect(a).toContain('fill="#14110f"');
    const b = markSvg({ body: '#ff6fa8', shadow: '#9be88b', background: '#14110f', scale: 1 });
    expect(a).not.toBe(b);
  });

  it('keeps ids unique per id prefix, so two marks on one page do not share a clip', () => {
    expect(markSvg({ body: '#000', shadow: '#fff', id: 'x' })).toContain('id="x-clip"');
  });
});
