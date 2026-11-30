/**
 * Radar of the answer (series `a`: solid line, filled, round markers) over the player's pick
 * (series `b`: dashed line, hatch, diamond markers), D21. React twin of `DnaRadar.astro`: Astro
 * components cannot render inside an island, so this reuses the same pure maths from
 * `src/components/dna/geometry.ts` and the same token-driven styling.
 *
 * The SVG is `role="img"` with a one-sentence summary; the same numbers are in a screen-reader
 * table next to it. Colour is never the only signal: line style, hatch and marker shape tell the
 * two series apart, and each axis end carries its dimension colour plus a pattern.
 */
import { useId } from 'react';
import { DIMENSIONS, clampDna, type Dna } from '../../core/types';
import {
  DIMENSION_FILL_CLASS,
  DIMENSION_LABELS,
  RINGS,
  SIZES,
  assertSeries,
  formatValue,
  labelPlacement,
  radarPoint,
  radarPolygon,
  ringPolygon,
  type DnaSeries,
} from '../../components/dna/geometry';

interface Props {
  /** Series `a`: the correct answer. */
  answer: { label: string; dna: Dna };
  /** Word before the label in the legend and table ("Answer: Deep House"). `/me` uses "Taste". */
  seriesName?: string;
  /** Series `b`: the player's wrong pick. Leave out when the pick was right. */
  pick?: { label: string; dna: Dna };
}

const ink = { fill: 'var(--pattern-ink)', stroke: 'none' } as const;
const inkLine = { stroke: 'var(--pattern-ink)', fill: 'none' } as const;

function Defs({ id }: { id: string }) {
  return (
    <defs>
      <pattern
        id={`${id}-p-tempo`}
        width="6"
        height="6"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="2" height="6" style={ink} />
      </pattern>
      <pattern id={`${id}-p-groove`} width="8" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 3 Q2 0 4 3 T8 3" strokeWidth="1.6" style={inkLine} />
      </pattern>
      <pattern id={`${id}-p-percussion`} width="6" height="6" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r="1.5" style={ink} />
      </pattern>
      <pattern id={`${id}-p-melody`} width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="2" style={ink} />
      </pattern>
      <pattern
        id={`${id}-p-vocals`}
        width="6"
        height="6"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="1.5" height="6" style={ink} />
        <rect width="6" height="1.5" style={ink} />
      </pattern>
      <pattern id={`${id}-p-energy`} width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="2" height="6" style={ink} />
      </pattern>
      <pattern
        id={`${id}-hatch`}
        width="6"
        height="6"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(-45)"
      >
        <rect width="2" height="6" style={{ fill: 'var(--color-text)', opacity: 0.45 }} />
      </pattern>
    </defs>
  );
}

export default function DnaOverlay({ answer, pick, seriesName = 'Answer' }: Props) {
  // `useId` contains colons; keep the SVG ids plain so `url(#…)` always resolves.
  const id = `dna${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const s = SIZES.md;
  const dotR = s.marker + 1.5;
  const height = Math.round(2 * (s.radius + dotR + 6 + s.font * 1.8));
  const centre = { x: s.box / 2, y: height / 2 };

  const series: (DnaSeries & { dna: Dna })[] = [
    { label: answer.label, dna: answer.dna, style: 'a' },
    ...(pick ? [{ label: pick.label, dna: pick.dna, style: 'b' as const }] : []),
  ];
  assertSeries(series);

  const summary = pick
    ? `Sound DNA radar: ${answer.label} (solid line) against your pick ${pick.label} (dashed line).`
    : `Sound DNA radar for ${answer.label} (solid line).`;

  return (
    <figure className="m-0 flex flex-col gap-3" data-testid="dna-overlay">
      <svg
        role="img"
        aria-labelledby={`${id}-title`}
        viewBox={`0 0 ${s.box} ${height}`}
        width={s.box}
        height={height}
        className="dna-svg mx-auto block h-auto max-w-full overflow-visible"
      >
        <title id={`${id}-title`}>{summary}</title>
        <Defs id={id} />

        <g fill="none" style={{ stroke: 'var(--color-border)' }} strokeWidth="1">
          {RINGS.map((v) => (
            <polygon
              key={v}
              points={ringPolygon(v, s.radius, centre)}
              strokeWidth={v === 10 ? 1.5 : 1}
            />
          ))}
          {DIMENSIONS.map((dim, i) => {
            const p = radarPoint(i, 10, s.radius, centre);
            return <line key={dim} x1={centre.x} y1={centre.y} x2={p.x} y2={p.y} />;
          })}
        </g>

        {series.map((item) => {
          const dna = clampDna(item.dna);
          const isB = item.style === 'b';
          return (
            <g key={item.style} data-series={item.style}>
              <polygon
                points={radarPolygon(item.dna, s.radius, centre)}
                fill={isB ? `url(#${id}-hatch)` : undefined}
                style={isB ? undefined : { fill: 'var(--color-accent)', fillOpacity: 0.3 }}
              />
              <polygon
                points={radarPolygon(item.dna, s.radius, centre)}
                fill="none"
                style={{ stroke: isB ? 'var(--color-text)' : 'var(--color-accent)' }}
                strokeWidth={s.stroke}
                strokeDasharray={isB ? `${s.stroke * 2.5} ${s.stroke * 1.8}` : undefined}
                strokeLinejoin="round"
              />
              {DIMENSIONS.map((dim, i) => {
                const p = radarPoint(i, dna[dim], s.radius, centre);
                return isB ? (
                  <rect
                    key={dim}
                    x={p.x - s.marker}
                    y={p.y - s.marker}
                    width={s.marker * 2}
                    height={s.marker * 2}
                    transform={`rotate(45 ${p.x} ${p.y})`}
                    style={{ fill: 'var(--color-surface)', stroke: 'var(--color-text)' }}
                    strokeWidth={s.stroke * 0.7}
                  />
                ) : (
                  <circle
                    key={dim}
                    cx={p.x}
                    cy={p.y}
                    r={s.marker}
                    style={{ fill: 'var(--color-accent)', stroke: 'var(--color-surface)' }}
                    strokeWidth="1"
                  />
                );
              })}
            </g>
          );
        })}

        {DIMENSIONS.map((dim, i) => {
          const end = radarPoint(i, 10, s.radius, centre);
          const place = labelPlacement(i, s.radius, centre, dotR + 6);
          return (
            <g key={dim} data-dimension={dim}>
              <circle cx={end.x} cy={end.y} r={dotR} className={DIMENSION_FILL_CLASS[dim]} />
              <circle cx={end.x} cy={end.y} r={dotR} fill={`url(#${id}-p-${dim})`} />
              <text
                x={place.x}
                y={place.y}
                textAnchor={place.anchor}
                dominantBaseline={place.baseline}
                fontSize={s.font}
                fontWeight="600"
                style={{ fill: 'var(--color-text)' }}
              >
                {DIMENSION_LABELS[dim]}
              </text>
            </g>
          );
        })}
      </svg>

      <figcaption className="flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-2">
          <svg aria-hidden="true" width="28" height="8" viewBox="0 0 28 8">
            <line
              x1="0"
              y1="4"
              x2="28"
              y2="4"
              strokeWidth="3"
              style={{ stroke: 'var(--color-accent)' }}
            />
          </svg>
          <span>
            {seriesName}: {answer.label}
          </span>
        </span>
        {pick ? (
          <span className="inline-flex items-center gap-2">
            <svg aria-hidden="true" width="28" height="8" viewBox="0 0 28 8">
              <line
                x1="0"
                y1="4"
                x2="28"
                y2="4"
                strokeWidth="3"
                strokeDasharray="7 5"
                style={{ stroke: 'var(--color-text)' }}
              />
            </svg>
            <span>Your pick: {pick.label}</span>
          </span>
        ) : null}
      </figcaption>

      <table className="sr-only" data-testid="dna-table">
        <caption>
          Sound DNA, 0 to 10: {answer.label}
          {pick ? ` and ${pick.label}` : ''}
        </caption>
        <thead>
          <tr>
            <th scope="col">Dimension</th>
            <th scope="col">
              {seriesName}: {answer.label}
            </th>
            {pick ? <th scope="col">Your pick: {pick.label}</th> : null}
          </tr>
        </thead>
        <tbody>
          {DIMENSIONS.map((dim) => (
            <tr key={dim}>
              <th scope="row">{DIMENSION_LABELS[dim]}</th>
              <td>{formatValue(answer.dna[dim])}</td>
              {pick ? <td>{formatValue(pick.dna[dim])}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
