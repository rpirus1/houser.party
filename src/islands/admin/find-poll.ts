/** How often the Find-candidates panel asks GitHub how the run is going. */
export const POLL_MS = 15_000;

/** The name of the window flag the e2e tests set to poll faster. Nothing in the app sets it. */
export const POLL_FLAG = '__HOUSER_FIND_POLL_MS__';
const MIN_FLAG_MS = 50;

/** `POLL_MS`, unless a test set a faster interval on `window` (a number of at least 50 ms). */
export function pollInterval(
  w: object | undefined = typeof window === 'undefined' ? undefined : window,
): number {
  const v = (w as Record<string, unknown> | undefined)?.[POLL_FLAG];
  return typeof v === 'number' && Number.isFinite(v) && v >= MIN_FLAG_MS ? v : POLL_MS;
}
