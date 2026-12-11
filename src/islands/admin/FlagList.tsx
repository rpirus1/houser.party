import { useCallback, useEffect, useState } from 'react';
import type { FlaggedTrackView } from '../../lib/admin/flags';
import { readJson } from '../../lib/admin/http';

const API = '/api/admin/flags';
/** Dispatched after a change, so the nav's "Flags (N)" refreshes at once. */
export const FLAGS_CHANGED_EVENT = 'houser:admin-flags-changed';

const pretty = (slug: string) =>
  slug === 'other'
    ? 'Not sure'
    : slug
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

/** `/admin/flags/`: open "Wrong subgenre?" flags, grouped by track, most flagged first (G-01). */
export default function FlagList() {
  const [flags, setFlags] = useState<FlaggedTrackView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { headers: { Accept: 'application/json' } });
      const body = await readJson<{ flags?: FlaggedTrackView[]; error?: string }>(res);
      if (!res.ok || !body.flags) throw new Error(body.error ?? `HTTP ${res.status}`);
      setFlags(body.flags);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handled = async (track: string) => {
    setBusy(track);
    try {
      const res = await fetch(`${API}/${encodeURIComponent(track)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const body = await readJson<{ error?: string }>(res);
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setFlags((cur) => cur?.filter((f) => f.track !== track) ?? cur);
      window.dispatchEvent(new Event(FLAGS_CHANGED_EVENT));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (error && !flags) {
    return (
      <div role="alert" className="mt-6 text-danger">
        <p>Could not load the flags: {error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-2 min-h-11 rounded-md border border-border px-4 font-semibold"
        >
          Try again
        </button>
      </div>
    );
  }
  if (!flags) return <p className="mt-6 text-text-muted">Loading…</p>;
  if (flags.length === 0) return <p className="mt-6">No open flags.</p>;

  return (
    <>
      {error ? (
        <p role="alert" className="mt-4 text-danger">
          {error}
        </p>
      ) : null}
      <ul className="mt-6 space-y-4" data-testid="flag-list">
        {flags.map((f) => (
          <li
            key={`${f.track}|${f.labelled}`}
            data-testid="flag-row"
            data-track={f.track}
            className="rounded-md border border-border p-4"
          >
            <h2 className="text-lg font-bold">
              {f.title ? `${f.title} · ${f.artist}` : f.track}
              <span className="ml-2 font-normal text-text-muted" data-testid="flag-total">
                {f.total} flag{f.total === 1 ? '' : 's'}
              </span>
            </h2>
            <p className="mt-1 text-sm text-text-muted">{f.track}</p>
            <p className="mt-2">
              Labelled{' '}
              <a href={`/admin/${f.labelled}/`} className="font-semibold underline">
                {pretty(f.labelled)}
              </a>
              . People say:{' '}
              <span data-testid="flag-suggestions">
                {f.suggestions.map((s) => `${pretty(s.suggested)} ×${s.count}`).join(', ')}
              </span>
            </p>
            <p className="mt-1 text-sm text-text-muted">
              {f.first === f.last ? f.first : `${f.first} to ${f.last}`}
            </p>
            <p className="mt-3 flex flex-wrap gap-4">
              {f.suggestions
                .filter((s) => s.suggested !== 'other')
                .map((s) => (
                  <a key={s.suggested} href={`/admin/${s.suggested}/`} className="underline">
                    {pretty(s.suggested)}
                  </a>
                ))}
              <button
                type="button"
                data-testid="flag-handled"
                disabled={busy === f.track}
                onClick={() => void handled(f.track)}
                className="min-h-11 rounded-md border border-border px-4 font-semibold"
              >
                Mark handled
              </button>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
