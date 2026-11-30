/**
 * Client side of product analytics (W2-10, D9, D35). Fire-and-forget: `track()` never throws, never
 * returns anything to await and never touches the UI, so the endpoint being slow, failing or
 * blocked cannot affect the game.
 *
 * Privacy: nothing is read from or written to localStorage or cookies, and no id is sent. The
 * server adds a coarse country and a device class. Retention (D7) comes from the progress store
 * (W2-07), which exists for the product anyway: `DailyGame` derives "days since this device first
 * played" from it locally and passes only a coarse bucket (`0`, `1`, `2-6`, `7-29`, `30+`) as a
 * prop of `game_start`. This module never reads that store or any other storage, so the bucket is
 * the caller's to compute; there is no visitor id and no date (ePrivacy, D35).
 */
import type { EventName, EventProps } from '../core/analytics-event';

export const ENDPOINT = '/api/e';

/** Props a caller passes: the `path` is added here. */
export type TrackProps<E extends EventName> = Omit<EventProps[E], 'path'>;

type Sender = (url: string, body: string) => void;

/** `sendBeacon` survives page unloads; `fetch(keepalive)` is the fallback. Errors go nowhere. */
const send: Sender = (url, body) => {
  if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url, body)) return;
  void fetch(url, {
    method: 'POST',
    body,
    keepalive: true,
    headers: { 'Content-Type': 'text/plain' },
  }).catch(() => undefined);
};

/** Build the wire body: event name, current path without query or hash, and the props. */
export function eventBody<E extends EventName>(event: E, props: TrackProps<E>, path: string) {
  return JSON.stringify({ e: event, path, ...props });
}

export function track<E extends EventName>(
  event: E,
  ...[props]: Record<string, never> extends TrackProps<E>
    ? [props?: TrackProps<E>]
    : [props: TrackProps<E>]
): void {
  try {
    send(ENDPOINT, eventBody(event, (props ?? {}) as TrackProps<E>, location.pathname));
  } catch {
    // Analytics must never break the page.
  }
}
