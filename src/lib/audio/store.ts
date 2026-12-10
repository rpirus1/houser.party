import { atom } from 'nanostores';
import { DEFAULT_FADE, type FadeStrategy } from './config';

/** What the UI needs to show and the Media Session needs to announce. `id` is the preview key. */
export interface TrackRef {
  /** Key sent to `/api/previews`: `dz:123`, `it:456` or a fallback pair `dz:123|it:456`. */
  id: string;
  title?: string;
  artist?: string;
  /** Cover image URL (lock-screen artwork). */
  cover?: string;
}

export type TrackInput = string | TrackRef;

/** `idle` nothing chosen · `loading` resolving/buffering · `playing` · `paused` · `error`. */
export type PlayerState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

/** Provider attribution for the playing preview (D12: iTunes previews need an Apple Music link). */
export interface Attribution {
  source: 'deezer' | 'itunes';
  link?: string;
}

// Module-level atoms are the shared state: every island imports this same module instance.
export const current = atom<TrackRef | null>(null);
export const state = atom<PlayerState>('idle');
/** Seconds into the preview. */
export const position = atom(0);
/** Preview length in seconds (30 until the element reports it). */
export const duration = atom(30);
export const attribution = atom<Attribution | null>(null);
export const error = atom<string | null>(null);
/**
 * Set when a preview plays to its end (a new object each time, so listeners fire for a repeat).
 * The home listening strip (H-01) uses it to advance to the next card.
 */
export const ended = atom<{ id: string } | null>(null);
/** The fade strategy in effect right now (may have degraded from the configured one). */
export const fade = atom<FadeStrategy>(DEFAULT_FADE);

export function normalize(input: TrackInput): TrackRef {
  return typeof input === 'string' ? { id: input } : input;
}
