/**
 * The page's one controller instance and its actions, without the React hooks: a script that is
 * not an island (the home listening strip, H-01) imports this so it does not pull in React.
 * Islands keep importing `./index`, which re-exports everything here.
 */
import { createController, type Controller } from './controller';
import { isFadeStrategy } from './config';
import type { TrackInput } from './store';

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
