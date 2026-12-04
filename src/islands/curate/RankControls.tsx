import type { ReorderAction } from '../../core/curate';

const small =
  'inline-flex min-h-14 min-w-12 items-center justify-center rounded-lg border-2 border-text-muted px-2 text-lg font-bold hover:bg-surface-raised disabled:opacity-50';

/**
 * Rank controls of the focused approved track: a rank number field (Enter or leaving the field
 * moves it there) and ↑ ↓ Top buttons, 56 px high for a thumb. The same moves are on
 * Alt+↑ / Alt+↓ / Alt+Home.
 */
export default function RankControls({
  title,
  rank,
  count,
  busy = false,
  onMove,
}: {
  title: string;
  rank: number;
  count: number;
  /** A save is in flight: the buttons wait so taps do not pile up. */
  busy?: boolean;
  onMove: (action: ReorderAction) => void;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={`Rank of ${title}`}>
      <label className="flex flex-col gap-0.5 text-xs font-semibold">
        <span>
          Rank<span className="sr-only"> (1–{count})</span>
        </span>
        <input
          // A new key after each move so the field shows the saved rank.
          key={rank}
          type="number"
          inputMode="numeric"
          data-field="rank"
          min={1}
          max={count}
          step={1}
          defaultValue={rank}
          className="min-h-11 w-16 rounded-md border-2 border-text-muted bg-surface px-2 text-base tabular-nums"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = String(rank);
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            const n = Number(e.currentTarget.value);
            if (Number.isInteger(n) && n >= 1 && n !== rank) onMove({ type: 'reorder', toRank: n });
            else e.currentTarget.value = String(rank);
          }}
        />
      </label>
      <button
        type="button"
        className={small}
        disabled={busy || rank >= count}
        aria-label={`Move ${title} down one place`}
        onClick={(e) => {
          onMove({ type: 'down' });
          e.currentTarget.blur();
        }}
      >
        ↓
      </button>
      <button
        type="button"
        className={small}
        disabled={busy || rank <= 1}
        aria-label={`Move ${title} up one place`}
        onClick={(e) => {
          onMove({ type: 'up' });
          e.currentTarget.blur();
        }}
      >
        ↑
      </button>
      <button
        type="button"
        className={small}
        disabled={busy || rank <= 1}
        onClick={(e) => {
          onMove({ type: 'top' });
          e.currentTarget.blur();
        }}
      >
        Top
      </button>
    </div>
  );
}
