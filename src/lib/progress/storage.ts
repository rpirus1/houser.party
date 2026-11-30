/**
 * Where a guest's progress is kept (W2-07, D35): the device's `localStorage`, behind a tiny
 * interface so the store is testable and degrades when storage is blocked (private mode, a
 * browser setting, an embedded view). Functional storage only: one key, no identifiers, and
 * nothing here is ever sent anywhere.
 */

export const STORAGE_KEY = 'houser:progress';

export interface ProgressStorage {
  /** Storage works on this device. When `false` progress lives in memory for the visit only. */
  readonly available: boolean;
  /** The raw string, or `null` when nothing is stored or reading fails. */
  read(): string | null;
  /** `true` when the value was stored. Never throws. */
  write(value: string): boolean;
  /** `true` when the key is gone. Never throws. */
  remove(): boolean;
}

/** The subset of `Storage` this module uses. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Adapter over a `Storage`-like object. `getStorage` is called once and may throw (Safari private
 * mode and "block all cookies" throw a `SecurityError` on access); a probe write then checks that
 * writing really works (a full or read-only store throws there).
 */
export function localStorageAdapter(
  getStorage: () => StorageLike | null | undefined = () => globalThis.localStorage,
  key: string = STORAGE_KEY,
): ProgressStorage {
  let store: StorageLike | null = null;
  try {
    const candidate = getStorage();
    if (candidate) {
      const probe = `${key}:probe`;
      candidate.setItem(probe, '1');
      candidate.removeItem(probe);
      store = candidate;
    }
  } catch {
    store = null;
  }

  const s = store;
  return {
    available: s !== null,
    read() {
      try {
        return s ? s.getItem(key) : null;
      } catch {
        return null;
      }
    },
    write(value) {
      try {
        if (!s) return false;
        s.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    remove() {
      try {
        if (!s) return false;
        s.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
  };
}
