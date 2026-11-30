/**
 * The guest's progress as a nanostore (W2-07). The pure rules are in `src/core/progress.ts`; this
 * file loads and saves them and lets islands subscribe. Nothing here sends anything anywhere.
 *
 * Every change is read-modify-write against storage, so two tabs do not overwrite each other with
 * stale state. When storage is unavailable the state still works for the visit (in memory) and
 * `status.persistent` is `false`, which the UI turns into a "progress will not be saved" note.
 */
import { atom, type ReadableAtom } from 'nanostores';
import {
  EMPTY_PROGRESS,
  isLiked,
  like,
  parseProgress,
  recordDay,
  recordPracticeRound,
  unlike,
  type DnaLookup,
  type ParseStatus,
  type ProgressState,
  type RoundRecord,
} from '../../core/progress';
import { localDate } from '../game/date';
import { localStorageAdapter, type ProgressStorage } from './storage';

export interface ProgressStatus {
  /** `load()` has run. Before that the state is empty, whatever is stored. */
  readonly loaded: boolean;
  /** Changes are being saved on this device. `false` when storage is blocked or full. */
  readonly persistent: boolean;
  /** Stored data was upgraded or could not be read (and was reset) on the last load. */
  readonly notice: 'migrated' | 'reset' | null;
}

export interface ProgressStore {
  readonly state: ReadableAtom<ProgressState>;
  readonly status: ReadableAtom<ProgressStatus>;
  /** Read storage into the store. Safe to call again (e.g. on every island mount). */
  load(): ProgressState;
  /** Record a finished daily game (a day already recorded is left alone). */
  recordDay(date: string, rounds: readonly RoundRecord[]): void;
  recordPractice(round: { answer: string; correct: boolean }): void;
  /** Like or unlike a track. Returns whether it is liked afterwards. */
  toggleLike(record: { trackId: string; subgenre: string }, dnaOf: DnaLookup): boolean;
  /** Forget everything on this device. */
  reset(): void;
}

export function createProgressStore(
  storage: ProgressStorage,
  today: () => string = () => localDate(),
): ProgressStore {
  const state = atom<ProgressState>(EMPTY_PROGRESS);
  const status = atom<ProgressStatus>({
    loaded: false,
    persistent: storage.available,
    notice: null,
  });

  const noticeFor = (s: ParseStatus): ProgressStatus['notice'] =>
    s === 'migrated' ? 'migrated' : s === 'reset' ? 'reset' : null;

  /** What storage holds now (parsed), or the in-memory state when storage cannot be read. */
  function read(): { state: ProgressState; status: ParseStatus } {
    if (!storage.available) return { state: state.get(), status: 'ok' };
    const raw = storage.read();
    if (raw === null) return { state: EMPTY_PROGRESS, status: 'empty' };
    try {
      return parseProgress(JSON.parse(raw));
    } catch {
      return { state: EMPTY_PROGRESS, status: 'reset' };
    }
  }

  function save(next: ProgressState): void {
    state.set(next);
    const ok = storage.available && storage.write(JSON.stringify(next));
    if (status.get().persistent !== ok) status.set({ ...status.get(), persistent: ok });
  }

  /** Apply `fn` to the freshest state. Nothing is written when `fn` changes nothing. */
  function change(fn: (s: ProgressState) => ProgressState): ProgressState {
    const current = read().state;
    const next = fn(current);
    if (next === current) {
      if (state.get() !== current) state.set(current);
      return current;
    }
    save(next);
    return next;
  }

  return {
    state,
    status,
    load() {
      const r = read();
      state.set(r.state);
      status.set({ loaded: true, persistent: storage.available, notice: noticeFor(r.status) });
      // Write an upgraded shape back, so the old one is not migrated on every visit.
      if (r.status === 'migrated') save(r.state);
      return r.state;
    },
    recordDay: (date, rounds) => void change((s) => recordDay(s, date, rounds)),
    recordPractice: (round) => void change((s) => recordPracticeRound(s, round, today())),
    toggleLike(record, dnaOf) {
      const next = change((s) =>
        isLiked(s, record.trackId)
          ? unlike(s, record.trackId, dnaOf)
          : like(s, record, dnaOf, today()),
      );
      return isLiked(next, record.trackId);
    },
    reset() {
      if (storage.available) storage.remove();
      state.set(EMPTY_PROGRESS);
      status.set({ loaded: true, persistent: storage.available, notice: null });
    },
  };
}

/** The app's store: `localStorage` on this device, created on first use. */
let shared: ProgressStore | undefined;
export function progress(): ProgressStore {
  shared ??= createProgressStore(localStorageAdapter());
  return shared;
}
