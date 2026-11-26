import { useSyncExternalStore } from 'react';
import type { ReadableAtom } from 'nanostores';
import * as store from './store';

/** Subscribe a React component to a nanostores atom (tiny stand-in for `@nanostores/react`). */
export function useAtom<T>(atom: ReadableAtom<T>): T {
  return useSyncExternalStore(
    (onChange) => atom.listen(onChange),
    () => atom.get(),
    () => atom.get(),
  );
}

/** The player's observable state, for islands. */
export function useAudio() {
  return {
    current: useAtom(store.current),
    state: useAtom(store.state),
    position: useAtom(store.position),
    duration: useAtom(store.duration),
    attribution: useAtom(store.attribution),
    error: useAtom(store.error),
  };
}
