import { pause, play, seek, stop, useAudio } from '../lib/audio';

function fmt(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * Persistent bar for whatever is playing: title, play/pause, a seek slider, close. Mount it once
 * on pages that have play buttons. It renders nothing until a track has been chosen.
 */
export default function MiniPlayer() {
  const { current, state, position, duration, attribution, error } = useAudio();
  if (!current) return null;

  const busy = state === 'playing' || state === 'loading';
  const where = Math.min(position, duration);
  const source = attribution?.source === 'itunes' ? 'Apple Music' : 'Deezer';

  return (
    <section
      aria-label="Audio player"
      data-testid="mini-player"
      className="fixed inset-x-3 bottom-[calc(var(--tabbar-space)+0.5rem)] z-40 rounded-2xl border border-border bg-surface-overlay px-4 py-3 md:inset-x-0 md:bottom-0 md:rounded-none md:border-x-0 md:border-b-0"
    >
      <div className="mx-auto flex w-full max-w-page flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          aria-pressed={busy}
          aria-label="Play"
          data-testid="mini-toggle"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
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

        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-semibold" data-testid="mini-title">
            {current.title ?? 'Preview'}
          </p>
          <p className="truncate text-sm text-text-muted">
            {current.artist ? `${current.artist} · ` : ''}30 s preview via {source}
            {attribution?.link ? (
              <>
                {' · '}
                <a href={attribution.link} rel="noopener noreferrer" target="_blank">
                  Listen on {source}
                </a>
              </>
            ) : null}
          </p>
        </div>

        <label className="flex min-w-0 flex-1 basis-48 items-center gap-3 text-sm text-text-muted">
          <span className="sr-only">Seek</span>
          <span aria-hidden="true" className="w-9 tabular-nums">
            {fmt(where)}
          </span>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.5}
            value={where}
            aria-valuetext={`${fmt(where)} of ${fmt(duration)}`}
            className="min-h-11 w-full accent-[var(--color-accent)]"
            onChange={(e) => seek(Number(e.currentTarget.value))}
          />
          <span aria-hidden="true" className="w-9 tabular-nums">
            {fmt(duration)}
          </span>
        </label>

        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-md border border-text-muted px-3 font-semibold"
          onClick={() => stop()}
        >
          Close
        </button>
      </div>
      <p
        role="status"
        className={error ? 'mx-auto mt-1 max-w-page text-sm text-danger' : 'sr-only'}
      >
        {error ?? ''}
      </p>
    </section>
  );
}
