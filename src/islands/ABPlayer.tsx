import { useEffect, useRef, useState } from 'react';
import { cueSeek, type CueSide, type Side } from '../core/compare';
import { track } from '../lib/analytics';
import {
  current as currentAtom,
  pause,
  play,
  preload,
  prefetch,
  seek,
  state as stateAtom,
  switchTo,
  useAudio,
  type TrackRef,
} from '../lib/audio';
import { keyCommand, sideKey, type KeyLike } from '../lib/audio/keys';

export interface ABSide {
  /** `/api/previews` key (`dz:123`, `it:456` or a pair). */
  previewKey: string;
  title: string;
  artist: string;
  /** The subgenre this side stands for, e.g. "Deep house". */
  name: string;
}

interface Props {
  /** The comparison slug (`a-vs-b`), sent with the `compare_play` event. */
  slug: string;
  a: ABSide | null;
  b: ABSide | null;
}

const fmt = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const LETTER: Record<Side, string> = { a: 'A', b: 'B' };

/** `compare_play` is sent once per page session, however many times the listener switches. */
let playTracked = false;

interface Pending {
  id: string;
  t0: number;
  kind: 'first' | 'switch' | 'resume';
}

/**
 * The A/B player (D15): one transport, two tracks. Switching starts the other track at the same
 * position (the controller keeps both elements loaded, so no refetch) and crossfades where the
 * browser allows it. Keys: `A` / `B` pick a side, Space and ←/→ are the controller's own.
 *
 * Cues rendered by `components/compare/Cues.astro` carry `data-cue-at` and `data-cue-side`;
 * clicks on them are handled here so the cue list itself ships no JS.
 */
export default function ABPlayer({ slug, a, b }: Props) {
  const { current, state, position, duration, attribution, error } = useAudio();
  const [side, setSide] = useState<Side>('a');
  const [announcement, setAnnouncement] = useState('');
  const [metrics, setMetrics] = useState<{ first?: number; switch?: number; switches: number }>({
    switches: 0,
  });
  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const pending = useRef<Pending | null>(null);
  const announced = useRef<string | null>(null);
  const sides = useRef({ a, b });
  const selected = useRef<Side>('a');
  sides.current = { a, b };
  selected.current = side;

  const refFor = (s: Side): TrackRef | null => {
    const t = sides.current[s];
    return t ? { id: t.previewKey, title: t.title, artist: t.artist } : null;
  };

  /** Select a side and play it (from the playhead of the other side, or at `at` seconds). */
  function go(target: Side, at?: number) {
    const ref = refFor(target);
    if (!ref) return;
    if (!playTracked) {
      playTracked = true;
      track('compare_play', { subgenre: slug });
    }
    setSide(target);

    const cur = currentAtom.get();
    const busy = stateAtom.get() === 'playing' || stateAtom.get() === 'loading';
    const same = cur?.id === ref.id;
    if (same && busy) {
      if (at !== undefined) play(ref, { startAt: at }).catch(() => undefined);
      return;
    }

    const first = !started.current;
    pending.current = {
      id: ref.id,
      t0: performance.now(),
      kind: first ? 'first' : same ? 'resume' : 'switch',
    };
    if (first) {
      started.current = true;
      // Both previews in one request: the second is then ready before the first switch.
      const other = refFor(target === 'a' ? 'b' : 'a');
      prefetch(other ? [ref.id, other.id] : [ref.id]);
      void play(ref, at === undefined ? {} : { startAt: at });
      if (other) preload(other);
    } else if (same || at !== undefined) {
      void play(ref, at === undefined ? {} : { startAt: at });
    } else {
      void switchTo(ref, { keepOffset: true });
    }
  }
  const goRef = useRef(go);
  goRef.current = go;

  // Time from the tap to audible playback, and the screen-reader announcement.
  useEffect(() => {
    return stateAtom.listen((s) => {
      const cur = currentAtom.get();
      if (s !== 'playing' || !cur) return;
      const p = pending.current;
      if (p && p.id === cur.id) {
        pending.current = null;
        const ms = Math.round(performance.now() - p.t0);
        if (p.kind === 'first') setMetrics((m) => ({ ...m, first: ms }));
        else if (p.kind === 'switch') {
          setMetrics((m) => ({ ...m, switch: ms, switches: m.switches + 1 }));
        }
      }
      if (announced.current !== cur.id) {
        announced.current = cur.id;
        const which = sides.current.a?.previewKey === cur.id ? 'a' : 'b';
        setAnnouncement(
          `Now playing ${LETTER[which]}: ${[cur.title, cur.artist].filter(Boolean).join(' – ')}`,
        );
      }
    });
  }, []);

  // Keys. The controller handles Space and ←/→ once a track is chosen; before that, Space starts A.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const like = e as unknown as KeyLike;
      const s = sideKey(like);
      if (s) {
        e.preventDefault();
        goRef.current(s);
        return;
      }
      if (!currentAtom.get() && keyCommand(like)?.type === 'toggle') {
        e.preventDefault();
        goRef.current(selected.current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Cue buttons (`data-cue-at`) live in static HTML outside this island.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('[data-cue-at]');
      if (!el) return;
      const at = Number(el.dataset['cueAt']);
      const cueSide = (el.dataset['cueSide'] ?? 'both') as CueSide;
      if (!Number.isFinite(at)) return;
      const hit = cueSeek({ text: '', side: cueSide, at }, selected.current);
      if (hit) goRef.current(hit.side, hit.at);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  // Declared last, so when this is true the listeners above are attached (e2e waits for it).
  useEffect(() => setReady(true), []);

  if (!a || !b) {
    return (
      <section
        aria-label="A/B player"
        data-testid="ab-player-empty"
        className="rounded-lg border-2 border-dashed border-current p-5"
      >
        <p className="m-0 font-semibold">Listening examples are not chosen yet</p>
        <p className="mt-1 text-sm opacity-75">
          The cues below and the Star tell them apart for now.
        </p>
      </section>
    );
  }

  const busy = state === 'playing' || state === 'loading';
  const playingSide: Side | null =
    current?.id === a.previewKey ? 'a' : current?.id === b.previewKey ? 'b' : null;
  const active: Side = playingSide ?? side;
  const where = Math.min(position, duration);
  const source = attribution?.source === 'itunes' ? 'Apple Music' : 'Deezer';

  return (
    <section
      aria-label="A/B player"
      data-testid="ab-player"
      data-side={active}
      data-ready={ready}
      data-switch-ms={metrics.switch}
      data-switch-count={metrics.switches}
      data-first-play-ms={metrics.first}
      className="ab"
    >
      <div role="group" aria-label="Choose a track" className="grid grid-cols-2 gap-3">
        {(['a', 'b'] as const).map((s) => {
          const t = s === 'a' ? a : b;
          const on = active === s;
          const status = on ? (playingSide === s && busy ? 'Playing' : 'Selected') : 'Switch to';
          return (
            <button
              key={s}
              type="button"
              data-testid={`side-${s}`}
              aria-pressed={on}
              aria-keyshortcuts={LETTER[s]}
              className={`ab__side ab__side--${s}`}
              onClick={() => go(s)}
            >
              <span className="ab__letter" aria-hidden="true">
                {LETTER[s]}
              </span>
              <span className="ab__status">
                {status}
                <span className="sr-only">
                  {' '}
                  · {LETTER[s]} · {t.name}
                </span>
              </span>
              <span className="ab__name" aria-hidden="true">
                {t.name}
              </span>
              <span className="ab__track">{t.title}</span>
              <span className="ab__artist">{t.artist}</span>
            </button>
          );
        })}
      </div>

      <div className="ab__transport">
        <button
          type="button"
          data-testid="ab-toggle"
          aria-label={busy ? 'Pause' : 'Play'}
          className="ab__play"
          onClick={() => {
            if (busy) pause();
            else if (current) go(playingSide ?? side);
            else go(side);
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="currentColor">
            {busy ? (
              <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
            ) : (
              <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
            )}
          </svg>
        </button>
        <label className="flex min-w-0 flex-1 items-center gap-3 text-xs text-text-muted">
          <span className="sr-only">Seek</span>
          <span aria-hidden="true" className="w-8 tabular-nums">
            {fmt(current ? where : 0)}
          </span>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.5}
            value={current ? where : 0}
            disabled={!current}
            aria-valuetext={`${fmt(where)} of ${fmt(duration)}`}
            className="h-6 w-full accent-[var(--color-accent)]"
            onChange={(e) => seek(Number(e.currentTarget.value))}
          />
          <span aria-hidden="true" className="w-8 text-right tabular-nums">
            {fmt(duration)}
          </span>
        </label>
      </div>

      <p className="m-0 text-sm text-text-muted">
        Play one, then tap the other: it picks up at the same moment.
        {attribution?.link ? (
          <>
            {' '}
            <a href={attribution.link} rel="noopener noreferrer" target="_blank">
              Listen on {source}
            </a>
          </>
        ) : null}
      </p>
      <p role="status" aria-live="polite" data-testid="ab-announce" className="sr-only">
        {announcement}
      </p>
      <p role="alert" className={error ? 'm-0 text-sm text-danger' : 'sr-only'}>
        {error ?? ''}
      </p>
    </section>
  );
}
