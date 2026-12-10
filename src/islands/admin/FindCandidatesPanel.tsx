import { useCallback, useEffect, useRef, useState } from 'react';
import { readJson } from '../../lib/admin/http';
import type { FindMode, FindResult } from '../../lib/curate/find-result';
import { pollInterval } from './find-poll';
import { ADMIN_CHANGED_EVENT } from './UnpublishedBar';

/** Dispatched on `window` when a run added tracks: the track list reloads (see AdminSubgenre). */
export const CANDIDATES_ADDED_EVENT = 'houser:candidates-added';

const API = '/api/admin';
const GIVE_UP_MS = 30 * 60_000;
const MAX_POLL_ERRORS = 4;

type SourceKind = 'playlist' | 'album';
interface Playlist {
  kind: SourceKind;
  id: number;
  title: string;
}

const KIND_LABEL: Record<SourceKind, string> = { playlist: 'Playlist', album: 'Album' };
type Phase =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'searching'; requestId: string; runUrl?: string }
  | { kind: 'done'; result: FindResult | null; runUrl: string }
  | { kind: 'failed'; runUrl?: string; message: string };

const MODES: { id: FindMode; label: string; hint: string }[] = [
  {
    id: 'artists',
    label: 'Anchor artists',
    hint: 'Top tracks of the artists named in the subgenre page.',
  },
  {
    id: 'playlists',
    label: 'Playlists and albums',
    hint: 'The Deezer playlists and albums saved below.',
  },
  {
    id: 'list',
    label: 'Paste a list',
    hint: 'Lines like “Artist – Title”, e.g. copied from a chart.',
  },
];

const storeKey = (slug: string) => `houser:find:${slug}`;

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}/${path}`, {
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
  });
  const data = await readJson<T & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

/**
 * "Find candidates" (P-01d): looks for new tracks for this subgenre from anchor artists, saved
 * Deezer playlists or a pasted list. The search runs as a GitHub workflow (a few minutes); this
 * only starts it and polls every 15 s. New tracks arrive as candidates on the curation branch.
 */
export default function FindCandidatesPanel({
  slug,
  pollMs = pollInterval(),
}: {
  slug: string;
  pollMs?: number;
}) {
  const [mode, setMode] = useState<FindMode>('artists');
  const [text, setText] = useState('');
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [link, setLink] = useState('');
  /** Only used when the pasted text is a bare id: a link says what it is. */
  const [bareKind, setBareKind] = useState<SourceKind>('playlist');
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const startedAt = useRef(0);

  const loadPlaylists = useCallback(async () => {
    try {
      setPlaylists((await api<{ playlists: Playlist[] }>(`sources/${slug}`)).playlists);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  }, [slug]);

  useEffect(() => {
    void loadPlaylists();
    const saved = sessionStorage.getItem(storeKey(slug));
    if (saved) {
      startedAt.current = Date.now();
      setPhase({ kind: 'searching', requestId: saved });
    }
  }, [slug, loadPlaylists]);

  // ------------------------------------------------------------ polling
  const requestId = phase.kind === 'searching' ? phase.requestId : null;
  useEffect(() => {
    if (!requestId) return;
    let cancelled = false;
    let errors = 0;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (next: Phase, added: boolean) => {
      sessionStorage.removeItem(storeKey(slug));
      setPhase(next);
      if (added) {
        window.dispatchEvent(new Event(CANDIDATES_ADDED_EVENT));
        window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
      }
    };
    const tick = async () => {
      if (cancelled) return;
      try {
        const s = await api<
          | { state: 'waiting' | 'running'; runUrl?: string }
          | { state: 'done'; runUrl: string; result?: FindResult }
          | { state: 'failed'; runUrl: string }
        >(`candidates?request=${encodeURIComponent(requestId)}`);
        if (cancelled) return;
        errors = 0;
        if (s.state === 'done') {
          // Without the summary, assume something may have been added: refresh to be sure.
          return finish(
            { kind: 'done', result: s.result ?? null, runUrl: s.runUrl },
            (s.result?.added ?? 1) > 0,
          );
        }
        if (s.state === 'failed') {
          return finish(
            { kind: 'failed', runUrl: s.runUrl, message: 'The search did not finish.' },
            false,
          );
        }
        setPhase({ kind: 'searching', requestId, ...(s.runUrl ? { runUrl: s.runUrl } : {}) });
      } catch (e) {
        if (++errors >= MAX_POLL_ERRORS) {
          return finish(
            {
              kind: 'failed',
              message: `Lost track of the search: ${e instanceof Error ? e.message : String(e)}`,
            },
            false,
          );
        }
      }
      if (Date.now() - startedAt.current > GIVE_UP_MS) {
        return finish(
          { kind: 'failed', message: 'The search is taking too long. Check the run on GitHub.' },
          false,
        );
      }
      timer = setTimeout(() => void tick(), pollMs);
    };
    timer = setTimeout(() => void tick(), pollMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [requestId, slug, pollMs]);

  // ------------------------------------------------------------ actions
  const start = async () => {
    setBusy(true);
    try {
      const { requestId: id } = await api<{ requestId: string }>('candidates', {
        slug,
        mode,
        ...(mode === 'list' ? { text } : {}),
      });
      sessionStorage.setItem(storeKey(slug), id);
      startedAt.current = Date.now();
      setPhase({ kind: 'searching', requestId: id });
    } catch (e) {
      setPhase({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const addPlaylist = async () => {
    setBusy(true);
    setListError(null);
    try {
      const r = await api<{ playlists: Playlist[] }>(`sources/${slug}`, {
        add: link,
        ...(isBareId ? { kind: bareKind } : {}),
      });
      setPlaylists(r.playlists);
      setLink('');
      window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const removePlaylist = async (p: Playlist) => {
    setBusy(true);
    setListError(null);
    try {
      setPlaylists(
        (await api<{ playlists: Playlist[] }>(`sources/${slug}`, { remove: p.id, kind: p.kind }))
          .playlists,
      );
      window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const isBareId = /^\s*(dz:)?\d{3,}\s*$/i.test(link);
  const searching = phase.kind === 'starting' || phase.kind === 'searching';
  const canStart =
    !searching &&
    !busy &&
    (mode === 'artists' ||
      (mode === 'playlists' && (playlists?.length ?? 0) > 0) ||
      (mode === 'list' && text.trim() !== ''));

  return (
    <details
      data-testid="find-candidates"
      className="mb-4 rounded-md border border-border px-3 py-2"
    >
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Find candidates</summary>
      <div className="space-y-4 pb-2">
        <fieldset disabled={searching} className="space-y-2">
          <legend className="sr-only">Where to look</legend>
          {MODES.map((m) => (
            <label key={m.id} className="flex min-h-11 items-start gap-2">
              <input
                type="radio"
                name={`find-mode-${slug}`}
                className="mt-1.5"
                checked={mode === m.id}
                onChange={() => setMode(m.id)}
                aria-label={m.label}
              />
              <span>
                <span className="font-semibold">{m.label}</span>
                <span className="block text-sm text-text-muted">{m.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {mode === 'playlists' ? (
          <div className="space-y-2" data-testid="find-playlists">
            {playlists === null ? (
              <p className="text-text-muted">Loading…</p>
            ) : playlists.length === 0 ? (
              <p>No playlists or albums saved for this subgenre yet.</p>
            ) : (
              <ul className="space-y-1">
                {playlists.map((p) => (
                  <li key={`${p.kind}-${p.id}`} className="flex items-center gap-3">
                    <a
                      className="underline"
                      href={`https://www.deezer.com/${p.kind}/${p.id}`}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {KIND_LABEL[p.kind]}: {p.title || p.id}
                    </a>
                    <button
                      type="button"
                      disabled={busy || searching}
                      onClick={() => void removePlaylist(p)}
                      className="min-h-11 rounded-md border border-border px-3"
                      aria-label={`Remove ${p.title || p.id}`}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex-1">
                <span className="sr-only">Deezer playlist or album link</span>
                <input
                  type="text"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="Paste a Deezer playlist or album link"
                  aria-label="Deezer playlist or album link"
                  className="min-h-11 w-full min-w-48 rounded-md border border-border bg-transparent px-3"
                />
              </label>
              {isBareId ? (
                <select
                  value={bareKind}
                  onChange={(e) => setBareKind(e.target.value as SourceKind)}
                  aria-label="A bare id is a"
                  className="min-h-11 rounded-md border border-border bg-transparent px-2"
                >
                  <option value="playlist">Playlist</option>
                  <option value="album">Album</option>
                </select>
              ) : null}
              <button
                type="button"
                disabled={busy || searching || link.trim() === ''}
                onClick={() => void addPlaylist()}
                className="min-h-11 rounded-md border border-border px-4 font-semibold"
              >
                Add
              </button>
            </div>
            {listError ? (
              <p role="alert" className="text-danger">
                {listError}
              </p>
            ) : null}
          </div>
        ) : null}

        {mode === 'list' ? (
          <label className="block">
            <span className="sr-only">Tracks, one “Artist – Title” per line</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={searching}
              rows={8}
              placeholder={'Black Coffee – Superman\nKerri Chandler – Rain'}
              aria-label="Tracks, one Artist – Title per line"
              className="w-full rounded-md border border-border bg-transparent p-3"
            />
            <span className="text-sm text-text-muted">
              Up to 100 lines. Numbers and blank lines are ignored.
            </span>
          </label>
        ) : null}

        <button
          type="button"
          disabled={!canStart}
          onClick={() => void start()}
          className="min-h-11 rounded-md border-2 border-accent px-4 py-2 font-semibold disabled:opacity-50"
        >
          Find candidates
        </button>

        <div role="status" aria-live="polite" data-testid="find-status">
          {phase.kind === 'searching' ? (
            <p>
              Searching… usually 2–3 minutes.{' '}
              {phase.runUrl ? (
                <a
                  className="underline"
                  href={phase.runUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Watch the run
                </a>
              ) : null}
            </p>
          ) : null}
          {phase.kind === 'done' ? <Result result={phase.result} runUrl={phase.runUrl} /> : null}
        </div>
        {phase.kind === 'failed' ? (
          <p role="alert" className="text-danger">
            {phase.message}{' '}
            {phase.runUrl ? (
              <a
                className="underline"
                href={phase.runUrl}
                target="_blank"
                rel="noreferrer noopener"
              >
                Open the run on GitHub
              </a>
            ) : null}
          </p>
        ) : null}
      </div>
    </details>
  );
}

function Result({ result, runUrl }: { result: FindResult | null; runUrl: string }) {
  if (!result) {
    return (
      <p>
        The search finished. Reload the page to see anything new.{' '}
        <a className="underline" href={runUrl} target="_blank" rel="noreferrer noopener">
          Run
        </a>
      </p>
    );
  }
  const notes: string[] = [];
  if (result.duplicates.length > 0) notes.push(`${result.duplicates.length} already in the list`);
  if (result.malformed.length > 0) notes.push(`${result.malformed.length} not understood`);
  if (result.ignored > 0) notes.push(`${result.ignored} beyond the 100-line limit`);
  if (result.missingPlaylists.length > 0)
    notes.push(`${result.missingPlaylists.length} saved playlist(s) not found on Deezer`);
  if ((result.missingAlbums ?? []).length > 0)
    notes.push(`${result.missingAlbums.length} saved album(s) not found on Deezer`);
  if (result.unresolvedArtists.length > 0)
    notes.push(`no Deezer match for ${result.unresolvedArtists.join(', ')}`);
  return (
    <div className="space-y-2">
      <p className="font-semibold" data-testid="find-result">
        {result.added > 0
          ? `${result.added} new candidate${result.added === 1 ? '' : 's'}`
          : 'No new tracks found'}
      </p>
      {result.added > 0 && result.addedTitles.length > 0 ? (
        <p className="text-sm text-text-muted">
          {result.addedTitles.join('; ')}
          {result.added > result.addedTitles.length ? '; …' : ''}
        </p>
      ) : null}
      {notes.length > 0 ? <p className="text-sm">{notes.join(' · ')}</p> : null}
      {result.malformed.length > 0 ? (
        <Lines title="Lines not understood" lines={result.malformed} />
      ) : null}
      {result.unmatched.length > 0 ? (
        <Lines
          title={`Not found on Deezer (${result.unmatched.length})`}
          lines={result.unmatched}
          open
        />
      ) : null}
    </div>
  );
}

function Lines({ title, lines, open }: { title: string; lines: string[]; open?: boolean }) {
  return (
    <details open={open} data-testid="find-lines">
      <summary className="cursor-pointer">{title}</summary>
      <ul className="mt-1 list-disc pl-6 text-sm">
        {lines.map((l, i) => (
          <li key={`${i}-${l}`}>{l}</li>
        ))}
      </ul>
    </details>
  );
}
