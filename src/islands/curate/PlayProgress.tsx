import { useRef, useState } from 'react';
import { seek, seekBy, useAudio } from '../../lib/audio';

const SEEK_STEP = 5;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * Progress of whatever the global audio controller has loaded, for the top edge of the curation
 * bar (the site's MiniPlayer is not mounted on these pages). Tap or drag to seek; Arrow keys,
 * Home and End on the slider. It takes position and duration from the controller (the same atoms
 * as MiniPlayer): there is no second audio element. The slot keeps its height when nothing is
 * loaded, so the bar never changes size when a track starts.
 */
export default function PlayProgress() {
  const { current, state, position, duration } = useAudio();
  const track = useRef<HTMLDivElement>(null);
  /** The fraction under the finger while dragging, so the thumb follows without lag. */
  const [dragging, setDragging] = useState<number | null>(null);

  const visible = !!current && state !== 'error' && state !== 'idle';
  const total = duration > 0 ? duration : 30;
  const where = Math.min(position, total);
  const shown = dragging === null ? where : dragging * total;
  const pct = Math.round((shown / total) * 1000) / 10;

  const fraction = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return 0;
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  };

  return (
    <div
      data-testid="play-progress"
      className={`curate-progress ${visible ? '' : 'curate-progress--idle'}`}
      aria-hidden={visible ? undefined : true}
    >
      <span data-testid="play-time" className="curate-progress__time">
        {fmt(shown)} / {fmt(total)}
      </span>
      <div
        ref={track}
        role="slider"
        tabIndex={visible ? 0 : -1}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={`${Math.round(shown)} of ${Math.round(total)} seconds`}
        data-testid="play-seek"
        className="curate-progress__hit"
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // A pointer that already ended: the events still carry the position.
          }
          const f = fraction(e.clientX);
          setDragging(f);
        }}
        onPointerMove={(e) => {
          if (dragging !== null) setDragging(fraction(e.clientX));
        }}
        onPointerUp={(e) => {
          if (dragging === null) return;
          seek(fraction(e.clientX) * total);
          setDragging(null);
        }}
        onPointerCancel={() => setDragging(null)}
        onKeyDown={(e) => {
          const handled = () => {
            e.preventDefault();
            e.stopPropagation();
          };
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            seekBy(SEEK_STEP);
            handled();
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            seekBy(-SEEK_STEP);
            handled();
          } else if (e.key === 'Home') {
            seek(0);
            handled();
          } else if (e.key === 'End') {
            seek(Math.max(0, total - 1));
            handled();
          }
        }}
      >
        <span className="curate-progress__line" aria-hidden="true">
          <span
            className="curate-progress__fill"
            style={{ width: `${pct}%`, transition: dragging === null ? undefined : 'none' }}
          />
          <span className="curate-progress__thumb" style={{ left: `${pct}%` }} />
        </span>
      </div>
    </div>
  );
}
