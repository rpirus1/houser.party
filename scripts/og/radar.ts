/**
 * The DNA radar for the OG cards (W2-08). Geometry comes from `src/components/dna/geometry.ts`
 * (the same maths as the page chart, D21), so the card and the page always agree.
 *
 * The polygons are an inline `<svg>` (satori turns it into an image, so no fonts are available
 * inside it); the axis labels are ordinary absolutely-positioned satori text laid over it.
 * Two series stay distinguishable without colour, as on the page: `a` is a solid accent line with
 * a filled area and round markers, `b` a dashed light line with a hatched area and diamonds.
 */
import {
  DIMENSION_LABELS,
  RINGS,
  labelPlacement,
  radarPoint,
  radarPolygon,
  ringPolygon,
  type DnaSeriesStyle,
} from '../../src/components/dna/geometry';
import { DIMENSIONS, clampDna, type Dna } from '../../src/core/types';
import { h, type Brand, type Node } from './card';

/** SVG element helper: attributes (not CSS) in `attrs`, any number of children. */
function svg(type: string, attrs: Record<string, string | number>, ...children: Node[]): Node {
  return {
    type,
    key: null,
    props: { ...attrs, children: children.length === 1 ? children[0] : children },
  } as unknown as Node;
}

export interface RadarSeries {
  dna: Dna;
  style: DnaSeriesStyle;
}

export interface RadarSpec {
  /** Outer box in px. The chart is centred in it; labels sit in the margin. */
  width: number;
  height: number;
  radius: number;
  font: number;
}

export const RADAR_BOX: RadarSpec = { width: 500, height: 470, radius: 150, font: 22 };

const LABEL_BOX_W = 150;

export function radar(series: readonly RadarSeries[], brand: Brand, spec = RADAR_BOX): Node {
  const { width, height, radius, font } = spec;
  const centre = { x: width / 2, y: height / 2 };
  const ordered = [...series].sort((x, y) => (x.style === y.style ? 0 : x.style === 'a' ? -1 : 1));
  const marker = 6;

  const grid = [
    ...RINGS.map((v) =>
      svg('polygon', {
        points: ringPolygon(v, radius, centre),
        fill: 'none',
        stroke: brand.border,
        'stroke-width': v === 10 ? 2 : 1,
      }),
    ),
    ...DIMENSIONS.map((_, i) => {
      const p = radarPoint(i, 10, radius, centre);
      return svg('line', {
        x1: centre.x,
        y1: centre.y,
        x2: p.x,
        y2: p.y,
        stroke: brand.border,
        'stroke-width': 1,
      });
    }),
  ];

  const shapes = ordered.flatMap((s) => {
    const isB = s.style === 'b';
    const points = radarPolygon(s.dna, radius, centre);
    const dna = clampDna(s.dna);
    const dots = DIMENSIONS.map((dim, i) => {
      const p = radarPoint(i, dna[dim], radius, centre);
      return isB
        ? svg('rect', {
            x: p.x - marker,
            y: p.y - marker,
            width: marker * 2,
            height: marker * 2,
            transform: `rotate(45 ${p.x} ${p.y})`,
            fill: brand.surface,
            stroke: brand.text,
            'stroke-width': 3,
          })
        : svg('circle', {
            cx: p.x,
            cy: p.y,
            r: marker,
            fill: brand.accent,
            stroke: brand.surface,
            'stroke-width': 2,
          });
    });
    return [
      svg('polygon', {
        points,
        fill: isB ? 'url(#hatch)' : brand.accent,
        'fill-opacity': isB ? 1 : 0.3,
      }),
      svg('polygon', {
        points,
        fill: 'none',
        stroke: isB ? brand.text : brand.accent,
        'stroke-width': 4,
        'stroke-linejoin': 'round',
        ...(isB ? { 'stroke-dasharray': '12 8' } : {}),
      }),
      ...dots,
    ];
  });

  const defs = svg(
    'defs',
    {},
    svg(
      'pattern',
      {
        id: 'hatch',
        width: 10,
        height: 10,
        patternUnits: 'userSpaceOnUse',
        patternTransform: 'rotate(-45)',
      },
      svg('rect', { width: 3, height: 10, fill: brand.text, 'fill-opacity': 0.45 }),
    ),
  );

  const chart = svg(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `0 0 ${width} ${height}` },
    defs,
    ...grid,
    ...shapes,
  );

  const lineH = Math.round(font * 1.3);
  const labels = DIMENSIONS.map((dim, i) => {
    const p = labelPlacement(i, radius, centre, 20);
    const left =
      p.anchor === 'start' ? p.x : p.anchor === 'end' ? p.x - LABEL_BOX_W : p.x - LABEL_BOX_W / 2;
    const top =
      p.baseline === 'auto' ? p.y - lineH : p.baseline === 'hanging' ? p.y : p.y - lineH / 2;
    return h(
      'div',
      {
        position: 'absolute',
        display: 'flex',
        left,
        top,
        width: LABEL_BOX_W,
        height: lineH,
        fontSize: font,
        fontWeight: 700,
        color: brand.text,
        justifyContent:
          p.anchor === 'start' ? 'flex-start' : p.anchor === 'end' ? 'flex-end' : 'center',
      },
      DIMENSION_LABELS[dim],
    );
  });

  return h(
    'div',
    { position: 'relative', display: 'flex', width, height },
    h('div', { position: 'absolute', display: 'flex', left: 0, top: 0, width, height }, chart),
    ...labels,
  );
}

/** A short line sample for a legend: solid for series `a`, dashed with a diamond for `b`. */
export function legendKey(style: DnaSeriesStyle, brand: Brand): Node {
  const isB = style === 'b';
  return svg(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width: 56, height: 20, viewBox: '0 0 56 20' },
    svg('line', {
      x1: 2,
      y1: 10,
      x2: 54,
      y2: 10,
      stroke: isB ? brand.text : brand.accent,
      'stroke-width': 4,
      'stroke-linecap': 'round',
      ...(isB ? { 'stroke-dasharray': '10 7' } : {}),
    }),
    isB
      ? svg('rect', {
          x: 22,
          y: 4,
          width: 12,
          height: 12,
          transform: 'rotate(45 28 10)',
          fill: brand.surface,
          stroke: brand.text,
          'stroke-width': 3,
        })
      : svg('circle', {
          cx: 28,
          cy: 10,
          r: 6,
          fill: brand.accent,
          stroke: brand.surface,
          'stroke-width': 2,
        }),
  );
}
