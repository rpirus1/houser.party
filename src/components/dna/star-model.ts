/**
 * Everything the Sound DNA Star draws, computed once (D45, D46): paths, view box, labels, the
 * accessible description and the motion variables. `SoundDna.astro` (static pages) and
 * `src/islands/dna/SoundDna.tsx` (game, `/me`, practice) both render this model, so the Star looks
 * the same everywhere and a change here, in `STAR` (src/core/dna-shape.ts) or in the `.dna` styles
 * (components.css) changes it everywhere.
 */
import {
  DNA_R,
  angleOf,
  driftOf,
  gridRing,
  printElements,
  printSpec,
  radiusOf,
  starPath,
  starReach,
  type PrintElement,
} from '../../core/dna-shape';
import { DIMENSIONS, type Dimension, type Dna } from '../../core/types';
import { DIMENSION_LABELS } from './geometry';

export interface StarInput {
  dna: Dna;
  /** Beats per minute for the motion; use the middle of the subgenre's range. */
  bpm: number;
  /** Subgenre name, for the accessible description (and the shadow's drift seed). */
  label: string;
  /** The six dimension names and values around the shape. */
  labels?: boolean;
  /** The value grid behind the shape. Defaults to `labels`. */
  grid?: boolean;
  /** Second subgenre: the compare overprint. */
  other?: { dna: Dna; label: string };
}

export interface StarLabel {
  dim: Dimension;
  name: string;
  value: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  lead: boolean;
  /** Compare view: A's and B's values as shown, drawn in their own colours ("A · B"). */
  pair: readonly [string, string] | null;
}

export interface StarModel {
  viewBox: string;
  description: string;
  /** CSS custom properties for the motion (`--bpm`, `--drift-*`). */
  vars: Record<string, string>;
  path: string;
  /** The second style's path (compare), or `null`. */
  otherPath: string | null;
  /** Halftone print, in a 0..2R frame: draw it inside `translate(-R -R)`. */
  print: readonly PrintElement[];
  /** Grid rings and spokes, or `null` without a grid. */
  grid: { rings: string[]; spokes: { x2: number; y2: number }[] } | null;
  labels: StarLabel[];
}

/** A value as shown: whole numbers as they are, averages (taste DNA) to one decimal. */
export const formatValue = (v: number): string => String(Math.round(v * 10) / 10);

/** One sentence with all six values, as the Star's `aria-label`. */
export function starDescription(input: Pick<StarInput, 'dna' | 'label' | 'other'>): string {
  const values = (d: Dna) =>
    DIMENSIONS.map((dim) => `${DIMENSION_LABELS[dim]} ${formatValue(d[dim])}`).join(', ');
  const { dna, label, other } = input;
  return other
    ? `Sound DNA out of 10. ${label}: ${values(dna)}. ${other.label}: ${values(other.dna)}.`
    : `${label} sound DNA, out of 10: ${values(dna)}.`;
}

export function starModel(input: StarInput): StarModel {
  const { dna, bpm, label, labels = false, other } = input;
  const grid = input.grid ?? labels;
  const drift = driftOf(dna, label);
  const lead = other ? null : printSpec(dna).lead;

  // Labelled or gridded prints show the whole scale; bare ones crop to their own reach.
  const reach = other ? Math.max(starReach(dna), starReach(other.dna)) : starReach(dna);
  const half = labels ? DNA_R + 124 : grid ? radiusOf(10) + 18 : reach + 24;
  // Labels need the width (left and right names) but less height: the top name sits at about
  // -232 and the bottom value ends near +254, so a labelled box is wider than tall.
  const top = labels ? -244 : -half;
  const height = labels ? 244 + 264 : half * 2;
  const spokeEnd = radiusOf(10);

  return {
    // Rounded to 0.1: float noise (`-166.79999999999998`) is just bytes in every page.
    viewBox: [-half, top, half * 2, height].map((v) => Math.round(v * 10) / 10).join(' '),
    description: starDescription(input),
    vars: {
      '--bpm': String(bpm),
      '--drift-loop': String(drift.loop),
      '--drift-dir': drift.direction,
      '--drift-phase': String(drift.phase),
      '--drift-x': `${drift.rx}px`,
      '--drift-y': `${drift.ry}px`,
    },
    path: starPath(dna),
    otherPath: other ? starPath(other.dna) : null,
    print: other ? [] : printElements(dna, 2 * DNA_R),
    grid: grid
      ? {
          rings: [2.5, 5, 7.5, 10].map((v) => gridRing(v)),
          spokes: DIMENSIONS.map((_, i) => ({
            x2: spokeEnd * Math.cos(angleOf(i)),
            y2: spokeEnd * Math.sin(angleOf(i)),
          })),
        }
      : null,
    labels: labels
      ? DIMENSIONS.map((dim, i) => {
          const a = angleOf(i);
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const r = radiusOf(10) + 20;
          return {
            dim,
            name: DIMENSION_LABELS[dim],
            value: other
              ? `${formatValue(dna[dim])} · ${formatValue(other.dna[dim])}`
              : formatValue(dna[dim]),
            x: r * cos,
            y: r * sin + (sin < -0.9 ? -22 : sin > 0.9 ? 6 : -10),
            anchor: cos > 0.1 ? 'start' : cos < -0.1 ? 'end' : 'middle',
            lead: dim === lead,
            pair: other ? ([formatValue(dna[dim]), formatValue(other.dna[dim])] as const) : null,
          };
        })
      : [],
  };
}

/** The model's motion variables as an inline `style` string (Astro). */
export const starStyle = (m: StarModel): string =>
  Object.entries(m.vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
