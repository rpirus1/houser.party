import { useEffect, useRef } from 'react';
import { current, error, pause, play, prefetch, state, useAtom } from '../lib/audio';

interface Props {
  /** Preview key for `/api/previews`: `dz:123`, `it:456` or `dz:123|it:456`. */
  trackId: string;
  title?: string;
  artist?: string;
  /** Cover image URL, shown as lock-screen artwork. */
  cover?: string;
  /** Visible text next to the icon. Leave out for an icon-only button. */
  label?: string;
  /** Look up the preview URL as soon as the button scrolls into view (default). */
  prefetchWhenVisible?: boolean;
  /** Drop the default pill styles, so `className` alone styles it (e.g. `btn btn-primary`). */
  bare?: boolean;
  className?: string;
  /**
   * Show a failure next to the button (default). A list that wants it on its own line passes
   * `false` and renders `PreviewFailure` where it fits.
   */
  inlineError?: boolean;
}

const base =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-accent px-3 font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50';

/**
 * Play/pause for one preview. Many of these can share a page: they all drive the same controller,
 * so starting one stops the others. `aria-pressed` is true while this track is playing or loading;
 * the accessible name stays "Play preview: …" so the state is announced once, not twice.
 */
export default function PlayButton({
  trackId,
  title,
  artist,
  cover,
  label,
  prefetchWhenVisible = true,
  bare = false,
  className,
  inlineError = true,
}: Props) {
  const cur = useAtom(current);
  const st = useAtom(state);
  const err = useAtom(error);
  const ref = useRef<HTMLButtonElement>(null);

  const mine = cur?.id === trackId;
  const pressed = mine && (st === 'playing' || st === 'loading');
  const failed = mine && st === 'error';

  useEffect(() => {
    if (!prefetchWhenVisible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      prefetch([trackId]);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        prefetch([trackId]);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [trackId, prefetchWhenVisible]);

  const name = `Play preview: ${[title, artist].filter(Boolean).join(' – ') || trackId}`;

  return (
    <span className="inline-flex items-center gap-2">
      <button
        ref={ref}
        type="button"
        data-track-id={trackId}
        aria-pressed={pressed}
        aria-busy={mine && st === 'loading'}
        aria-label={label ? undefined : name}
        aria-describedby={failed ? `${trackId}-err` : undefined}
        className={bare ? className : className ? `${base} ${className}` : base}
        onClick={() => {
          if (pressed) pause();
          else void play({ id: trackId, title, artist, cover });
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
          {pressed ? (
            <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
          ) : (
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
          )}
        </svg>
        {label ? <span>{label}</span> : null}
      </button>
      {inlineError ? (
        <span
          role="status"
          id={`${trackId}-err`}
          className={failed || (mine && err) ? 'text-sm text-danger' : 'sr-only'}
        >
          {mine && err ? err : ''}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The failure text of one track's play button, as a block of its own (it wraps and never widens
 * its parent). Pair it with `<PlayButton inlineError={false} />`.
 */
export function PreviewFailure({ trackId, className }: { trackId: string; className?: string }) {
  const cur = useAtom(current);
  const err = useAtom(error);
  const shown = cur?.id === trackId && err;
  return (
    <p
      role="status"
      id={`${trackId}-err`}
      data-testid="preview-failure"
      className={
        shown ? `text-sm text-danger [overflow-wrap:anywhere] ${className ?? ''}` : 'sr-only'
      }
    >
      {shown ? err : ''}
    </p>
  );
}
