import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { MAX_BODY_BYTES, handleEvent } from '../../core/analytics-event';
import { postOnly, readCapped, reply } from '../../lib/http-body';

// SSR: runs in the Worker (W2-10, D35). Everything else on the site is static.
export const prerender = false;

/**
 * POST /api/e: one analytics event from the browser (`navigator.sendBeacon`, `text/plain`).
 *
 * Only what `handleEvent` returns is written: the event, a path, a few game fields, coarse labels
 * (bot or human, visit source, installed app), a coarse
 * country and a device class. No IP, no user agent string, no id. Answers 204 on success; with no
 * `EVENTS` binding (local dev, preview, tests) the event is validated and dropped.
 */
export const POST: APIRoute = async ({ request }) => {
  // Country and network number come from Cloudflare; only coarse labels derived from them are stored.
  const cf = (request as Request & { cf?: { country?: string; asn?: number } }).cf;
  const decision = handleEvent({
    method: request.method,
    host: new URL(request.url).host,
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    contentLength: request.headers.get('content-length'),
    contentType: request.headers.get('content-type'),
    body: await readCapped(request, MAX_BODY_BYTES),
    userAgent: request.headers.get('user-agent'),
    country: cf?.country,
    asn: cf?.asn,
  });
  if (decision.status !== 204) return reply(decision.status, decision.error);

  try {
    env.EVENTS?.writeDataPoint(decision.point);
  } catch {
    // Analytics must never turn into an error for the visitor.
  }
  return reply(204);
};

/** Everything else is 405, with `Allow`. */
export const ALL: APIRoute = postOnly;
