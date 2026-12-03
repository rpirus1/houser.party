import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Track } from '../core/content-schema';
import {
  DEFAULT_CONFIDENCE,
  PUBLISHED_COUNT,
  clampConfidence,
  curatorLabel,
  dropRank,
  isGameEligible,
  type CurateAction,
  type ReorderAction,
} from '../core/curate';
import { DEFAULT_API_BASE, DEFAULT_PAGE_BASE } from '../lib/admin/paths';
import { current as playing, play, toggle } from '../lib/audio';
import CurateAddTrack from './CurateAddTrack';
import MoveNotice from './curate/MoveNotice';
import RankControls from './curate/RankControls';
import TopTenDivider from './curate/TopTenDivider';
import type { ActResult, ApiError, Snapshot } from './curate/types';
import PlayButton from './PlayButton';

type Filter = 'all' | 'todo' | 'ranked' | 'rejected';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'todo', label: 'To hear' },
  { value: 'ranked', label: 'Approved (ranked)' },
  { value: 'rejected', label: 'Rejected' },
];
const matches = (t: Track, f: Filter) =>
  f === 'all' ||
  (f === 'todo' && t.status === 'candidate') ||
  (f === 'ranked' && t.status === 'approved') ||
  (f === 'rejected' && t.status === 'rejected');

/** Alt+key shortcuts that change the rank of the selected approved track. */
const RANK_KEYS: Record<string, ReorderAction> = {
  ArrowUp: { type: 'up' },
  ArrowDown: { type: 'down' },
  Home: { type: 'top' },
};

const STATUS_LABEL = { candidate: 'To hear', approved: 'Approved', rejected: 'Rejected' } as const;
const STEP = 0.05;
/** Appended to a repeated announcement so the live region reads it again. */
const ZWSP = String.fromCharCode(0x200b);
const AUTOPLAY_KEY = 'houser-curate-autoplay';

/** Preview key for the audio controller: Deezer first, iTunes as the fallback. */
export function previewId(t: Track): string | null {
  const dz = t.providers.deezer_id;
  const it = t.providers.itunes_id;
  if (dz && it) return `dz:${dz}|it:${it}`;
  if (dz) return `dz:${dz}`;
  if (it) return `it:${it}`;
  return null;
}

const btn =
  'inline-flex min-h-11 items-center rounded-md border border-text-muted px-4 py-2 font-semibold hover:bg-surface-raised';

/** Whether a drag event is over the lower half of the row it is on (drop after, not before). */
function isLowerHalf(e: React.DragEvent<HTMLElement>): boolean {
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientY > box.top + box.height / 2;
}

/** True when a key press belongs to a text field, menu or button that handles it itself. */
function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return type !== 'range' && type !== 'checkbox';
  }
  return false;
}
const takesSpace = (el: EventTarget | null) =>
  el instanceof HTMLElement && ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);

/** Shows the error instead of a blank page if the list ever throws while rendering. */
class CrashGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="text-danger">
        <p className="font-semibold">The curation list crashed: {this.state.error.message}</p>
        <p className="mt-2">
          Your decisions so far are saved in the YAML.{' '}
          <button type="button" className="underline" onClick={() => location.reload()}>
            Reload the page
          </button>
        </p>
      </div>
    );
  }
}

interface Props {
  slug: string;
  /** Where the data comes from and goes to; see `src/lib/admin/paths.ts` for the default. */
  apiBase?: string;
  /** Where the subgenre pages live, for the links. */
  pageBase?: string;
  /** Hides every control that changes something: browse and play only (P-01a). */
  readOnly?: boolean;
}

export default function CurateSubgenre({
  slug,
  apiBase = DEFAULT_API_BASE,
  pageBase = DEFAULT_PAGE_BASE,
  readOnly = false,
}: Props) {
  return (
    <CrashGuard>
      <CurateList slug={slug} apiBase={apiBase} pageBase={pageBase} readOnly={readOnly} />
    </CrashGuard>
  );
}

function CurateList({
  slug,
  apiBase,
  pageBase,
  readOnly,
}: Required<Pick<Props, 'slug' | 'apiBase' | 'pageBase' | 'readOnly'>>) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoplay, setAutoplay] = useState(() =>
    typeof localStorage === 'undefined' ? true : localStorage.getItem(AUTOPLAY_KEY) !== '0',
  );
  const [confs, setConfs] = useState<Record<string, number>>({});
  const [addOpen, setAddOpen] = useState(false);
  /** The file changed on disk since the page loaded: every write is refused until a reload. */
  const [stale, setStale] = useState(false);
  const [moved, setMoved] = useState<ActResult['moved'] | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [drag, setDrag] = useState<{ id: string; overId?: string; after?: boolean } | null>(null);
  /** Id of the row being dragged; a ref so drag events never wait for a re-render. */
  const dragging = useRef<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const version = useRef('');

  const tracks = snap?.tracks ?? [];
  const visible = tracks.filter((t) => matches(t, filter));
  const selected = visible.find((t) => t.id === selectedId) ?? null;
  // Rank = position among the approved tracks (the snapshot lists them first, in rank order).
  const rankedIds = tracks.filter((t) => t.status === 'approved').map((t) => t.id);
  const rankOfId = (id: string) => {
    const i = rankedIds.indexOf(id);
    return i < 0 ? undefined : i + 1;
  };
  const showRanks = filter === 'all' || filter === 'ranked';

  /** Live-region text; a repeated message gets an invisible suffix so it is read again. */
  const announce = useCallback((text: string) => {
    setAnnouncement((prev) => (prev === text ? `${text}${ZWSP}` : text));
  }, []);

  const confOf = (t: Track) =>
    confs[t.id] ?? curatorLabel(t.labels, slug)?.confidence ?? DEFAULT_CONFIDENCE;

  // Latest values for the key handler, which is registered once.
  const live = useRef({ visible, selected, confOf, autoplay });
  live.current = { visible, selected, confOf, autoplay };

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let cancelled = false;
    fetch(`${apiBase}/${slug}`)
      .then(async (r) => {
        const body = (await r.json()) as Snapshot & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        if (cancelled) return;
        version.current = body.version;
        setSnap(body);
        setSelectedId(
          (body.tracks.find((t) => t.status === 'candidate') ?? body.tracks[0])?.id ?? null,
        );
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [apiBase, slug]);

  // Keep the changed row in view after a reorder (the list re-sorts under the pointer).
  useEffect(() => {
    if (!snap || !selectedId) return;
    document
      .querySelector(`[data-track-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [snap, selectedId]);

  // Keep the selection on a visible row (a filter change or a moved track can hide it).
  useEffect(() => {
    if (!snap || selected || visible.length === 0) return;
    setSelectedId(visible[0]?.id ?? null);
  }, [snap, selected, visible]);

  useEffect(() => {
    if (!selectedId) return;
    document
      .querySelector(`[data-track-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  // ------------------------------------------------------------- actions
  const send = useCallback(
    (id: string, action: CurateAction): Promise<ActResult | null> => {
      // One request at a time, in key-press order: the server file is the source of truth. Each
      // answer carries the file's new version, which the next request sends back.
      const run = queue.current.then(async (): Promise<ActResult | null> => {
        try {
          const r = await fetch(`${apiBase}/${slug}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, version: version.current || undefined }),
          });
          const body = (await r.json()) as ActResult & ApiError;
          if (!r.ok) {
            if (body.code === 'stale') setStale(true);
            throw new Error(body.error ?? `HTTP ${r.status}`);
          }
          version.current = body.version;
          setSnap(body);
          setError(null);
          return body;
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
          return null;
        }
      });
      queue.current = run;
      return run;
    },
    [apiBase, slug],
  );

  /** A rank change of one approved track; announces where it ended up. */
  const rank = useCallback(
    (t: Track, action: ReorderAction) => {
      void send(t.id, action).then((res) => {
        if (!res || res.rank === undefined) return;
        announce(
          res.fromRank === res.rank
            ? `Already #${res.rank}: ${t.title}`
            : `Moved to #${res.rank}: ${t.title}`,
        );
      });
    },
    [send, announce],
  );

  const playTrack = useCallback((t: Track, toggleIfCurrent: boolean) => {
    const id = previewId(t);
    if (!id) return;
    if (toggleIfCurrent && playing.get()?.id === id) toggle();
    else void play({ id, title: t.title, artist: t.artist_display });
  }, []);

  const select = useCallback(
    (t: Track, startPlaying: boolean) => {
      setSelectedId(t.id);
      if (startPlaying && live.current.autoplay) playTrack(t, false);
    },
    [playTrack],
  );

  /** Next row after the current one that still needs a decision; the current row if none. */
  const advanceFrom = useCallback(
    (t: Track) => {
      const rows = live.current.visible;
      const i = rows.findIndex((r) => r.id === t.id);
      const next = rows.slice(i + 1).find((r) => r.status === 'candidate');
      if (next) select(next, true);
    },
    [select],
  );

  const decide = useCallback(
    (t: Track, action: CurateAction) => {
      setMoved(null);
      void send(t.id, action).then((res) => {
        if (!res) return;
        if (res.moved) setMoved(res.moved);
        else if (action.type === 'approve' && t.status !== 'approved' && res.rank !== undefined) {
          announce(`Approved as #${res.rank}: ${t.title}`);
        }
      });
      if (action.type === 'approve' || action.type === 'reject' || action.type === 'move') {
        advanceFrom(t);
      }
    },
    [send, advanceFrom, announce],
  );

  const approve = useCallback(
    (t: Track) =>
      decide(t, { type: 'approve', confidence: clampConfidence(live.current.confOf(t)) }),
    [decide],
  );

  // ----------------------------------------------------------------- keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const { visible: rows, selected: sel } = live.current;
      const el = e.target;

      // Alt+↑ / Alt+↓ move the selected approved track one place, Alt+Home to #1.
      if (e.altKey) {
        if (readOnly) return;
        const action = e.shiftKey ? undefined : RANK_KEYS[e.key];
        if (!action || isTyping(el)) return;
        e.preventDefault();
        e.stopPropagation();
        if (sel?.status === 'approved') rank(sel, action);
        else announce('Only approved tracks have a rank');
        return;
      }

      if (e.key === 'Escape' && el instanceof HTMLElement && isTyping(el)) {
        el.blur();
        return;
      }
      if (isTyping(el)) return;

      const i = sel ? rows.findIndex((r) => r.id === sel.id) : -1;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const handled = () => {
        e.preventDefault();
        e.stopPropagation();
      };

      switch (key) {
        case 'j': {
          const next = rows[Math.min(rows.length - 1, i + 1)];
          if (next) select(next, true);
          return handled();
        }
        case 'k': {
          const prev = rows[Math.max(0, i - 1)];
          if (prev) select(prev, true);
          return handled();
        }
        case ' ':
          // Space is ours, but a focused button/field keeps its own use of it.
          if (takesSpace(el) || !sel) return;
          playTrack(sel, true);
          return handled();
        case 'a':
          if (readOnly) return;
          if (sel) approve(sel);
          return handled();
        case 'r':
          if (readOnly) return;
          if (sel) decide(sel, { type: 'reject' });
          return handled();
        case 'u':
          if (readOnly) return;
          if (sel) decide(sel, { type: 'reset' });
          return handled();
        case '[':
        case ']':
          if (readOnly) return;
          if (sel) {
            const next = clampConfidence(live.current.confOf(sel) + (key === ']' ? STEP : -STEP));
            setConfs((c) => ({ ...c, [sel.id]: next }));
          }
          return handled();
        case 'n':
        case 'm': {
          if (readOnly) return;
          const row = sel && document.querySelector(`[data-track-id="${CSS.escape(sel.id)}"]`);
          const field = row?.querySelector<HTMLElement>(
            key === 'n' ? '[data-field="notes"]' : '[data-field="belongs"]',
          );
          field?.focus();
          return handled();
        }
        case '/':
          if (readOnly) return;
          setAddOpen(true);
          // The field exists once the panel is open: focus it on the next tick.
          setTimeout(() => document.getElementById('curate-add-input')?.focus(), 0);
          return handled();
      }
    };
    // Capture phase: runs before the audio controller's own Space handler, which skips keys
    // that are already handled.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [select, playTrack, approve, decide, rank, announce, readOnly]);

  // --------------------------------------------------------------- render
  if (error && !snap) {
    return (
      <div role="alert" className="text-danger">
        <p>
          Could not load {slug}: {error}
        </p>
        <p className="mt-2">
          <a href={pageBase}>Back to the list</a>
        </p>
      </div>
    );
  }
  if (!snap) return <p className="text-text-muted">Loading…</p>;

  const { summary } = snap;
  const others = snap.subgenres.filter((s) => s.slug !== slug);
  const approvedNotEligible = tracks.filter(
    (t) => t.status === 'approved' && !isGameEligible(t, slug),
  ).length;

  return (
    <div>
      <div className="sticky top-0 z-30 -mx-4 border-b border-border bg-surface px-4 pb-3 pt-2">
        <p className="text-sm">
          <a href={pageBase}>← All subgenres</a>
        </p>
        <h1 className="mt-1 text-2xl font-bold">{snap.name}</h1>
        <p data-testid="curate-progress" aria-live="polite" className="mt-1 font-semibold">
          <span data-testid="curate-approved">
            Approved {summary.approved}/{summary.target}
          </span>
          {' · '}
          <span data-testid="curate-eligible">Game-eligible {summary.eligible}</span>
          {' · '}
          {summary.candidate} to hear · {summary.rejected} rejected
        </p>
        {approvedNotEligible > 0 ? (
          <p className="text-sm text-text-muted">
            {approvedNotEligible} approved track{approvedNotEligible === 1 ? ' is' : 's are'} not
            game-eligible (D17: curator confidence ≥ 0.8 and no conflicting curator label).
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-sm">
            Show
            <select
              className="min-h-11 rounded-md border border-text-muted bg-surface px-2"
              value={filter}
              onChange={(e) => {
                setFilter(e.currentTarget.value as Filter);
                e.currentTarget.blur();
              }}
            >
              {FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autoplay}
              onChange={(e) => {
                setAutoplay(e.currentTarget.checked);
                localStorage.setItem(AUTOPLAY_KEY, e.currentTarget.checked ? '1' : '0');
                e.currentTarget.blur();
              }}
            />
            Auto-play on move
          </label>
          {readOnly ? (
            <p className="text-sm text-text-muted">
              View only: <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>Space</kbd> play. Saving changes
              comes next.
            </p>
          ) : (
            <p className="text-sm text-text-muted">
              <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>Space</kbd> play · <kbd>A</kbd> approve ·{' '}
              <kbd>R</kbd> reject · <kbd>U</kbd> undo · <kbd>[</kbd>/<kbd>]</kbd> confidence ·{' '}
              <kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> rank up/down · <kbd>Alt</kbd>+<kbd>Home</kbd>{' '}
              rank #1 · <kbd>N</kbd> notes · <kbd>M</kbd> move to subgenre · <kbd>/</kbd> add a
              track · <kbd>Esc</kbd> leave field
            </p>
          )}
        </div>
        {error ? (
          <p role="alert" data-testid="curate-error" className="mt-2 text-danger">
            {error}
            {stale ? (
              <>
                {' '}
                <button
                  type="button"
                  className="font-semibold underline"
                  onClick={() => location.reload()}
                >
                  Reload the page
                </button>
              </>
            ) : null}
          </p>
        ) : null}
        {moved ? (
          <MoveNotice moved={moved} pageBase={pageBase} onDismiss={() => setMoved(null)} />
        ) : null}
        <p
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="curate-live"
        >
          {announcement}
        </p>
      </div>

      {readOnly ? null : (
        <CurateAddTrack
          apiBase={apiBase}
          slug={slug}
          open={addOpen}
          onOpenChange={setAddOpen}
          onAdded={(snapshot, trackId) => {
            version.current = (snapshot as Snapshot).version;
            setSnap(snapshot as Snapshot);
            setFilter('all');
            setSelectedId(trackId);
          }}
        />
      )}

      {visible.length === 0 ? (
        <p className="mt-6 text-text-muted">Nothing to show for this filter.</p>
      ) : (
        <ol className="mt-4 space-y-2">
          {visible.flatMap((t) => {
            const isSel = t.id === selectedId;
            const pid = previewId(t);
            const eligible = isGameEligible(t, slug);
            const conf = confOf(t);
            const rankNo = rankOfId(t.id);
            const ranked = !readOnly && showRanks && rankNo !== undefined;
            const isOver = drag?.overId === t.id && drag.id !== t.id;
            const dropShadow = isOver
              ? drag.after
                ? '0 4px 0 0 var(--color-accent)'
                : '0 -4px 0 0 var(--color-accent)'
              : undefined;
            const row = (
              <li
                key={t.id}
                data-testid="track-row"
                data-track-id={t.id}
                data-status={t.status}
                data-rank={rankNo}
                aria-current={isSel ? 'true' : undefined}
                className={`scroll-mt-48 scroll-mb-28 rounded-lg border-2 p-3 ${
                  isSel ? 'border-accent bg-surface-raised' : 'border-border'
                } ${t.status === 'candidate' ? '' : 'opacity-80'} ${
                  drag?.id === t.id ? 'opacity-40' : ''
                }`}
                style={dropShadow ? { boxShadow: dropShadow } : undefined}
                // Always attached and driven by a ref: the first dragover can arrive before React
                // has re-rendered after dragstart, and a missed preventDefault cancels the drop.
                onDragOver={(e) => {
                  const dragId = dragging.current;
                  if (!dragId || !ranked) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const after = isLowerHalf(e);
                  setDrag((d) =>
                    d && d.id === dragId && (d.overId !== t.id || d.after !== after)
                      ? { id: dragId, overId: t.id, after }
                      : d,
                  );
                }}
                onDrop={(e) => {
                  const dragId = dragging.current;
                  if (!dragId || !ranked) return;
                  e.preventDefault();
                  dragging.current = null;
                  setDrag(null);
                  const toRank = dropRank(rankedIds, dragId, t.id, isLowerHalf(e));
                  const dragged = tracks.find((x) => x.id === dragId);
                  if (toRank !== undefined && dragged) {
                    setSelectedId(dragged.id);
                    rank(dragged, { type: 'reorder', toRank });
                  }
                }}
              >
                <div className="flex flex-wrap items-center gap-3">
                  {ranked ? (
                    <span
                      draggable
                      data-testid="drag-handle"
                      title="Drag to change the rank (or Alt+↑/↓)"
                      aria-hidden="true"
                      className="cursor-grab select-none px-1 text-xl text-text-muted"
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', t.id);
                        const rowEl = e.currentTarget.closest('li');
                        if (rowEl) e.dataTransfer.setDragImage(rowEl, 16, 16);
                        dragging.current = t.id;
                        setDrag({ id: t.id });
                      }}
                      onDragEnd={() => {
                        dragging.current = null;
                        setDrag(null);
                      }}
                    >
                      ⠿
                    </span>
                  ) : null}
                  {rankNo !== undefined ? (
                    <span
                      data-testid="rank"
                      className="min-w-10 rounded-md border border-text-muted px-2 py-1 text-center font-bold tabular-nums"
                      aria-label={`Rank ${rankNo}${rankNo <= PUBLISHED_COUNT ? ', published on the page' : ', game only'}`}
                    >
                      #{rankNo}
                    </span>
                  ) : null}
                  {pid ? (
                    <PlayButton trackId={pid} title={t.title} artist={t.artist_display} />
                  ) : (
                    <span className="text-sm text-text-muted">No preview id</span>
                  )}
                  <button
                    type="button"
                    className="min-w-0 flex-1 basis-48 text-left"
                    onClick={(e) => {
                      select(t, true);
                      e.currentTarget.blur();
                    }}
                  >
                    <span className="block truncate font-semibold">{t.title}</span>
                    <span className="block truncate text-sm text-text-muted">
                      {t.artist_display}
                    </span>
                  </button>
                  <span className="tabular-nums text-sm" data-testid="bpm">
                    {t.bpm ? `${t.bpm} BPM` : 'BPM unknown'}
                  </span>
                  <span
                    data-testid="status"
                    className="rounded-full border border-text-muted px-3 py-1 text-sm font-semibold"
                  >
                    {t.status === 'approved' ? '✓ ' : t.status === 'rejected' ? '✕ ' : ''}
                    {STATUS_LABEL[t.status]}
                    {t.status === 'approved' && !eligible ? ' · not game-eligible' : ''}
                  </span>
                </div>

                <ul
                  className="mt-2 flex flex-wrap gap-2 text-sm text-text-muted"
                  aria-label="Labels"
                >
                  {t.labels.length === 0 ? <li>No labels yet</li> : null}
                  {t.labels.map((l, i) => (
                    <li key={i} className="rounded border border-border px-2 py-0.5">
                      {l.source}: {l.subgenre} {l.confidence}
                    </li>
                  ))}
                </ul>
                {(!isSel || readOnly) && t.notes ? (
                  <p className="mt-2 text-sm text-text-muted">Notes: {t.notes}</p>
                ) : null}

                {isSel && !readOnly ? (
                  <div className="mt-3 flex flex-wrap items-end gap-x-5 gap-y-3">
                    <label className="flex flex-col gap-1 text-sm">
                      <span>
                        Confidence{' '}
                        <output className="font-semibold tabular-nums">{conf.toFixed(2)}</output>
                      </span>
                      <input
                        type="range"
                        data-field="confidence"
                        min={0.5}
                        max={1}
                        step={STEP}
                        value={Math.min(1, Math.max(0.5, conf))}
                        className="min-h-11 w-44 accent-[var(--color-accent)]"
                        onChange={(e) => {
                          // Read it now: React clears `currentTarget` before a state updater runs.
                          const value = Number(e.currentTarget.value);
                          setConfs((c) => ({ ...c, [t.id]: value }));
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className={btn}
                      onClick={(e) => {
                        approve(t);
                        e.currentTarget.blur();
                      }}
                    >
                      Approve (A)
                    </button>
                    <button
                      type="button"
                      className={btn}
                      onClick={(e) => {
                        decide(t, { type: 'reject' });
                        e.currentTarget.blur();
                      }}
                    >
                      Reject (R)
                    </button>
                    {t.status !== 'candidate' ? (
                      <button
                        type="button"
                        className={btn}
                        onClick={(e) => {
                          decide(t, { type: 'reset' });
                          e.currentTarget.blur();
                        }}
                      >
                        Undo (U)
                      </button>
                    ) : null}
                    {rankNo !== undefined ? (
                      <RankControls
                        title={t.title}
                        rank={rankNo}
                        count={rankedIds.length}
                        onMove={(action) => rank(t, action)}
                      />
                    ) : null}
                    <label className="flex flex-col gap-1 text-sm">
                      Move to another subgenre (M)
                      <select
                        data-field="belongs"
                        className="min-h-11 rounded-md border border-text-muted bg-surface px-2"
                        value=""
                        onChange={(e) => {
                          const to = e.currentTarget.value;
                          e.currentTarget.blur();
                          if (to) decide(t, { type: 'move', to });
                        }}
                      >
                        <option value="">Move to…</option>
                        {others.map((s) => (
                          <option key={s.slug} value={s.slug}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
                      Notes (N)
                      <input
                        key={`${t.id}:${t.notes ?? ''}`}
                        type="text"
                        data-field="notes"
                        defaultValue={t.notes ?? ''}
                        maxLength={500}
                        className="min-h-11 rounded-md border border-text-muted bg-surface px-2"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                          if (e.key === 'Escape') {
                            e.currentTarget.value = t.notes ?? '';
                            e.currentTarget.blur();
                          }
                        }}
                        onBlur={(e) => {
                          if (e.currentTarget.value.trim() !== (t.notes ?? '')) {
                            send(t.id, { type: 'note', notes: e.currentTarget.value });
                          }
                        }}
                      />
                    </label>
                  </div>
                ) : null}
              </li>
            );
            return showRanks && rankNo === PUBLISHED_COUNT
              ? [row, <TopTenDivider key="top-ten-divider" />]
              : [row];
          })}
        </ol>
      )}
    </div>
  );
}
