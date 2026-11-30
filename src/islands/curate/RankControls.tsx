import type { ReorderAction } from '../../core/curate';

const small =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-text-muted px-3 font-semibold hover:bg-surface-raised disabled:opacity-50';

/**
 * Rank controls of the selected approved track: a rank number field (Enter or leaving the field
 * moves it there) and ↑ ↓ Top buttons. The same moves are on Alt+↑ / Alt+↓ / Alt+Home.
 */
export default function RankControls({
  title,
  rank,
  count,
  onMove,
}: {
  title: string;
  rank: number;
  count: number;
  onMove: (action: ReorderAction) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2" role="group" aria-label={`Rank of ${title}`}>
      <label className="flex flex-col gap-1 text-sm">
        Rank (1–{count})
        <input
          // A new key after each move so the field shows the saved rank.
          key={rank}
          type="number"
          data-field="rank"
          min={1}
          max={count}
          step={1}
          defaultValue={rank}
          className="min-h-11 w-20 rounded-md border border-text-muted bg-surface px-2 tabular-nums"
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
        disabled={rank <= 1}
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
        disabled={rank >= count}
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
        disabled={rank <= 1}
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
