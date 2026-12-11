/**
 * Keyboard for a game screen, shared by the daily game and practice (D30): `1`–`4` pick, `H` hint,
 * `L` like at the reveal, `Enter` start / next. Space is left to the audio controller; a focused
 * button keeps Enter for itself, so a keypress is never handled twice.
 */
import { useEffect, useRef } from 'react';

export type KeyPhase = 'intro' | 'round' | 'reveal' | 'done';

export interface GameKeys {
  phase: KeyPhase;
  /** Option slugs of the current round, in display order. */
  options: readonly string[];
  hasHint: boolean;
  onStart: () => void;
  onPick: (slug: string) => void;
  onHint: () => void;
  onNext: () => void;
  onLike?: () => void;
}

/** Binds one `keydown` listener; the latest props are read through a ref. */
export function useGameKeys(keys: GameKeys): void {
  const latest = useRef(keys);
  latest.current = keys;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) {
        return;
      }
      // A dialog (the flag picker) has its own keys: nothing here may reach the game behind it.
      if (el?.closest('dialog')) return;
      const k = latest.current;
      if (e.key === 'Enter') {
        // A focused button or link acts on Enter itself.
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return;
        if (k.phase === 'intro') k.onStart();
        else if (k.phase === 'reveal') k.onNext();
        else return;
        e.preventDefault();
      } else if (k.phase === 'round') {
        const n = Number(e.key);
        const slug = Number.isInteger(n) && n >= 1 ? k.options[n - 1] : undefined;
        if (slug) k.onPick(slug);
        else if ((e.key === 'h' || e.key === 'H') && k.hasHint) k.onHint();
        else return;
        e.preventDefault();
      } else if (k.phase === 'reveal' && (e.key === 'l' || e.key === 'L') && k.onLike) {
        k.onLike();
        e.preventDefault();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}
