/**
 * Client side of product analytics (W2-10, D9, D33). Fire-and-forget: `track()` never throws, never
 * returns anything to await and never touches the UI, so the endpoint being slow, failing or
 * blocked cannot affect the game.
 *
 * Privacy: nothing is read from or written to localStorage or cookies, and no id is sent. The
 * server adds a coarse country and a device class. Retention (D7) will come from W2-07's progress
 * store, which exists for the product anyway.
 * TODO(W2-07): when the progress store lands, derive "returned on day N" from it locally and send
 * at most a coarse bucket with `game_start`; do not add a visitor id to the events (ePrivacy, D33).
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
