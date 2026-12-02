/**
 * React twin of `SoundDna.astro` for islands (game, practice, `/me`): the same Star, the same
 * markup and classes, drawn from the same `starModel` (src/components/dna/star-model.ts), so it
 * looks and moves exactly like the static one. Astro components cannot render inside an island.
 */
import { useId, type CSSProperties } from 'react';
import { DNA_R, type PrintElement } from '../../core/dna-shape';
import type { Dna } from '../../core/types';
import { starModel } from '../../components/dna/star-model';

interface Props {
  dna: Dna;
  bpm: number;
  label: string;
  labels?: boolean;
  grid?: boolean;
  motion?: 'solo' | 'row' | 'none';
  tone?: 'pink' | 'green';
  other?: { dna: Dna; label: string };
  className?: string;
}

function PrintShapes({ elements }: { elements: readonly PrintElement[] }) {
  return (
    <>
      {elements.map((el, i) => {
        switch (el.kind) {
          case 'circle':
            return <circle key={i} cx={el.cx} cy={el.cy} r={el.r} />;
          case 'ring':
            return (
              <circle
                key={i}
                className="dna__stroke"
                cx={el.cx}
                cy={el.cy}
                r={el.r}
                strokeWidth={el.width}
              />
            );
          case 'line':
            return (
              <line
                key={i}
                className="dna__stroke"
                x1={el.x1}
                y1={el.y1}
                x2={el.x2}
                y2={el.y2}
                strokeWidth={el.width}
              />
            );
          case 'polyline':
            return (
              <polyline key={i} className="dna__stroke" points={el.points} strokeWidth={el.width} />
            );
          case 'polygon':
            return <polygon key={i} points={el.points} />;
        }
      })}
    </>
  );
}

export default function SoundDna({ motion = 'solo', tone = 'pink', className, ...input }: Props) {
  const id = `dna-${useId().replace(/[^\w-]/g, '')}`;
  const m = starModel(input);
  const cls = ['dna', m.otherPath ? 'dna--pair' : '', className ?? ''].filter(Boolean).join(' ');

  return (
    <svg
      className={cls}
      viewBox={m.viewBox}
      role="img"
      aria-label={m.description}
      data-testid="sound-dna"
      data-motion={motion}
      data-tone={tone}
      style={m.vars as CSSProperties}
    >
      <defs>
        <clipPath id={`${id}a`}>
          <path d={m.path} />
        </clipPath>
      </defs>
      {m.grid && (
        <g className="dna__grid">
          {m.grid.rings.map((d, i) => (
            <path key={i} d={d} />
          ))}
          {m.grid.spokes.map((s, i) => (
            <line key={i} x1="0" y1="0" x2={s.x2} y2={s.y2} />
          ))}
        </g>
      )}
      {m.otherPath ? (
        <g>
          <path className="dna__ink-a" d={m.path} />
          <path className="dna__ink-b" d={m.otherPath} />
          <path className="dna__ink-both" d={m.otherPath} clipPath={`url(#${id}a)`} />
          <path className="dna__line-a" d={m.path} />
          <path className="dna__line-b" d={m.otherPath} />
        </g>
      ) : (
        <g>
          <path className="dna__echo" d={m.path} />
          <path className="dna__shadow" d={m.path} />
          <path className="dna__body" d={m.path} />
          <g className="dna__print" clipPath={`url(#${id}a)`}>
            <g transform={`translate(${-DNA_R} ${-DNA_R})`}>
              <PrintShapes elements={m.print} />
            </g>
          </g>
        </g>
      )}
      {m.labels.map((l) => (
        <text
          key={l.dim}
          className={l.lead ? 'dna__label is-lead' : 'dna__label'}
          x={l.x}
          y={l.y}
          textAnchor={l.anchor}
          dominantBaseline="middle"
        >
          <tspan>{l.name}</tspan>
          <tspan className="dna__value" x={l.x} dy="1.2em">
            {l.pair ? (
              <>
                <tspan className="dna__value-a">{l.pair[0]}</tspan>
                {' · '}
                <tspan className="dna__value-b">{l.pair[1]}</tspan>
              </>
            ) : (
              l.value
            )}
          </tspan>
        </text>
      ))}
    </svg>
  );
}

/** Legend for the compare view, the twin of `DnaKey.astro` (same classes, same swatches). */
export function DnaKey({
  a,
  b,
  className,
}: {
  a: { name: string; href?: string };
  b: { name: string; href?: string };
  className?: string;
}) {
  const items = [
    { ...a, swatch: 'dna-key__a' },
    { ...b, swatch: 'dna-key__b' },
    { name: 'Both', swatch: 'dna-key__both' },
  ];
  return (
    <ul className={className ? `dna-key ${className}` : 'dna-key'}>
      {items.map((it) => (
        <li key={it.swatch}>
          <span className={`dna-key__swatch ${it.swatch}`} aria-hidden="true" />
          {'href' in it && it.href ? <a href={it.href}>{it.name}</a> : it.name}
        </li>
      ))}
    </ul>
  );
}
