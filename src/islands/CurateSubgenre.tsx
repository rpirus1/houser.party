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
  type CurateSummary,
  type ReorderAction,
} from '../core/curate';
import { readJson } from '../lib/admin/http';
import { DEFAULT_API_BASE, DEFAULT_PAGE_BASE } from '../lib/admin/paths';
import { current as playing, play, toggle, useAtom } from '../lib/audio';
import '../styles/curate.css';
import CurateAddTrack from './CurateAddTrack';
import MoreSheet from './curate/MoreSheet';
import MoveNotice from './curate/MoveNotice';
import RankControls from './curate/RankControls';
import PlayProgress from './curate/PlayProgress';
import Spinner from './curate/Spinner';
import TopTenDivider from './curate/TopTenDivider';
import type { ActResult, ApiError, Snapshot } from './curate/types';
import PlayButton, { PreviewFailure } from './PlayButton';

/** `todo` and `ranked` are the two tabs; `rejected` is the list behind the "Rejected (n)" link. */
type View = 'todo' | 'ranked' | 'rejected';

const VIEW_STATUS = { todo: 'candidate', ranked: 'approved', rejected: 'rejected' } as const;

/** Alt+key shortcuts that change the rank of the selected approved track. */
const RANK_KEYS: Record<string, ReorderAction> = {
  ArrowUp: { type: 'up' },
  ArrowDown: { type: 'down' },
  Home: { type: 'top' },
};

const STEP = 0.05;
/** How long a finger rests on a ranked row before the row starts to drag. */
const LONG_PRESS_MS = 250;
const MIN_CONF = 0.5;
const MAX_CONF = 1;
/** How long the Undo toast stays after a reject. */
const UNDO_MS = 5000;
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

const bigBtn =
  'inline-flex min-h-14 items-center justify-center rounded-lg border-2 px-5 text-lg font-bold disabled:opacity-50';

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
          Your decisions so far are saved.{' '}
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
  /** Reload the track list when this number changes (the admin's Find candidates, P-01d). */
  refreshKey?: number;
}

export default function CurateSubgenre({
  slug,
  apiBase = DEFAULT_API_BASE,
  pageBase = DEFAULT_PAGE_BASE,
  readOnly = false,
  refreshKey = 0,
}: Props) {
  return (
    <CrashGuard>
      <CurateList
        slug={slug}
        apiBase={apiBase}
        pageBase={pageBase}
        readOnly={readOnly}
        refreshKey={refreshKey}
      />
    </CrashGuard>
  );
}

interface DragState {
  id: string;
  overId?: string;
  after?: boolean;
}

function CurateList({
  slug,
  apiBase,
  pageBase,
  readOnly,
  refreshKey,
}: Required<Pick<Props, 'slug' | 'apiBase' | 'pageBase' | 'readOnly' | 'refreshKey'>>) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('todo');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoplay, setAutoplay] = useState(() =>
    typeof localStorage === 'undefined' ? true : localStorage.getItem(AUTOPLAY_KEY) !== '0',
  );
  const [confs, setConfs] = useState<Record<string, number>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** The file changed on disk since the page loaded: every write is refused until a reload. */
  const [stale, setStale] = useState(false);
  const [moved, setMoved] = useState<ActResult['moved'] | null>(null);
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  /** Saves in flight (the queue sends one at a time), and an add or search in progress. */
  const [pending, setPending] = useState(0);
  /** A track is loaded in the global player: the bar shows its progress. */
  const loaded = !!useAtom(playing);
  const [addBusy, setAddBusy] = useState(false);
  const [drag, setDragState] = useState<DragState | null>(null);
  const [switcher, setSwitcher] = useState<{
    open: boolean;
    counts?: Record<string, CurateSummary>;
  }>({ open: false });
  /** Mirror of `drag`, so pointer events never wait for a re-render. */
  const dragRef = useRef<DragState | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const version = useRef('');
  const initialView = useRef(false);

  const setDrag = (d: DragState | null) => {
    dragRef.current = d;
    setDragState(d);
  };

  const tracks = snap?.tracks ?? [];
  const visible = tracks.filter((t) => t.status === VIEW_STATUS[view]);
  const selected = view === 'rejected' ? null : (visible.find((t) => t.id === selectedId) ?? null);
  // Rank = position among the approved tracks (the snapshot lists them first, in rank order).
  const rankedIds = tracks.filter((t) => t.status === 'approved').map((t) => t.id);
  const rankOfId = (id: string) => {
    const i = rankedIds.indexOf(id);
    return i < 0 ? undefined : i + 1;
  };

  /** Live-region text; a repeated message gets an invisible suffix so it is read again. */
  const announce = useCallback((text: string) => {
    setAnnouncement((prev) => (prev === text ? `${text}${ZWSP}` : text));
  }, []);

  const confOf = (t: Track) =>
    confs[t.id] ?? curatorLabel(t.labels, slug)?.confidence ?? DEFAULT_CONFIDENCE;

  // Latest values for the key handler, which is registered once.
  const live = useRef({ visible, selected, confOf, autoplay, view, sheetOpen });
  live.current = { visible, selected, confOf, autoplay, view, sheetOpen };

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let cancelled = false;
    fetch(`${apiBase}/${slug}`)
      .then(async (r) => {
        const body = await readJson<Snapshot & { error?: string }>(r);
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        if (cancelled) return;
        version.current = body.version;
        setSnap(body);
        if (!initialView.current) {
          initialView.current = true;
          const hasTodo = body.tracks.some((t) => t.status === 'candidate');
          const first = body.tracks.find((t) => t.status === (hasTodo ? 'candidate' : 'approved'));
          setView(hasTodo ? 'todo' : 'ranked');
          setSelectedId(first?.id ?? null);
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [apiBase, slug, refreshKey]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  // Keep the selection on a visible row (a tab change or a decided track can hide it).
  useEffect(() => {
    if (!snap || view === 'rejected' || selected || visible.length === 0) return;
    setSelectedId(visible[0]?.id ?? null);
  }, [snap, view, selected, visible]);

  // Keep the focused row in view (the list re-sorts under the thumb).
  useEffect(() => {
    if (!selectedId) return;
    document
      .querySelector(`[data-testid="track-row"][data-track-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedId, snap, view]);

  // The sheet belongs to one track: close it when another gets the focus.
  useEffect(() => setSheetOpen(false), [selectedId, view]);

  // ------------------------------------------------------------- actions
  const send = useCallback(
    (id: string, action: CurateAction): Promise<ActResult | null> => {
      // One request at a time, in key-press order: the server file is the source of truth. Each
      // answer carries the file's new version, which the next request sends back.
      setPending((n) => n + 1);
      const run = queue.current.then(async (): Promise<ActResult | null> => {
        try {
          const r = await fetch(`${apiBase}/${slug}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, version: version.current || undefined }),
          });
          const body = await readJson<ActResult & ApiError>(r);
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
        } finally {
          setPending((n) => n - 1);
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

  /** The next row after a decided one (the one before it at the end of the list) comes up. */
  const advanceFrom = useCallback(
    (t: Track) => {
      const { visible: rows, view: v } = live.current;
      const i = rows.findIndex((r) => r.id === t.id);
      const next = rows[i + 1] ?? rows[i - 1];
      if (next) select(next, v === 'todo');
    },
    [select],
  );

  const showUndo = useCallback((t: Track) => {
    clearTimeout(undoTimer.current);
    setUndo({ id: t.id, title: t.title });
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  }, []);

  const decide = useCallback(
    (t: Track, action: CurateAction) => {
      setMoved(null);
      void send(t.id, action).then((res) => {
        if (!res) return;
        if (action.type === 'reject') showUndo(t);
        if (res.moved) setMoved(res.moved);
        else if (action.type === 'approve' && t.status !== 'approved' && res.rank !== undefined) {
          announce(`Approved as #${res.rank}: ${t.title}`);
        }
      });
      if (action.type === 'approve' || action.type === 'reject' || action.type === 'move') {
        advanceFrom(t);
      }
    },
    [send, advanceFrom, announce, showUndo],
  );

  const approve = useCallback(
    (t: Track) =>
      decide(t, { type: 'approve', confidence: clampConfidence(live.current.confOf(t)) }),
    [decide],
  );

  /** Undo of the last reject: the track returns to To hear, in its old place in the file. */
  const undoReject = useCallback(() => {
    if (!undo) return;
    const id = undo.id;
    clearTimeout(undoTimer.current);
    setUndo(null);
    void send(id, { type: 'reset' }).then((res) => {
      if (!res) return;
      setView('todo');
      setSelectedId(id);
      announce('Reject undone');
    });
  }, [undo, send, announce]);

  const stepConf = useCallback((t: Track, delta: number) => {
    const next = clampConfidence(live.current.confOf(t) + delta);
    setConfs((c) => ({ ...c, [t.id]: next }));
  }, []);

  // ----------------------------------------------------------------- keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const { visible: rows, selected: sel, sheetOpen: sheet } = live.current;
      if (sheet) {
        // The sheet has its own keys (Escape in a field, Tab); Escape elsewhere closes it.
        if (e.key === 'Escape' && !isTyping(e.target)) {
          e.preventDefault();
          setSheetOpen(false);
        }
        return;
      }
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
      const row = () => sel && document.querySelector(`[data-track-id="${CSS.escape(sel.id)}"]`);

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
          if (sel?.status === 'candidate') approve(sel);
          return handled();
        case 'r':
          if (readOnly) return;
          if (sel?.status === 'candidate') decide(sel, { type: 'reject' });
          return handled();
        case 'u':
          if (readOnly) return;
          if (sel?.status === 'approved') decide(sel, { type: 'reset' });
          else if (undo) undoReject();
          return handled();
        case '[':
        case ']':
          if (readOnly) return;
          if (sel?.status === 'candidate') stepConf(sel, key === ']' ? STEP : -STEP);
          return handled();
        case 'n':
        case 'm': {
          if (readOnly) return;
          if (!row()) return handled();
          setSheetOpen(true);
          // The fields exist once the sheet is open: focus the wanted one on the next tick.
          setTimeout(
            () =>
              document
                .querySelector<HTMLElement>(
                  key === 'n' ? '[data-field="notes"]' : '[data-field="belongs"]',
                )
                ?.focus(),
            0,
          );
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
  }, [select, playTrack, approve, decide, rank, announce, readOnly, stepConf, undo, undoReject]);

  // ------------------------------------------------------------ row drag
  // A ranked row is dragged by pressing on it, with pointer events. A mouse starts after a few
  // pixels of movement; touch (and pen) after a short press, so a swipe still scrolls the page.
  const press = useRef<{
    id: string;
    el: HTMLElement;
    pointerId: number;
    x: number;
    y: number;
    touch: boolean;
    started: boolean;
    timer?: ReturnType<typeof setTimeout>;
  } | null>(null);
  /** A drag ended on the title button: the click that follows must not select the row. */
  const swallowClick = useRef(false);
  const noScroll = useRef((e: TouchEvent) => e.cancelable && e.preventDefault());

  const startDrag = () => {
    const p = press.current;
    if (!p || p.started) return;
    p.started = true;
    try {
      p.el.setPointerCapture(p.pointerId);
    } catch {
      // A pointer the browser no longer knows (it ended already): the drag still follows the events.
    }
    // Once the drag has started the page must not scroll under the finger.
    window.addEventListener('touchmove', noScroll.current, { passive: false });
    navigator.vibrate?.(10);
    setDrag({ id: p.id });
  };
  const endPress = () => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    window.removeEventListener('touchmove', noScroll.current);
    if (p.el.hasPointerCapture(p.pointerId)) p.el.releasePointerCapture(p.pointerId);
    press.current = null;
  };
  const pressDown = (e: React.PointerEvent<HTMLElement>, t: Track) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (pending > 0 || (e.target as HTMLElement).closest('[data-no-drag], input, select')) return;
    endPress();
    const touch = e.pointerType !== 'mouse';
    press.current = {
      id: t.id,
      el: e.currentTarget,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      touch,
      started: false,
      timer: touch ? setTimeout(startDrag, LONG_PRESS_MS) : undefined,
    };
  };
  const pressMove = (e: React.PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p) return;
    if (!p.started) {
      const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      // A touch that moves before the press is long enough is a scroll: let it.
      if (p.touch && moved > 10) endPress();
      else if (!p.touch && moved > 6) startDrag();
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    // Near the top or bottom edge the page scrolls, so a long list can be dragged through.
    if (e.clientY < 90) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 170) window.scrollBy(0, 14);
    const over = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('li[data-testid="track-row"]');
    const overId = over?.dataset.rank ? over.dataset.trackId : undefined;
    if (!over || !overId) {
      if (d.overId) setDrag({ id: d.id });
      return;
    }
    const box = over.getBoundingClientRect();
    const after = e.clientY > box.top + box.height / 2;
    if (d.overId !== overId || d.after !== after) setDrag({ id: d.id, overId, after });
  };
  const pressEnd = (commit: boolean) => {
    const p = press.current;
    const d = dragRef.current;
    const started = !!p?.started;
    endPress();
    if (!started || !d) return;
    swallowClick.current = true;
    setTimeout(() => (swallowClick.current = false), 0);
    setDrag(null);
    if (!commit || !d.overId || d.after === undefined) return;
    const toRank = dropRank(rankedIds, d.id, d.overId, d.after);
    const dragged = tracks.find((x) => x.id === d.id);
    if (toRank !== undefined && dragged) {
      setSelectedId(dragged.id);
      rank(dragged, { type: 'reorder', toRank });
    }
  };

  // ------------------------------------------------- the subgenre switcher
  const toggleSwitcher = () => {
    const open = !switcher.open;
    setSwitcher((s) => ({ ...s, open }));
    if (open && !switcher.counts) {
      fetch(apiBase)
        .then((r) => readJson<{ subgenres?: { slug: string; summary: CurateSummary }[] }>(r))
        .then((body) => {
          const counts: Record<string, CurateSummary> = {};
          for (const s of body.subgenres ?? []) counts[s.slug] = s.summary;
          setSwitcher((s) => ({ ...s, counts }));
        })
        .catch(() => undefined);
    }
  };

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
  const todoCount = tracks.filter((t) => t.status === 'candidate').length;
  const rejectedCount = tracks.filter((t) => t.status === 'rejected').length;
  const showBar = !readOnly && selected && view !== 'rejected';
  const saving = pending > 0 || addBusy;
  const hasToast = !readOnly && (error || moved || undo || saving);

  const tabs: { value: Exclude<View, 'rejected'>; label: string }[] = [
    { value: 'todo', label: `To hear (${todoCount})` },
    { value: 'ranked', label: `Ranked (${rankedIds.length})` },
  ];

  const renderRow = (t: Track) => {
    const isSel = t.id === selectedId && view !== 'rejected';
    const pid = previewId(t);
    const eligible = isGameEligible(t, slug);
    const rankNo = rankOfId(t.id);
    const ranked = !readOnly && view === 'ranked' && rankNo !== undefined;
    const isOver = drag?.overId === t.id && drag.id !== t.id;
    const dropShadow = isOver
      ? drag.after
        ? '0 4px 0 0 var(--color-accent)'
        : '0 -4px 0 0 var(--color-accent)'
      : undefined;
    return (
      <li
        key={t.id}
        data-testid="track-row"
        data-track-id={t.id}
        data-status={t.status}
        data-rank={rankNo}
        aria-current={isSel ? 'true' : undefined}
        className={`scroll-mt-4 scroll-mb-44 min-w-0 max-w-full rounded-xl border-2 p-3 [overflow-wrap:anywhere] ${ranked ? 'curate-draggable' : ''} ${
          isSel ? 'border-accent bg-surface-raised' : 'border-border'
        } ${drag?.id === t.id ? 'opacity-40' : ''}`}
        style={dropShadow ? { boxShadow: dropShadow } : undefined}
        {...(ranked
          ? {
              onPointerDown: (e: React.PointerEvent<HTMLElement>) => pressDown(e, t),
              onPointerMove: pressMove,
              onPointerUp: () => pressEnd(true),
              onPointerCancel: () => pressEnd(false),
              onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
              onClickCapture: (e: React.MouseEvent) => {
                if (!swallowClick.current) return;
                e.preventDefault();
                e.stopPropagation();
              },
            }
          : {})}
      >
        <div className="flex items-center gap-2">
          {rankNo !== undefined ? (
            <span
              data-testid="rank"
              className="min-w-11 rounded-md border-2 border-text-muted px-2 py-1 text-center font-bold tabular-nums"
              aria-label={`Rank ${rankNo}${rankNo <= PUBLISHED_COUNT ? ', published on the page' : ', game only'}`}
            >
              #{rankNo}
            </span>
          ) : null}
          {pid ? (
            <span data-no-drag>
              <PlayButton
                trackId={pid}
                title={t.title}
                artist={t.artist_display}
                inlineError={false}
                className={isSel ? 'size-14 min-h-14 min-w-14' : 'size-12 min-h-12 min-w-12'}
              />
            </span>
          ) : (
            <span className="text-sm text-text-muted">No preview id</span>
          )}
          <button
            type="button"
            className="min-h-12 min-w-0 flex-1 text-left"
            onClick={(e) => {
              if (view === 'rejected') return;
              select(t, true);
              e.currentTarget.blur();
            }}
          >
            <span className="line-clamp-2 [overflow-wrap:anywhere] font-semibold">{t.title}</span>
            <span className="line-clamp-2 [overflow-wrap:anywhere] text-sm text-text-muted">
              {t.artist_display}
            </span>
          </button>
        </div>

        {pid ? <PreviewFailure trackId={pid} className="mt-1" /> : null}

        {view === 'ranked' && t.status === 'approved' && !eligible ? (
          <p className="mt-1 text-sm font-semibold" data-testid="status">
            Not game-eligible
          </p>
        ) : null}

        {view === 'rejected' && !readOnly ? (
          <div className="mt-2">
            <button
              type="button"
              className={`${bigBtn} w-full border-text-muted hover:bg-surface-raised`}
              disabled={saving}
              onClick={() => decide(t, { type: 'reset' })}
            >
              Restore to To hear
            </button>
          </div>
        ) : null}

        {t.notes ? <p className="mt-2 text-sm text-text-muted">Notes: {t.notes}</p> : null}
      </li>
    );
  };

  const rows = visible.flatMap((t) => {
    const rankNo = rankOfId(t.id);
    return view === 'ranked' && rankNo === PUBLISHED_COUNT
      ? [renderRow(t), <TopTenDivider key="top-ten-divider" />]
      : [renderRow(t)];
  });

  return (
    <div data-curate-screen aria-busy={saving} className="min-w-0 max-w-full pb-44">
      <header>
        <p className="text-sm">
          <a href={pageBase} className="inline-flex min-h-12 items-center">
            ← All subgenres
          </a>
        </p>
        <h1 className="text-2xl font-bold">
          <button
            type="button"
            aria-expanded={switcher.open}
            aria-controls="curate-switcher"
            data-testid="switcher-button"
            className="inline-flex min-h-12 items-center gap-2 text-left"
            onClick={toggleSwitcher}
          >
            {snap.name}
            <span aria-hidden="true" className="text-lg">
              {switcher.open ? '▴' : '▾'}
            </span>
            <span className="sr-only">: switch subgenre</span>
          </button>
        </h1>
        {switcher.open ? (
          <nav
            id="curate-switcher"
            aria-label="Subgenres"
            data-testid="switcher"
            className="mt-1 rounded-xl border-2 border-border bg-surface-raised"
          >
            <ul>
              {snap.subgenres.map((s) => {
                const c = switcher.counts?.[s.slug];
                return (
                  <li key={s.slug} className="border-b border-border last:border-b-0">
                    <a
                      href={`${pageBase}/${s.slug}`}
                      aria-current={s.slug === slug ? 'page' : undefined}
                      className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 no-underline"
                    >
                      <span className={s.slug === slug ? 'font-bold' : 'font-semibold'}>
                        {s.name}
                      </span>
                      {c ? (
                        <span className="text-sm text-text-muted tabular-nums">
                          {c.approved}/{c.target} approved · {c.candidate} to hear
                        </span>
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
        <p data-testid="curate-progress" aria-live="polite" className="font-semibold">
          <span data-testid="curate-approved">
            Approved {summary.approved}/{summary.target}
          </span>
          {' · '}
          <span data-testid="curate-eligible">Game-eligible {summary.eligible}</span>
        </p>
        {approvedNotEligible > 0 ? (
          <p className="text-sm text-text-muted">
            {approvedNotEligible} approved track{approvedNotEligible === 1 ? ' is' : 's are'} not
            game-eligible (D17: curator confidence ≥ 0.8 and no conflicting curator label).
          </p>
        ) : null}
        <label className="mt-1 flex min-h-12 items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            role="switch"
            className="size-6"
            checked={autoplay}
            onChange={(e) => {
              setAutoplay(e.currentTarget.checked);
              localStorage.setItem(AUTOPLAY_KEY, e.currentTarget.checked ? '1' : '0');
              e.currentTarget.blur();
            }}
          />
          Auto-play next
        </label>
        <details className="text-sm text-text-muted">
          <summary className="min-h-12 cursor-pointer py-3">Keyboard shortcuts</summary>
          {readOnly ? (
            <p>
              View only: <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>Space</kbd> play.
            </p>
          ) : (
            <p>
              <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>Space</kbd> play · <kbd>A</kbd> approve ·{' '}
              <kbd>R</kbd> reject · <kbd>U</kbd> undo · <kbd>[</kbd>/<kbd>]</kbd> confidence ·{' '}
              <kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> rank up/down · <kbd>Alt</kbd>+<kbd>Home</kbd>{' '}
              rank #1 · <kbd>N</kbd> note · <kbd>M</kbd> belongs to · <kbd>/</kbd> add a track ·{' '}
              <kbd>Esc</kbd> leave field
            </p>
          )}
        </details>
        <p className="sr-only" role="status" aria-live="polite" data-testid="curate-saving-live">
          {saving ? 'Saving…' : ''}
        </p>
        <p
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="curate-live"
        >
          {announcement}
        </p>
        {readOnly && error ? (
          <p role="alert" data-testid="curate-error" className="mt-2 text-danger">
            {error}
          </p>
        ) : null}
      </header>

      {readOnly ? null : (
        <CurateAddTrack
          apiBase={apiBase}
          slug={slug}
          open={addOpen}
          onOpenChange={setAddOpen}
          onBusyChange={setAddBusy}
          onAdded={(snapshot, trackId) => {
            version.current = (snapshot as Snapshot).version;
            setSnap(snapshot as Snapshot);
            setView('todo');
            setSelectedId(trackId);
          }}
        />
      )}

      {view === 'rejected' ? (
        <section aria-label="Rejected tracks" className="mt-4">
          <p className="flex items-center justify-between gap-3">
            <button
              type="button"
              className="inline-flex min-h-12 items-center font-semibold underline"
              onClick={() => setView('todo')}
            >
              ← Back to To hear
            </button>
            <span className="font-semibold" data-testid="rejected-count">
              Rejected ({rejectedCount})
            </span>
          </p>
          {rows.length === 0 ? (
            <p className="mt-4 text-text-muted">No rejected tracks.</p>
          ) : (
            <ol className="mt-2 space-y-2">{rows}</ol>
          )}
        </section>
      ) : (
        <>
          <div role="tablist" aria-label="Tracks" className="mt-4 grid grid-cols-2 gap-2">
            {tabs.map((tab) => (
              <button
                key={tab.value}
                id={`curate-tab-${tab.value}`}
                type="button"
                role="tab"
                aria-selected={view === tab.value}
                aria-controls="curate-panel"
                tabIndex={view === tab.value ? 0 : -1}
                className={`min-h-12 rounded-lg border-2 px-3 font-bold ${
                  view === tab.value
                    ? 'border-accent bg-accent text-on-accent'
                    : 'border-text-muted hover:bg-surface-raised'
                }`}
                onClick={() => setView(tab.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  const next = tab.value === 'todo' ? 'ranked' : 'todo';
                  setView(next);
                  document.getElementById(`curate-tab-${next}`)?.focus();
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div
            id="curate-panel"
            role="tabpanel"
            aria-labelledby={`curate-tab-${view}`}
            className="mt-3"
          >
            {rows.length === 0 ? (
              <p className="text-text-muted">
                {view === 'todo'
                  ? 'All heard: nothing left to decide here.'
                  : 'Nothing approved yet. Approve tracks in To hear and they land here.'}
              </p>
            ) : (
              <ol className="space-y-2">{rows}</ol>
            )}
            {view === 'todo' && rejectedCount > 0 ? (
              <p className="mt-4 text-center">
                <button
                  type="button"
                  data-testid="rejected-link"
                  className="inline-flex min-h-12 items-center px-3 text-sm underline"
                  onClick={() => setView('rejected')}
                >
                  Rejected ({rejectedCount})
                </button>
              </p>
            ) : null}
          </div>
        </>
      )}

      {showBar || hasToast || loaded ? (
        <div className="curate-bar" data-curate-bar>
          <PlayProgress />
          {saving ? (
            <p aria-hidden="true" className="px-1">
              <Spinner label="Saving…" />
            </p>
          ) : null}
          {error ? (
            <p role="alert" data-testid="curate-error" className="font-semibold text-danger">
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
          {undo ? (
            <p
              role="status"
              data-testid="undo-toast"
              className="flex items-center justify-between gap-3 rounded-lg border-2 border-border px-3 font-semibold"
            >
              <span className="min-w-0 truncate">Rejected: {undo.title}</span>
              <button
                type="button"
                className="inline-flex min-h-12 items-center px-3 font-bold underline disabled:opacity-50"
                disabled={saving}
                onClick={undoReject}
              >
                Undo
              </button>
            </p>
          ) : null}
          {showBar && selected ? (
            <div className="curate-bar__inner">
              {selected.status === 'candidate' ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    className={`${bigBtn} flex-1 border-text-muted hover:bg-surface-raised`}
                    onClick={(e) => {
                      decide(selected, { type: 'reject' });
                      e.currentTarget.blur();
                    }}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    data-more-button
                    className={`${bigBtn} border-text-muted hover:bg-surface-raised`}
                    onClick={() => setSheetOpen(true)}
                  >
                    More
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    className={`${bigBtn} flex-1 border-accent bg-accent text-on-accent hover:bg-accent-hover`}
                    onClick={(e) => {
                      approve(selected);
                      e.currentTarget.blur();
                    }}
                  >
                    Approve
                  </button>
                </>
              ) : (
                <>
                  {rankOfId(selected.id) !== undefined ? (
                    <RankControls
                      title={selected.title}
                      rank={rankOfId(selected.id) as number}
                      count={rankedIds.length}
                      busy={saving}
                      onMove={(action) => rank(selected, action)}
                    />
                  ) : null}
                  <button
                    type="button"
                    data-more-button
                    className={`${bigBtn} ml-auto !px-3 border-text-muted hover:bg-surface-raised`}
                    onClick={() => setSheetOpen(true)}
                  >
                    More
                  </button>
                </>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {sheetOpen && selected && !readOnly ? (
        <MoreSheet
          track={selected}
          confidence={confOf(selected)}
          min={MIN_CONF}
          max={MAX_CONF}
          step={STEP}
          others={others}
          onStep={selected.status === 'candidate' ? (d) => stepConf(selected, d) : null}
          busy={saving}
          onNote={(notes) => void send(selected.id, { type: 'note', notes })}
          onMove={(to) => decide(selected, { type: 'move', to })}
          onReset={
            selected.status === 'approved' ? () => decide(selected, { type: 'reset' }) : null
          }
          onClose={() => {
            setSheetOpen(false);
            setTimeout(() => document.querySelector<HTMLElement>('[data-more-button]')?.focus(), 0);
          }}
        />
      ) : null}
    </div>
  );
}
