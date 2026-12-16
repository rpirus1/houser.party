/**
 * The Star's print as few SVG elements (PERF-01). `printElements` returns one element per dot,
 * dash or ray: up to 331 per Star, so a page of Stars carried 30 KB of `<line>` tags each. All
 * of a print is one ink, so the shapes can share elements without changing the picture: every
 * filled shape (dots, rays) goes into one path, strokes into one path per stroke width. Rings
 * keep their own element (each has its own width and they are few).
 *
 * Only for the static render: the moving Stars (`star-motion.ts`) redraw element by element.
 */
import type { PrintElement } from './dna-shape';

export type PrintPath =
  | { kind: 'fill'; d: string }
  | { kind: 'stroke'; d: string; width: number }
  | { kind: 'ring'; cx: number; cy: number; r: number; width: number };

/** Shortest decimal text for a number already rounded to one place (`-0` becomes `0`). */
const n = (v: number) => String(Math.round(v * 10) / 10 || 0);

/** A circle as two arcs, so many can share one path. */
const circleD = (cx: number, cy: number, r: number) =>
  `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;

/** `"x,y x,y …"` (as `printElements` writes points) as path commands. */
const pointsD = (points: string, close: boolean) => {
  const pts = points
    .trim()
    .split(/\s+/)
    .map((p) => p.split(',').map(Number) as [number, number]);
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${n(x)} ${n(y)}`).join('');
  return close ? `${d}Z` : d;
};

export function printPaths(elements: readonly PrintElement[]): PrintPath[] {
  let fill = '';
  const strokes = new Map<number, string>();
  const rings: PrintPath[] = [];
  const addStroke = (width: number, d: string) =>
    strokes.set(width, (strokes.get(width) ?? '') + d);

  for (const el of elements) {
    switch (el.kind) {
      case 'circle':
        if (el.r > 0) fill += circleD(el.cx, el.cy, el.r);
        break;
      case 'polygon':
        fill += pointsD(el.points, true);
        break;
      case 'line':
        addStroke(el.width, `M${n(el.x1)} ${n(el.y1)}L${n(el.x2)} ${n(el.y2)}`);
        break;
      case 'polyline':
        addStroke(el.width, pointsD(el.points, false));
        break;
      case 'ring':
        rings.push({ kind: 'ring', cx: el.cx, cy: el.cy, r: el.r, width: el.width });
        break;
    }
  }

  const out: PrintPath[] = [];
  if (fill) out.push({ kind: 'fill', d: fill });
  for (const [width, d] of strokes) out.push({ kind: 'stroke', d, width });
  return [...out, ...rings];
}
