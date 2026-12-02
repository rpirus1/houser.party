import { pause, play, seek, stop, useAudio } from '../lib/audio';

function fmt(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * Persistent bar for whatever is playing: title, play/pause, a seek slider, close. Mount it once
 * on pages that have play buttons. It renders nothing until a track has been chosen.
 *
 * Phones: a compact card above the tab bar: play, title and artist, close in the first row; in the
 * second, the times sit under the two buttons and the slider spans the title column (subgrid). From 768 px: one row along the bottom edge. Behind it, a fade from
 * transparent to the page colour keeps the page from showing through as noise.
 */
export default function MiniPlayer() {
  const { current, state, position, duration, attribution, error } = useAudio();
  if (!current) return null;

  const busy = state === 'playing' || state === 'loading';
  const where = Math.min(position, duration);
  const source = attribution?.source === 'itunes' ? 'Apple Music' : 'Deezer';

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="mini-scrim"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-[calc(var(--tabbar-space)+9rem)] bg-[linear-gradient(to_bottom,transparent,var(--color-surface)_60%)] md:h-32"
      />
      <section
        aria-label="Audio player"
        data-testid="mini-player"
        className="fixed inset-x-3 bottom-[calc(var(--tabbar-space)+0.5rem)] z-40 rounded-2xl border border-border bg-surface-overlay px-3 pt-2.5 pb-1.5 md:inset-x-0 md:bottom-0 md:rounded-none md:border-x-0 md:border-b-0 md:px-4 md:py-3"
      >
        <div className="mx-auto grid w-full max-w-page grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.4fr)_auto] md:gap-x-4">
          <button
            type="button"
            aria-pressed={busy}
            aria-label="Play"
            data-testid="mini-toggle"
            className="col-start-1 row-start-1 inline-flex size-11 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
            onClick={() => (busy ? pause() : void play(current))}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
              {busy ? (
                <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
              ) : (
                <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
              )}
            </svg>
          </button>

          <div className="col-start-2 row-start-1 min-w-0 text-sm">
            <p className="truncate font-semibold" data-testid="mini-title">
              {current.title ?? 'Preview'}
            </p>
            <p className="truncate text-text-muted">
              {current.artist ?? ''}
              {attribution?.link ? (
                <>
                  {current.artist ? ' · ' : ''}
                  <a href={attribution.link} rel="noopener noreferrer" target="_blank">
                    Listen on {source}
                  </a>
                </>
              ) : null}
            </p>
          </div>

          <label className="col-span-3 row-start-2 grid min-w-0 grid-cols-subgrid items-center text-xs text-text-muted md:col-span-1 md:col-start-3 md:row-start-1 md:flex md:gap-3 md:text-sm">
            <span className="sr-only">Seek</span>
            <span aria-hidden="true" className="text-center tabular-nums md:w-8 md:text-left">
              {fmt(where)}
            </span>
            <input
              type="range"
              min={0}
              max={duration}
              step={0.5}
              value={where}
              aria-valuetext={`${fmt(where)} of ${fmt(duration)}`}
              className="h-6 w-full accent-[var(--color-accent)] md:h-11"
              onChange={(e) => seek(Number(e.currentTarget.value))}
            />
            <span aria-hidden="true" className="text-center tabular-nums md:w-8 md:text-right">
              {fmt(duration)}
            </span>
          </label>

          <button
            type="button"
            aria-label="Close player"
            data-testid="mini-close"
            className="col-start-3 row-start-1 inline-flex size-11 items-center justify-center self-start rounded-full border-2 border-current text-text hover:bg-surface-raised md:col-start-4 md:self-center"
            onClick={() => stop()}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <p
          role="status"
          className={error ? 'mx-auto mt-1 max-w-page text-sm text-danger' : 'sr-only'}
        >
          {error ?? ''}
        </p>
      </section>
    </>
  );
}
