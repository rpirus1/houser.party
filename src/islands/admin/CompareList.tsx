import { useCallback, useEffect, useState } from 'react';
import { readJson } from '../../lib/admin/http';
import type { CompareRow, CompareSide } from '../../lib/admin/compare-rows';
import PlayButton from '../PlayButton';
import { ADMIN_CHANGED_EVENT } from './UnpublishedBar';

const API = '/api/admin/compare';

type Side = 'a' | 'b';

/** `/admin/compare/`: the track each side of every compare page plays, and the choice (P-01e). */
export default function CompareList() {
  const [rows, setRows] = useState<CompareRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { headers: { Accept: 'application/json' } });
      const body = await readJson<{ rows?: CompareRow[]; error?: string }>(res);
      if (!res.ok || !body.rows) throw new Error(body.error ?? `HTTP ${res.status}`);
      setRows(body.rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !rows) {
    return (
      <div role="alert" className="mt-6 text-danger">
        <p>Could not load the compare pages: {error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="ml-3 min-h-11 rounded-md border border-border px-4 font-semibold"
        >
          Try again
        </button>
      </div>
    );
  }
  if (!rows) return <p className="mt-6 text-text-muted">Loading…</p>;
  if (rows.length === 0) return <p className="mt-6">No compare pages yet.</p>;

  return (
    <ul className="mt-6 space-y-6" data-testid="compare-list">
      {rows.map((row) => (
        <li
          key={row.slug}
          data-testid="compare-row"
          className="rounded-md border border-border p-4"
        >
          <h2 className="text-lg font-bold">{row.title}</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <SideCard
              row={row}
              side="a"
              onSaved={(r) => setRows((cur) => cur?.map((x) => (x.slug === r.slug ? r : x)) ?? cur)}
              onStale={load}
            />
            <SideCard
              row={row}
              side="b"
              onSaved={(r) => setRows((cur) => cur?.map((x) => (x.slug === r.slug ? r : x)) ?? cur)}
              onStale={load}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function SideCard({
  row,
  side,
  onSaved,
  onStale,
}: {
  row: CompareRow;
  side: Side;
  onSaved: (row: CompareRow) => void;
  onStale: () => Promise<void>;
}) {
  const s: CompareSide = row[side];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; stale?: boolean } | null>(null);
  const name = `${row.slug}-${side}`;

  async function pick(track: string | null) {
    if ((track ?? undefined) === s.chosen) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`${API}/${row.slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ side, track, version: row.version }),
      });
      const body = await readJson<CompareRow & { error?: string; code?: string }>(res);
      if (!res.ok) {
        if (body.code === 'stale')
          setNote({ text: body.error ?? 'Changed elsewhere.', stale: true });
        else setNote({ text: body.error ?? `HTTP ${res.status}` });
        return;
      }
      onSaved(body);
      setOpen(false);
      window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  const cur = s.current;
  const extra = cur && !cur.followed && !s.options.some((o) => o.id === cur.id) ? cur : null;

  return (
    <section
      aria-label={`Side ${side.toUpperCase()}: ${s.name}`}
      data-testid={`compare-side-${side}`}
    >
      <h3 className="font-semibold">
        Side {side.toUpperCase()}: {s.name}
      </h3>
      {cur ? (
        <div className="mt-1 flex items-center gap-3">
          <PlayButton trackId={cur.previewKey} title={cur.title} artist={cur.artist} />
          <p className="min-w-0 flex-1">
            <span className="block truncate font-semibold" data-testid={`compare-current-${side}`}>
              {cur.title}
            </span>
            <span className="block truncate text-sm text-text-muted">
              {cur.artist} · {cur.followed ? 'follows #1' : 'chosen by hand'}
            </span>
          </p>
        </div>
      ) : (
        <p className="mt-1 text-text-muted">No published track yet.</p>
      )}
      {s.warning ? (
        <p
          role="alert"
          className="mt-2 text-sm font-semibold text-danger"
          data-testid={`compare-warning-${side}`}
        >
          ⚠ {s.warning}
        </p>
      ) : null}
      <button
        type="button"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        className="mt-2 min-h-11 rounded-md border border-border px-3 py-2"
      >
        {open ? 'Close' : 'Change track'}
      </button>
      {busy ? <span className="ml-2 text-sm text-text-muted">Saving…</span> : null}
      {note ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger">
          {note.text}{' '}
          {note.stale ? (
            <button type="button" className="underline" onClick={() => void onStale()}>
              Reload
            </button>
          ) : null}
        </p>
      ) : null}
      {open ? (
        <fieldset className="mt-2" disabled={busy}>
          <legend className="sr-only">Track for side {side.toUpperCase()}</legend>
          <ul className="space-y-1">
            <li>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name={name}
                  checked={s.chosen === undefined}
                  onChange={() => void pick(null)}
                />
                <span className="font-semibold">Default: follow #1</span>
              </label>
            </li>
            {extra ? (
              <li className="flex items-center gap-2">
                <label className="flex min-h-11 flex-1 items-center gap-2">
                  <input type="radio" name={name} checked readOnly />
                  <span className="min-w-0 truncate">
                    {extra.title} <span className="text-text-muted">· outside the top 10</span>
                  </span>
                </label>
                <PlayButton trackId={extra.previewKey} title={extra.title} artist={extra.artist} />
              </li>
            ) : null}
            {s.options.map((o) => (
              <li key={o.id} className="flex items-center gap-2" data-testid="compare-option">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
                  <input
                    type="radio"
                    name={name}
                    checked={s.chosen === o.id}
                    aria-label={`#${o.rank} ${o.title}, ${o.artist}`}
                    onChange={() => void pick(o.id)}
                  />
                  <span className="min-w-0">
                    <span className="block truncate">
                      #{o.rank} {o.title}
                    </span>
                    <span className="block truncate text-sm text-text-muted">{o.artist}</span>
                  </span>
                </label>
                <PlayButton trackId={o.previewKey} title={o.title} artist={o.artist} />
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
    </section>
  );
}
