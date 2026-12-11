/**
 * Flags this device has sent (G-01, D65): `localStorage['houser:flags']` = the track ids, newest
 * last, at most 200, so the same track is not flagged twice from here. Functional storage only;
 * the ids never leave the device except inside the flag itself, which has no other identifier.
 *
 * Also the one `fetch` the game makes to `/api/flag`.
 */
import type { Flag } from '../../core/flag';
import type { ProgressStorage } from '../progress/storage';

export const FLAGGED_KEY = 'houser:flags';
export const MAX_FLAGGED = 200;

/** The remembered track ids; anything unreadable counts as none. */
export function loadFlagged(storage: ProgressStorage): string[] {
  const raw = storage.read();
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember a track id (once), dropping the oldest beyond 200. */
export function rememberFlagged(storage: ProgressStorage, id: string): void {
  const ids = loadFlagged(storage).filter((x) => x !== id);
  ids.push(id);
  storage.write(JSON.stringify(ids.slice(-MAX_FLAGGED)));
}

/** POST the flag. `true` only on 204; a network error or any other answer is `false`. */
export async function postFlag(flag: Flag, doFetch: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await doFetch('/api/flag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(flag),
    });
    return res.status === 204;
  } catch {
    return false;
  }
}
