import { useEffect, useState } from 'react';
import type { CurateSummary } from '../core/curate';
import { readJson } from '../lib/admin/http';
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
        const body = await readJson<{ subgenres?: Row[]; error?: string }>(r);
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
    <div className="mt-4">
      <p data-testid="curate-total" className="font-semibold">
        {approved} approved of {target} · {eligible} game-eligible · {rows.length} subgenres
      </p>
      <ul className="mt-4 space-y-3">
        {rows.map((r) => {
          const done = r.summary.approved >= r.summary.target;
          return (
            <li key={r.slug} data-testid="curate-row" className="rounded-xl border-2 border-border">
              <a
                href={`${pageBase}/${r.slug}`}
                className="flex min-h-14 flex-col justify-center gap-1 px-4 py-3 no-underline"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="text-lg font-bold">{r.name}</span>
                  <span className="tabular-nums font-semibold">
                    {r.summary.approved}/{r.summary.target}
                    {done ? <span className="ml-2 text-sm font-normal">done</span> : null}
                  </span>
                </span>
                <progress
                  className="w-full"
                  max={r.summary.target}
                  value={Math.min(r.summary.approved, r.summary.target)}
                  aria-label={`${r.name}: ${r.summary.approved} of ${r.summary.target} approved`}
                />
                <span className="text-sm text-text-muted tabular-nums">
                  {r.summary.candidate} to hear · {r.summary.eligible} game-eligible ·{' '}
                  {r.summary.rejected} rejected
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
