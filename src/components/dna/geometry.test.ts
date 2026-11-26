import { describe, expect, it } from 'vitest';
import { uniformDna } from '../../core/types';
import {
  assertSeries,
  axisAngle,
  barLength,
  formatValue,
  labelPlacement,
  nextChartId,
  radarPoint,
  radarPolygon,
} from './geometry';

const c = { x: 100, y: 100 };

describe('radar geometry', () => {
  it('puts the first axis at 12 o’clock and goes clockwise', () => {
    expect(axisAngle(0)).toBeCloseTo(-Math.PI / 2);
    const top = radarPoint(0, 10, 50, c);
    expect(top.x).toBeCloseTo(100);
    expect(top.y).toBeCloseTo(50);
    const next = radarPoint(1, 10, 50, c);
    expect(next.x).toBeGreaterThan(100);
  });

  it('scales by value and clamps out-of-range and NaN', () => {
    expect(radarPoint(0, 5, 50, c).y).toBeCloseTo(75);
    expect(radarPoint(0, 99, 50, c).y).toBeCloseTo(50);
    expect(radarPoint(0, -3, 50, c).y).toBeCloseTo(100);
    expect(radarPoint(0, Number.NaN, 50, c).y).toBeCloseTo(100);
  });

  it('writes six points per polygon', () => {
    expect(radarPolygon(uniformDna(5), 50, c).split(' ')).toHaveLength(6);
  });

  it('anchors labels away from the chart', () => {
    expect(labelPlacement(0, 50, c, 10).anchor).toBe('middle');
    expect(labelPlacement(1, 50, c, 10).anchor).toBe('start');
    expect(labelPlacement(4, 50, c, 10).anchor).toBe('end');
  });
});

describe('formatting and bars', () => {
  it('shows at most one decimal and no trailing zero', () => {
    expect(formatValue(7)).toBe('7');
    expect(formatValue(7.46)).toBe('7.5');
    expect(formatValue(12)).toBe('10');
    expect(formatValue(Number.NaN)).toBe('0');
  });

  it('sizes bars proportionally', () => {
    expect(barLength(5, 200)).toBe(100);
    expect(barLength(20, 200)).toBe(200);
  });
});

describe('series validation', () => {
  const s = (style: 'a' | 'b') => ({ label: style, dna: uniformDna(5), style });
  it('accepts one series or two with different styles', () => {
    expect(() => assertSeries([s('a')])).not.toThrow();
    expect(() => assertSeries([s('a'), s('b')])).not.toThrow();
  });
  it('rejects none, three, or two with the same style', () => {
    expect(() => assertSeries([])).toThrow();
    expect(() => assertSeries([s('a'), s('b'), s('a')])).toThrow();
    expect(() => assertSeries([s('a'), s('a')])).toThrow();
  });
  it('hands out unique ids', () => {
    expect(nextChartId()).not.toBe(nextChartId());
  });
});
