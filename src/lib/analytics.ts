/**
 * Client side of product analytics (W2-10, D9, D35). Fire-and-forget: `track()` never throws, never
 * returns anything to await and never touches the UI, so the endpoint being slow, failing or
 * blocked cannot affect the game.
 *
 * Privacy: no cookie is used, nothing is written, and no id is sent. The one storage read is the
 * `houser:internal` flag that opening /admin sets on Ruslan's own devices (MET-01, D71), so his
 * visits can be hidden on the dashboard; visitors never have it. The
 * server adds a coarse country and a device class. Retention (D7) comes from the progress store
 * (W2-07), which exists for the product anyway: `DailyGame` derives "days since this device first
 * played" from it locally and passes only a coarse bucket (`0`, `1`, `2-6`, `7-29`, `30+`) as a
 * prop of `game_start`. This module never reads that store (only the internal flag above), so the
 * bucket is the caller's to compute; there is no visitor id and no date (ePrivacy, D35).
 */
import type { ContextProps, EventName, EventProps } from '../core/analytics-event';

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

/** Set on Ruslan's devices by the admin pages; read here and by BaseLayout's inline script. */
export const INTERNAL_FLAG = 'houser:internal';

/**
 * Facts about this browser sent with every event (MET-01, D71), each only when true: automated
 * (`navigator.webdriver`), the installed app, Ruslan's own device. BaseLayout's inline
 * `page_view` script repeats this in a few bytes; change both together.
 */
export function contextProps(): ContextProps {
  const out: ContextProps = {};
  try {
    if (navigator.webdriver) out.wd = true;
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone || matchMedia('(display-mode: standalone)').matches) out.app = true;
  } catch {
    // No navigator or matchMedia: nothing to add.
  }
  try {
    if (localStorage.getItem(INTERNAL_FLAG) === '1') out.int = true;
  } catch {
    // Storage blocked: not Ruslan's admin browser, then.
  }
  return out;
}

/** Build the wire body: event name, current path without query or hash, the props and the context. */
export function eventBody<E extends EventName>(
  event: E,
  props: TrackProps<E>,
  path: string,
  context: ContextProps = {},
) {
  return JSON.stringify({ e: event, path, ...props, ...context });
}

export function track<E extends EventName>(
  event: E,
  ...[props]: Record<string, never> extends TrackProps<E>
    ? [props?: TrackProps<E>]
    : [props: TrackProps<E>]
): void {
  try {
    send(
      ENDPOINT,
      eventBody(event, (props ?? {}) as TrackProps<E>, location.pathname, contextProps()),
    );
  } catch {
    // Analytics must never break the page.
  }
}
