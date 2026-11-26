/**
 * Layout maths and shared constants for the DNA chart (pure, no I/O).
 * Rendering lives in `DnaRadar.astro` / `DnaBars.astro`; this file only decides where things go.
 */
import { DIMENSIONS, DNA_MAX, DNA_MIN, clampDna, type Dimension, type Dna } from '../../core/types';

export type DnaVariant = 'radar' | 'bars';
export type DnaSize = 'sm' | 'md' | 'lg';
export type DnaSeriesStyle = 'a' | 'b';

export interface DnaSeries {
  label: string;
  dna: Dna;
  /** `a` = solid line, filled. `b` = dashed line, hatched, square markers. Never colour alone. */
  style: DnaSeriesStyle;
}

export const DIMENSION_LABELS: Readonly<Record<Dimension, string>> = {
  tempo: 'Tempo',
  groove: 'Groove',
  percussion: 'Percussion',
  melody: 'Melody',
  vocals: 'Vocals',
  energy: 'Energy',
};

/** Shorter labels so the small radar does not overflow its box. The table keeps the full names. */
export const DIMENSION_SHORT_LABELS: Readonly<Record<Dimension, string>> = {
  ...DIMENSION_LABELS,
  percussion: 'Perc.',
};

export interface SizeSpec {
  /** Rendered width in px (the SVG still shrinks to its container). */
  readonly box: number;
  readonly radius: number;
  readonly font: number;
  readonly stroke: number;
  readonly marker: number;
  readonly short: boolean;
  /** Bars variant. */
  readonly rowHeight: number;
  readonly labelWidth: number;
  readonly trackWidth: number;
  readonly showValues: boolean;
}

export const SIZES: Readonly<Record<DnaSize, SizeSpec>> = {
  sm: {
    box: 200,
    radius: 56,
    font: 10.5,
    stroke: 2,
    marker: 2.5,
    short: true,
    rowHeight: 14,
    labelWidth: 52,
    trackWidth: 96,
    showValues: true,
  },
  md: {
    box: 300,
    radius: 84,
    font: 13,
    stroke: 2.5,
    marker: 3.5,
    short: false,
    rowHeight: 18,
    labelWidth: 76,
    trackWidth: 150,
    showValues: true,
  },
  lg: {
    box: 420,
    radius: 126,
    font: 16,
    stroke: 3,
    marker: 4.5,
    short: false,
    rowHeight: 24,
    labelWidth: 96,
    trackWidth: 230,
    showValues: true,
  },
};

/** Concentric grid rings, as DNA values. */
export const RINGS = [2, 4, 6, 8, 10] as const;

export interface Point {
  x: number;
  y: number;
}

/** Axis angle in radians: first dimension at 12 o'clock, then clockwise. */
export function axisAngle(index: number, count = DIMENSIONS.length): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / count;
}

/** Point on an axis at a DNA value (0 = centre, 10 = outer ring). Values are clamped to 0–10. */
export function radarPoint(index: number, value: number, radius: number, centre: Point): Point {
  const v = Math.min(DNA_MAX, Math.max(DNA_MIN, Number.isNaN(value) ? 0 : value));
  const r = (v / DNA_MAX) * radius;
  const a = axisAngle(index);
  return { x: centre.x + r * Math.cos(a), y: centre.y + r * Math.sin(a) };
}

const f = (n: number) => String(Math.round(n * 100) / 100);

/** Closed polygon `points` attribute for a DNA on the radar. */
export function radarPolygon(dna: Dna, radius: number, centre: Point): string {
  const safe = clampDna(dna);
  return DIMENSIONS.map((dim, i) => {
    const p = radarPoint(i, safe[dim], radius, centre);
    return `${f(p.x)},${f(p.y)}`;
  }).join(' ');
}

/** Polygon for one grid ring (a DNA value of `value` on every axis). */
export function ringPolygon(value: number, radius: number, centre: Point): string {
  return DIMENSIONS.map((_, i) => {
    const p = radarPoint(i, value, radius, centre);
    return `${f(p.x)},${f(p.y)}`;
  }).join(' ');
}

export type TextAnchor = 'start' | 'middle' | 'end';

/** Where to put an axis label and how to anchor it so it never covers the chart. */
export function labelPlacement(
  index: number,
  radius: number,
  centre: Point,
  gap: number,
): Point & { anchor: TextAnchor; baseline: 'auto' | 'middle' | 'hanging' } {
  const a = axisAngle(index);
  const r = radius + gap;
  const x = centre.x + r * Math.cos(a);
  const y = centre.y + r * Math.sin(a);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const anchor: TextAnchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
  const baseline = Math.abs(sin) < 0.2 ? 'middle' : sin > 0 ? 'hanging' : 'auto';
  return { x, y, anchor, baseline };
}

/** Display value: at most one decimal, no trailing zero ("7", "7.5"). */
export function formatValue(value: number): string {
  return String(Math.round(clampValue(value) * 10) / 10);
}

function clampValue(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(DNA_MAX, Math.max(DNA_MIN, value));
}

/** Bar length in px for a value on a track of `trackWidth` px. */
export function barLength(value: number, trackWidth: number): number {
  return (clampValue(value) / DNA_MAX) * trackWidth;
}

/** Throws unless there are 1–2 series with distinct styles. */
export function assertSeries(series: readonly DnaSeries[]): void {
  if (series.length < 1 || series.length > 2) {
    throw new Error(`DnaChart: expected 1–2 series, got ${series.length}`);
  }
  if (series.length === 2 && series[0]?.style === series[1]?.style) {
    throw new Error(
      `DnaChart: two series need different styles ('a' and 'b') so they differ without colour`,
    );
  }
}

/** Unique id prefix per rendered chart (SVG ids are document-global). */
let counter = 0;
export function nextChartId(): string {
  counter += 1;
  return `dna-${counter}`;
}

/**
 * Tailwind fill utilities per dimension. They must appear as literal strings: Tailwind v4 only
 * emits a `@theme` variable (here `--color-dna-*`) when a generated utility uses it.
 */
export const DIMENSION_FILL_CLASS: Readonly<Record<Dimension, string>> = {
  tempo: 'fill-dna-tempo',
  groove: 'fill-dna-groove',
  percussion: 'fill-dna-percussion',
  melody: 'fill-dna-melody',
  vocals: 'fill-dna-vocals',
  energy: 'fill-dna-energy',
};
