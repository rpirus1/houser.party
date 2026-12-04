import { useEffect, useState } from 'react';
import type { SearchHit, SearchResponse } from '../lib/curate/add-track';
import { readJson } from '../lib/admin/http';
import Spinner from './curate/Spinner';
import PlayButton from './PlayButton';

/** The part of a snapshot the parent needs back after an add. */
export interface Added {
  added: string;
}

interface Props {
  /** The curation API: `/api/dev/curate` or, for the hosted panel, `/api/admin/curate`. */
  apiBase: string;
  slug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the server's new snapshot and the id of the track just added. */
  onAdded: (snapshot: unknown, trackId: string) => void;
  /** Told when a search or an add starts and ends, so the screen can show it and wait. */
  onBusyChange?: (busy: boolean) => void;
}

const btn =
  'inline-flex min-h-12 items-center rounded-lg border-2 border-text-muted px-4 py-2 font-semibold hover:bg-surface-raised disabled:opacity-50';

const mmss = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

/**
 * "Add a track": paste a Deezer link, an ISRC or a Deezer id, or type "artist - title". Each hit
 * has its own play button, so you can listen before adding it as a candidate or as approved.
 */
export default function CurateAddTrack({
  apiBase,
  slug,
  open,
  onOpenChange,
  onAdded,
  onBusyChange,
}: Props) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  async function search() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${apiBase}/_search?q=${encodeURIComponent(q)}`);
      const body = await readJson<SearchResponse & { error?: string }>(r);
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setRes(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function add(hit: SearchHit, approve: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${apiBase}/${slug}/tracks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deezer_id: hit.id, approve }),
      });
      const body = await readJson<Added & { error?: string }>(r);
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setRes((cur) =>
        cur
          ? {
              ...cur,
              hits: cur.hits.map((h) =>
                h.id === hit.id
                  ? { ...h, already: { slug, status: approve ? 'approved' : 'candidate' } }
                  : h,
              ),
            }
          : cur,
      );
      onAdded(body, body.added);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      className="mt-4 rounded-lg border border-border p-3"
      open={open}
      onToggle={(e) => onOpenChange(e.currentTarget.open)}
    >
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
        Add a track <span className="ml-2 font-normal text-text-muted">(press /)</span>
      </summary>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim() !== '' && !busy) void search();
        }}
      >
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm">
          Artist – title, Deezer link or ISRC
          <input
            id="curate-add-input"
            type="text"
            value={q}
            maxLength={200}
            placeholder="Artist – title, Deezer link or ISRC"
            className="min-h-12 rounded-lg border-2 border-text-muted bg-surface px-3 text-base"
            onChange={(e) => setQ(e.currentTarget.value)}
          />
        </label>
        <button type="submit" className={btn} disabled={busy || q.trim() === ''}>
          Search
        </button>
        {busy ? <Spinner label="Working…" /> : null}
      </form>
      <p className="mt-2 text-sm text-text-muted">
        Spotify links cannot be read: type the artist and title (or paste the ISRC). Only tracks
        with a Deezer 30 s preview can be added.
      </p>

      {error ? (
        <p role="alert" className="mt-2 text-danger">
          {error}
        </p>
      ) : null}
      {res?.message ? (
        <p role="status" className="mt-2">
          {res.message}
        </p>
      ) : null}

      {res && res.hits.length > 0 ? (
        <ul className="mt-3 space-y-2" aria-label="Search results">
          {res.hits.map((h) => (
            <li
              key={h.id}
              data-testid="add-hit"
              data-deezer-id={h.id}
              className="flex flex-wrap items-center gap-3 rounded-md border border-border p-2"
            >
              {h.previewable ? (
                <PlayButton trackId={`dz:${h.id}`} title={h.title} artist={h.artist} />
              ) : null}
              <span className="min-w-0 flex-1 basis-48">
                <span className="block truncate font-semibold">{h.title}</span>
                <span className="block truncate text-sm text-text-muted">
                  {h.artist}
                  {h.album ? ` · ${h.album}` : ''}
                  {h.duration ? ` · ${mmss(h.duration)}` : ''}
                </span>
              </span>
              {h.already ? (
                <span className="text-sm font-semibold">
                  Already in {h.already.slug} ({h.already.status})
                </span>
              ) : !h.previewable ? (
                <span className="text-sm text-text-muted">No preview: cannot be added</span>
              ) : (
                <>
                  <button
                    type="button"
                    className={btn}
                    disabled={busy}
                    onClick={() => void add(h, false)}
                  >
                    Add as candidate
                  </button>
                  <button
                    type="button"
                    className={btn}
                    disabled={busy}
                    onClick={() => void add(h, true)}
                  >
                    Add &amp; approve
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
