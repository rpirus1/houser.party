import { useCallback, useEffect, useState } from 'react';

/** Dispatched on `window` by anything that saved a change, to refresh the count at once. */
export const ADMIN_CHANGED_EVENT = 'houser:admin-changed';

const COUNT_URL = '/api/admin/publish/count';
const POLL_MS = 30_000;

/**
 * The bar on every admin page (P-01b): how many commits on `curation` are not in `main`, with a
 * way to the Publish screen. The count is read when the page opens, every 30 s, when the tab
 * comes back, and right after any write to `/api/admin/curate` made by this page. The curation
 * islands are not touched for that: this wraps `fetch` for the lifetime of the bar and looks at
 * what goes by. (`ADMIN_CHANGED_EVENT` does the same by hand.)
 */
export default function UnpublishedBar() {
  const [count, setCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(COUNT_URL, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { unpublished?: number };
      setCount(typeof body.unpublished === 'number' ? body.unpublished : 0);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    const onShow = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const onChanged = () => void refresh();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener(ADMIN_CHANGED_EVENT, onChanged);

    const original = window.fetch;
    const wrapped: typeof fetch = async (input, init) => {
      const res = await original(input, init);
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      const url = input instanceof Request ? input.url : String(input);
      if (method !== 'GET' && res.ok && url.includes('/api/admin/curate')) void refresh();
      return res;
    };
    window.fetch = wrapped;

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener(ADMIN_CHANGED_EVENT, onChanged);
      if (window.fetch === wrapped) window.fetch = original;
    };
  }, [refresh]);

  if (count === null && !failed) return null;

  return (
    <div
      data-testid="unpublished-bar"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border px-3 py-2"
    >
      <p role="status" data-testid="unpublished-count" className="font-semibold">
        {failed && count === null
          ? 'Could not read the unpublished changes.'
          : count === 0
            ? 'No unpublished changes'
            : `${count} unpublished change${count === 1 ? '' : 's'}`}
      </p>
      {failed && count === null ? (
        <button
          type="button"
          onClick={() => void refresh()}
          className="min-h-11 rounded-md border border-border px-4 font-semibold"
        >
          Try again
        </button>
      ) : null}
      <span aria-hidden="true">·</span>
      <a href="/admin/publish/" className="font-semibold underline">
        {count ? 'Publish' : 'Publish screen'}
      </a>
      <span aria-hidden="true">·</span>
      <a href="/admin/" className="underline">
        All subgenres
      </a>
      <span aria-hidden="true">·</span>
      <a href="/admin/compare/" className="underline">
        Compare pages
      </a>
    </div>
  );
}
