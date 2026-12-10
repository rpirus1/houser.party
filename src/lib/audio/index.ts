/**
 * Global audio controller: the one import islands use.
 *
 *   import { play, pause, useAudio } from '../lib/audio';
 *
 * Every island on a page imports this same module instance, so they share one engine and one set
 * of stores. The engine is created on first use in the browser, so importing this on the server
 * (islands are server-rendered once) touches nothing. Code outside React imports `./engine`
 * and `./store` directly, so it does not pull in React.
 */
export * from './store';
export * from './engine';
export { useAtom, useAudio } from './react';
export { FADE_IN_S, FADE_OUT_S, SEEK_STEP_S, DEFAULT_FADE, isFadeStrategy } from './config';
export type { FadeStrategy } from './config';
