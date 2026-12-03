import { useEffect, useState } from 'react';
import type { CurateSummary } from '../core/curate';
import { DEFAULT_API_BASE, DEFAULT_PAGE_BASE } from '../lib/admin/paths';

interface Row {
  slug: string;
  name: string;
  summary: CurateSummary;
}

interface Props {
  /** Where the data comes from; see `src/lib/admin/paths.ts` for the default. */
  apiBase?: string;
  /** Where the subgenre pages live, for the links. */
  pageBase?: string;
}

/**
 * `/dev/curate` and `/admin/`: one line per subgenre with approved/10, game-eligible and what is
 * left to hear. Read-only already, so it has no `readOnly` flag.
 */
export default function CurateIndex({
  apiBase = DEFAULT_API_BASE,
  pageBase = DEFAULT_PAGE_BASE,
}: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(apiBase)
      .then(async (r) => {
        const body = (await r.json()) as { subgenres?: Row[]; error?: string };
        if (!r.ok || !body.subgenres) throw new Error(body.error ?? `HTTP ${r.status}`);
        setRows(body.subgenres);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [apiBase]);

  if (error) {
    return (
      <p role="alert" className="mt-6 text-danger">
        Could not load the track files: {error}
      </p>
    );
  }
  if (!rows) return <p className="mt-6 text-text-muted">Loading…</p>;

  const approved = rows.reduce((n, r) => n + r.summary.approved, 0);
  const eligible = rows.reduce((n, r) => n + r.summary.eligible, 0);
  const target = rows.reduce((n, r) => n + r.summary.target, 0);

  return (
    <div className="mt-6">
      <p data-testid="curate-total" className="font-semibold">
        {approved} approved of {target} · {eligible} game-eligible · {rows.length} subgenres
      </p>
      <table className="mt-4 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-border text-sm text-text-muted">
            <th scope="col" className="py-2 pr-4 font-semibold">
              Subgenre
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Approved
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Game-eligible
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              To hear
            </th>
            <th scope="col" className="py-2 font-semibold">
              Rejected
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const done = r.summary.approved >= r.summary.target;
            return (
              <tr key={r.slug} className="border-b border-border" data-testid="curate-row">
                <th scope="row" className="py-3 pr-4 font-semibold">
                  <a href={`${pageBase}/${r.slug}`}>{r.name}</a>
                </th>
                <td className="py-3 pr-4 tabular-nums">
                  <span className="mr-2">
                    {r.summary.approved}/{r.summary.target}
                  </span>
                  <progress
                    className="align-middle"
                    max={r.summary.target}
                    value={Math.min(r.summary.approved, r.summary.target)}
                    aria-label={`${r.name}: ${r.summary.approved} of ${r.summary.target} approved`}
                  />
                  {done ? <span className="ml-2 text-sm text-text-muted">done</span> : null}
                </td>
                <td className="py-3 pr-4 tabular-nums">{r.summary.eligible}</td>
                <td className="py-3 pr-4 tabular-nums">{r.summary.candidate}</td>
                <td className="py-3 tabular-nums">{r.summary.rejected}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
