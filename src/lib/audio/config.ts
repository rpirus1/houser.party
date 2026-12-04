/**
 * Audio controller settings (W1-11).
 *
 * FADE STRATEGY is the one switch (decision D24, amended by D27). Change `DEFAULT_FADE` to change
 * it for everybody, or add `?fade=cut|volume|gain` to a dev page URL to try one on a phone.
 *
 *  - `gain`   crossOrigin="anonymous" element -> MediaElementSource -> GainNode, linear ramps.
 *             Default. Needs the CDN to send CORS headers (Deezer and iTunes both do, D24).
 *  - `volume` ramps `audio.volume` in small steps. Does nothing on iOS (read-only there).
 *  - `cut`    no fades: clean start and stop. No Web Audio, no crossOrigin. The iOS fallback.
 *
 * At runtime the controller only ever degrades gain -> volume -> cut (e.g. no AudioContext, the
 * graph cannot be built, or the element keeps failing with CORS on).
 */
export type FadeStrategy = 'gain' | 'volume' | 'cut';

export const DEFAULT_FADE: FadeStrategy = 'gain';

/** Seconds. Short enough that a tap feels instant, long enough to hide the click. */
export const FADE_IN_S = 0.12;
export const FADE_OUT_S = 0.2;
/** Arrow-key / lock-screen seek step, seconds. */
export const SEEK_STEP_S = 5;
/** A resolved URL with less than this left is re-resolved before use (server serves >= 180 s). */
export const FRESH_MARGIN_MS = 20_000;
/** Paused-but-kept elements (for fast A/B switching). Older ones are released. */
export const MAX_CHANNELS = 3;
/** Wait this long to batch several `prefetch()` calls (islands mounting together) into one request. */
export const PREFETCH_DELAY_MS = 50;
/** Wait before the one retry when a preview lookup fails or comes back empty. */
export const RETRY_DELAY_MS = 600;
/** Max ids per `/api/previews` call (mirrors `MAX_IDS` in `preview-provider.ts`). */
export const MAX_BATCH = 10;

export function isFadeStrategy(v: unknown): v is FadeStrategy {
  return v === 'gain' || v === 'volume' || v === 'cut';
}
