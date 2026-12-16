/**
 * Small SVG chart kit for the admin metrics dashboard (MET-01, D72). No chart library: a time or
 * category chart (lines or stacked columns), ranked bars, stat tiles with a sparkline, and a card
 * that swaps any chart for its table. Colours are the dashboard's validated categorical slots
 * (`metrics.css`), assigned in fixed order; text always uses text colours, never a series colour.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export type Format = 'count' | 'percent' | 'ratio';

export interface ChartSeries {
  key: string;
  label: string;
  values: number[];
}

export interface RankedItem {
  key: string;
  label: string;
  value: number;
  detail?: string;
}

// ---------------------------------------------------------------------------------- format

const countFormat = new Intl.NumberFormat('en-GB');
const compactFormat = new Intl.NumberFormat('en-GB', { notation: 'compact' });

export function formatValue(v: number, format: Format, compact = false): string {
  if (format === 'percent') return `${Math.round(v * 100)}%`;
  if (format === 'ratio') return v.toFixed(2);
  return compact && Math.abs(v) >= 10_000 ? compactFormat.format(v) : countFormat.format(v);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOUR_SLOT = /^\d{4}-\d{2}-\d{2}T\d{2}$/;

/** A UTC hour slot (`2026-12-16T14`) in the viewer's time zone: `15:00`, or `16 Dec, 15:00`. */
function hourLabel(slot: string, withDay: boolean): string {
  const d = new Date(`${slot}:00:00Z`);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return withDay ? `${d.getDate()} ${MONTHS[d.getMonth()] ?? ''}, ${time}` : time;
}

/**
 * `2026-12-16` → `16 Dec`; an hour slot → its local time (`15:00`, or with the day for
 * tooltips and tables); anything else is shown as given.
 */
export function dayLabel(label: string, withDay = false): string {
  if (HOUR_SLOT.test(label)) return hourLabel(label, withDay);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(label);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ''}` : label;
}

/** A round axis maximum: 1, 2, 5 × 10^n at or above `max`. */
export function niceMax(max: number, format: Format): number {
  if (format === 'percent') return max <= 0.5 ? Math.max(0.1, Math.ceil(max * 10) / 10) : 1;
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

/** Series colour by slot; the folded "Other" layer is always the neutral grey. */
export const seriesColor = (s: ChartSeries, i: number): string =>
  s.key === '__other' ? 'var(--viz-other)' : `var(--viz-${(i % 6) + 1})`;

// ----------------------------------------------------------------------------------- hooks

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// ---------------------------------------------------------------------------------- legend

export function Legend({ series, kind }: { series: ChartSeries[]; kind: 'line' | 'stack' }) {
  if (series.length < 2) return null;
  return (
    <ul className="viz-legend" aria-hidden="true">
      {series.map((s, i) => (
        <li key={s.key}>
          <span
            className={kind === 'line' ? 'viz-key viz-key--line' : 'viz-key'}
            style={{ background: seriesColor(s, i) }}
          />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------- time chart

/** Path of a column with a 4 px rounded top and a square base. */
function columnPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

export interface TimeChartProps {
  /** One label per column: ISO days (shown as `16 Dec`) or any short text. */
  labels: string[];
  series: ChartSeries[];
  kind: 'line' | 'stack';
  format?: Format;
  height?: number;
  /** What the chart shows, for screen readers. */
  title: string;
}

const M = { top: 8, right: 8, bottom: 22, left: 40 };

export function TimeChart({
  labels,
  series,
  kind,
  format = 'count',
  height = 180,
  title,
}: TimeChartProps) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const tipId = useId();
  const n = labels.length;
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = height - M.top - M.bottom;
  const totals = labels.map((_, i) =>
    kind === 'stack'
      ? series.reduce((a, s) => a + (s.values[i] ?? 0), 0)
      : Math.max(0, ...series.map((s) => s.values[i] ?? 0)),
  );
  const top = niceMax(Math.max(0, ...totals), format);
  const band = n > 0 ? plotW / n : 0;
  const y = (v: number) => M.top + plotH - (v / top) * plotH;
  const xMid = (i: number) => M.left + band * i + band / 2;
  const ticks = [0, top / 2, top];
  const xTicks = n <= 1 ? [0] : [0, Math.floor((n - 1) / 2), n - 1];
  const empty = totals.every((t) => t === 0);

  const pick = (clientX: number, el: SVGRectElement) => {
    const box = el.getBoundingClientRect();
    const i = Math.floor(((clientX - box.left) / box.width) * n);
    setAt(Math.min(n - 1, Math.max(0, i)));
  };

  const bars: ReactNode[] = [];
  if (kind === 'stack' && band > 0) {
    const w = Math.min(24, Math.max(2, band * 0.7));
    labels.forEach((_, i) => {
      let base = 0;
      const layers = series.map((s, si) => ({ s, si, v: s.values[i] ?? 0 })).filter((l) => l.v > 0);
      layers.forEach((l, li) => {
        const y0 = y(base);
        const y1 = y(base + l.v);
        base += l.v;
        // A 2 px surface gap between stacked segments; the top one gets the rounded end.
        const h = Math.max(0, y0 - y1 - (li > 0 ? 2 : 0));
        const x = xMid(i) - w / 2;
        bars.push(
          li === layers.length - 1 ? (
            <path
              key={`${i}-${l.s.key}`}
              d={columnPath(x, y1, w, h, 4)}
              fill={seriesColor(l.s, l.si)}
            />
          ) : (
            <rect
              key={`${i}-${l.s.key}`}
              x={x}
              y={y1}
              width={w}
              height={h}
              fill={seriesColor(l.s, l.si)}
            />
          ),
        );
      });
    });
  }

  const lines =
    kind === 'line' && band > 0
      ? series.map((s, si) => {
          const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${xMid(i)},${y(v)}`).join('');
          return (
            <g key={s.key}>
              {series.length === 1 && n > 1 ? (
                <path
                  d={`${d}L${xMid(n - 1)},${y(0)}L${xMid(0)},${y(0)}Z`}
                  fill={seriesColor(s, si)}
                  opacity={0.1}
                />
              ) : null}
              <path
                d={d}
                fill="none"
                stroke={seriesColor(s, si)}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {n === 1 ? (
                <circle cx={xMid(0)} cy={y(s.values[0] ?? 0)} r={4} fill={seriesColor(s, si)} />
              ) : null}
            </g>
          );
        })
      : null;

  const tipLeft = at === null ? 0 : Math.min(Math.max(xMid(at) - 80, 0), Math.max(0, width - 170));

  return (
    <div className="viz-chart">
      <Legend series={series} kind={kind} />
      <div ref={wrap} className="viz-plot" style={{ height }}>
        {width > 0 ? (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${title}. Use the left and right arrow keys to read each column, or open the table.`}
            aria-describedby={at === null ? undefined : tipId}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') setAt((a) => Math.min(n - 1, a === null ? 0 : a + 1));
              else if (e.key === 'ArrowLeft') setAt((a) => Math.max(0, a === null ? n - 1 : a - 1));
              else if (e.key === 'Escape') setAt(null);
              else return;
              e.preventDefault();
            }}
            onBlur={() => setAt(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} className="viz-grid" />
                <text x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="viz-tick">
                  {formatValue(t, format, true)}
                </text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text
                key={i}
                x={xMid(i)}
                y={height - 6}
                textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}
                className="viz-tick"
              >
                {dayLabel(labels[i] ?? '')}
              </text>
            ))}
            {at !== null ? (
              <line
                x1={xMid(at)}
                x2={xMid(at)}
                y1={M.top}
                y2={M.top + plotH}
                className="viz-cross"
              />
            ) : null}
            {bars}
            {lines}
            {empty ? (
              <text
                x={M.left + plotW / 2}
                y={M.top + plotH / 2}
                textAnchor="middle"
                className="viz-empty"
              >
                No data in this range yet
              </text>
            ) : null}
            <rect
              x={M.left}
              y={M.top}
              width={plotW}
              height={plotH}
              fill="transparent"
              onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
              onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
              onPointerLeave={() => setAt(null)}
            />
          </svg>
        ) : null}
        {at !== null ? (
          <div id={tipId} className="viz-tip" role="status" style={{ left: tipLeft }}>
            <p className="viz-tip__head">{dayLabel(labels[at] ?? '', true)}</p>
            {series.map((s, si) => (
              <p key={s.key} className="viz-tip__row">
                <span
                  className="viz-key viz-key--line"
                  style={{ background: seriesColor(s, si) }}
                />
                <strong>{formatValue(s.values[at] ?? 0, format)}</strong>
                <span>{s.label}</span>
              </p>
            ))}
            {kind === 'stack' && series.length > 1 ? (
              <p className="viz-tip__row">
                <span className="viz-key viz-key--line" />
                <strong>{formatValue(totals[at] ?? 0, format)}</strong>
                <span>Total</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- ranked bars

export function RankedBars({
  items,
  format = 'count',
  max,
  empty = 'Nothing yet',
}: {
  items: RankedItem[];
  format?: Format;
  /** Scale end; defaults to the biggest value (or 100% for rates). */
  max?: number;
  empty?: string;
}) {
  if (items.length === 0 || items.every((i) => i.value === 0)) {
    return <p className="viz-none">{empty}</p>;
  }
  const end = max ?? (format === 'percent' ? 1 : Math.max(...items.map((i) => i.value)));
  return (
    <ul className="viz-ranked">
      {items.map((item) => (
        <li key={item.key} title={item.detail}>
          <span className="viz-ranked__label">
            {item.label}
            {item.detail ? <span className="viz-ranked__detail">{item.detail}</span> : null}
          </span>
          <span className="viz-ranked__track" aria-hidden="true">
            <span
              className="viz-ranked__bar"
              style={{
                width: `${end > 0 ? Math.max(0, Math.min(1, item.value / end)) * 100 : 0}%`,
              }}
            />
          </span>
          <span className="viz-ranked__value">{formatValue(item.value, format)}</span>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------------------ stat tile

function Sparkline({ values }: { values: number[] }) {
  const w = 120;
  const h = 28;
  const top = Math.max(0, ...values);
  if (values.length < 2 || top === 0) return <svg width={w} height={h} aria-hidden="true" />;
  const d = values
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${(i / (values.length - 1)) * (w - 4) + 2},${h - 2 - (v / top) * (h - 4)}`,
    )
    .join('');
  const last = values.length - 1;
  return (
    <svg width={w} height={h} aria-hidden="true" className="viz-spark">
      <path d={d} fill="none" stroke="var(--viz-muted)" strokeWidth={1.5} strokeLinejoin="round" />
      <circle
        cx={w - 2}
        cy={h - 2 - ((values[last] ?? 0) / top) * (h - 4)}
        r={2.5}
        fill="var(--viz-1)"
      />
    </svg>
  );
}

export function StatTile({
  label,
  value,
  previous,
  format,
  trend,
  note,
  previousKept = true,
}: {
  label: string;
  value: number;
  previous: number | null;
  format: Format;
  trend: number[];
  note: string;
  /** False when Analytics Engine no longer holds the whole previous period. */
  previousKept?: boolean;
}) {
  let delta: ReactNode = (
    <span className="viz-delta viz-delta--none">
      {previousKept ? 'No data in the previous period' : 'Previous period not kept'}
    </span>
  );
  if (previous !== null) {
    const diff =
      format === 'count' ? (previous > 0 ? (value - previous) / previous : null) : value - previous;
    if (diff === null)
      delta = <span className="viz-delta viz-delta--none">No data in the previous period</span>;
    else {
      const up = diff > 0.0005;
      const down = diff < -0.0005;
      const text =
        format === 'count'
          ? `${up ? '+' : ''}${Math.round(diff * 100)}%`
          : `${up ? '+' : ''}${Math.round(diff * 100)} pts`;
      delta = (
        <span className={`viz-delta ${up ? 'viz-delta--up' : down ? 'viz-delta--down' : ''}`}>
          <span aria-hidden="true">{up ? '▲' : down ? '▼' : '■'}</span> {text} vs previous
        </span>
      );
    }
  }
  return (
    <div className="viz-tile">
      <p className="viz-tile__label">{label}</p>
      <p className="viz-tile__value">{formatValue(value, format)}</p>
      {delta}
      <Sparkline values={trend} />
      <p className="viz-tile__note">{note}</p>
    </div>
  );
}

// ----------------------------------------------------------------------------------- card

export interface TableData {
  columns: string[];
  rows: (string | number)[][];
}

/** A titled card; "Table" swaps the chart for the same numbers as a table. */
export function Card({
  title,
  subtitle,
  table,
  children,
  wide,
}: {
  title: string;
  subtitle?: string;
  table?: TableData;
  children: ReactNode;
  wide?: boolean;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={wide ? 'viz-card viz-card--wide' : 'viz-card'}>
      <header className="viz-card__head">
        <div>
          <h3 className="viz-card__title">{title}</h3>
          {subtitle ? <p className="viz-card__sub">{subtitle}</p> : null}
        </div>
        {table ? (
          <button
            type="button"
            className="viz-toggle"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
          >
            {asTable ? 'Chart' : 'Table'}
          </button>
        ) : null}
      </header>
      {asTable && table ? <DataTable data={table} /> : children}
    </section>
  );
}

export function DataTable({ data }: { data: TableData }) {
  return (
    <div className="viz-table-wrap">
      <table className="viz-table">
        <thead>
          <tr>
            {data.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------------- table helpers

/** A slot-by-series table for a time chart, newest first (days, or hours in local time). */
export function seriesTable(
  labels: string[],
  series: ChartSeries[],
  format: Format = 'count',
): TableData {
  const hourly = labels.some((l) => HOUR_SLOT.test(l));
  return {
    columns: [hourly ? 'Hour' : 'Day', ...series.map((s) => s.label)],
    rows: labels
      .map((l, i) => [
        dayLabel(l, true),
        ...series.map((s) => formatValue(s.values[i] ?? 0, format)),
      ])
      .reverse(),
  };
}

export function rankedTable(
  items: RankedItem[],
  valueName: string,
  format: Format = 'count',
): TableData {
  const withDetail = items.some((i) => i.detail);
  return {
    columns: ['', valueName, ...(withDetail ? ['Detail'] : [])],
    rows: items.map((i) => [
      i.label,
      formatValue(i.value, format),
      ...(withDetail ? [i.detail ?? ''] : []),
    ]),
  };
}
