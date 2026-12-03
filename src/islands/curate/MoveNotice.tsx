import type { ActResult } from './types';

const STATUS_WORD = { candidate: 'to hear', approved: 'approved', rejected: 'rejected' } as const;

/** The text of the confirmation: "Moved to Deep House, #20" (approved) or "… (to hear)". */
export function moveNoticeText(moved: NonNullable<ActResult['moved']>): string {
  return moved.rank === undefined
    ? `Moved to ${moved.name} (${STATUS_WORD[moved.status]})`
    : `Moved to ${moved.name}, #${moved.rank}`;
}

/** Confirmation after "Move to another subgenre", with a link to the target list. */
export default function MoveNotice({
  moved,
  pageBase,
  onDismiss,
}: {
  moved: NonNullable<ActResult['moved']>;
  /** Where the subgenre lists live: `/dev/curate` or `/admin`. */
  pageBase: string;
  onDismiss: () => void;
}) {
  const text = moveNoticeText(moved);
  const [before, after] = [
    text.slice(0, text.indexOf(moved.name)),
    text.slice(text.indexOf(moved.name) + moved.name.length),
  ];
  return (
    <p
      role="status"
      data-testid="move-notice"
      className="mt-2 flex flex-wrap items-center gap-3 rounded-md border-2 border-border px-3 py-2 font-semibold"
    >
      <span>
        <span aria-hidden="true">✓ </span>
        {before}
        <a href={`${pageBase}/${moved.slug}`}>{moved.name}</a>
        {after}
      </span>
      <button type="button" className="text-sm font-normal underline" onClick={onDismiss}>
        Dismiss
      </button>
    </p>
  );
}
