import { PUBLISHED_COUNT } from '../../core/curate';

/**
 * The line after rank #10 (the published tracks end here). A list item in the track list, so the
 * list stays valid HTML. Not colour-only: a dashed rule, a bold label and arrows say the same.
 */
export default function TopTenDivider() {
  return (
    <li
      data-testid="top-ten-divider"
      data-after-rank={PUBLISHED_COUNT}
      className="list-none border-t-4 border-dashed border-text-muted pb-1 pt-2 text-sm font-bold"
    >
      Published on the page ↑ / Game only ↓
      <span className="sr-only"> (after #{PUBLISHED_COUNT})</span>
    </li>
  );
}
