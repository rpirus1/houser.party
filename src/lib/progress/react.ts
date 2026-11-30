import { useSyncExternalStore } from 'react';
import type { ReadableAtom } from 'nanostores';
import type { ProgressState } from '../../core/progress';
import { progress, type ProgressStatus } from './store';

function useAtom<T>(atom: ReadableAtom<T>): T {
  return useSyncExternalStore(
    (onChange) => atom.listen(onChange),
    () => atom.get(),
    () => atom.get(),
  );
}

/**
 * The guest's progress and whether it is being saved, for islands. Call `progress().load()` once
 * when the island mounts: until then the state is empty and `status.loaded` is `false`.
 */
export function useProgress(): { state: ProgressState; status: ProgressStatus } {
  const store = progress();
  return { state: useAtom(store.state), status: useAtom(store.status) };
}
