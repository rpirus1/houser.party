import { useEffect, useRef } from 'react';
import type { Track } from '../../core/content-schema';
import type { SubgenreInfo } from './types';

const field = 'min-h-12 rounded-lg border-2 border-text-muted bg-surface px-3 text-base';
const stepBtn =
  'inline-flex size-12 items-center justify-center rounded-lg border-2 border-text-muted text-xl font-bold hover:bg-surface-raised disabled:opacity-50';

/**
 * The "More" sheet of the focused track: Belongs to…, Note and Confidence (a stepper), plus
 * un-approve for a ranked track. A modal bottom sheet: Escape or Done closes it, Tab stays inside.
 */
export default function MoreSheet({
  track,
  confidence,
  min,
  max,
  step,
  others,
  onStep,
  onNote,
  onMove,
  onReset,
  busy,
  onClose,
}: {
  track: Track;
  confidence: number;
  min: number;
  max: number;
  step: number;
  others: SubgenreInfo[];
  onStep: ((delta: number) => void) | null;
  onNote: (notes: string) => void;
  onMove: (to: string) => void;
  onReset: (() => void) | null;
  /** A save is in flight: the buttons that would add another wait. */
  busy: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  const trap = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // The first Escape in a text field only leaves the field (its own handler).
      if (e.target instanceof HTMLInputElement && e.target.dataset.field === 'notes') return;
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [
      ...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, select'),
    ];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (
      e.shiftKey &&
      (document.activeElement === first || document.activeElement === heading.current)
    ) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-[55] bg-black/60" onClick={onClose} />
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- modal key trap */}
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="curate-more-title"
        data-testid="more-sheet"
        onKeyDown={trap}
        className="fixed inset-x-0 bottom-0 z-[60] max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t-2 border-border bg-surface-overlay px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto flex max-w-xl flex-col gap-4">
          <h2
            id="curate-more-title"
            ref={heading}
            tabIndex={-1}
            className="truncate text-lg font-bold"
          >
            More: {track.title}
          </h2>

          <ul className="flex flex-wrap gap-2 text-sm text-text-muted" aria-label="Labels">
            {track.labels.length === 0 ? <li>No labels yet</li> : null}
            {track.labels.map((l, i) => (
              <li key={i} className="rounded border border-border px-2 py-0.5">
                {l.source}: {l.subgenre} {l.confidence}
              </li>
            ))}
          </ul>

          {onStep ? (
            <div role="group" aria-label="Confidence" className="flex items-center gap-3">
              <span className="text-sm font-semibold">Confidence</span>
              <button
                type="button"
                className={stepBtn}
                aria-label="Lower confidence"
                disabled={confidence <= min + 1e-9}
                onClick={() => onStep(-step)}
              >
                −
              </button>
              <output
                data-testid="confidence"
                aria-live="polite"
                className="min-w-14 text-center text-lg font-bold tabular-nums"
              >
                {confidence.toFixed(2)}
              </output>
              <button
                type="button"
                className={stepBtn}
                aria-label="Raise confidence"
                disabled={confidence >= max - 1e-9}
                onClick={() => onStep(step)}
              >
                +
              </button>
            </div>
          ) : null}

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Belongs to…
            <select
              data-field="belongs"
              className={field}
              value=""
              disabled={busy}
              onChange={(e) => {
                const to = e.currentTarget.value;
                e.currentTarget.blur();
                if (to) {
                  onMove(to);
                  onClose();
                }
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

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Note
            <input
              key={`${track.id}:${track.notes ?? ''}`}
              type="text"
              data-field="notes"
              defaultValue={track.notes ?? ''}
              maxLength={500}
              className={field}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                  heading.current?.focus();
                }
                if (e.key === 'Escape') {
                  e.currentTarget.value = track.notes ?? '';
                  e.currentTarget.blur();
                  heading.current?.focus();
                }
              }}
              onBlur={(e) => {
                if (e.currentTarget.value.trim() !== (track.notes ?? '')) {
                  onNote(e.currentTarget.value);
                }
              }}
            />
          </label>

          {onReset ? (
            <button
              type="button"
              disabled={busy}
              className="min-h-12 rounded-lg border-2 border-text-muted px-4 font-semibold hover:bg-surface-raised disabled:opacity-50"
              onClick={() => {
                onReset();
                onClose();
              }}
            >
              Un-approve (back to To hear)
            </button>
          ) : null}

          <button
            type="button"
            className="min-h-14 rounded-lg bg-accent px-4 text-lg font-bold text-on-accent hover:bg-accent-hover"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>
    </>
  );
}
