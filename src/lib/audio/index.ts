/**
 * Global audio controller: the one import islands use.
 *
 *   import { play, pause, useAudio } from '../lib/audio';
 *
 * Every island on a page imports this same module instance, so they share one engine and one set
 * of stores. The engine is created on first use in the browser, so importing this on the server
 * (islands are server-rendered once) touches nothing.
 */
import { createController, type Controller } from './controller';
import { isFadeStrategy } from './config';
import type { TrackInput } from './store';

export * from './store';
export { useAtom, useAudio } from './react';
export { FADE_IN_S, FADE_OUT_S, SEEK_STEP_S, DEFAULT_FADE, isFadeStrategy } from './config';
export type { FadeStrategy } from './config';

let controller: Controller | undefined;

function get(): Controller {
  if (controller) return controller;
  const fadeParam =
    typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('fade');
  controller = createController({
    mediaSession:
      typeof navigator !== 'undefined' && 'mediaSession' in navigator
        ? navigator.mediaSession
        : null,
    keyTarget: typeof window === 'undefined' ? null : window,
    // `?fade=cut|volume|gain` lets a phone try a strategy without a redeploy (dev pages use it).
    ...(isFadeStrategy(fadeParam) ? { fade: fadeParam } : {}),
  });
  return controller;
}

export const play = (ref: TrackInput, opts?: { startAt?: number }) => get().play(ref, opts);
export const pause = () => get().pause();
export const toggle = () => get().toggle();
export const seek = (seconds: number) => get().seek(seconds);
export const seekBy = (delta: number) => get().seekBy(delta);
export const stop = () => get().stop();
export const switchTo = (ref: TrackInput, opts?: { keepOffset?: boolean }) =>
  get().switchTo(ref, opts);
export const prefetch = (ids: string[]) => get().prefetch(ids);
export const preload = (ref: TrackInput) => get().preload(ref);
export const setFadeStrategy = (f: Parameters<Controller['setFadeStrategy']>[0]) =>
  get().setFadeStrategy(f);
