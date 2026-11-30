import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { MAX_BODY_BYTES, handleEvent } from '../../core/analytics-event';

// SSR: runs in the Worker (W2-10, D33). Everything else on the site is static.
export const prerender = false;

const reply = (status: number, error?: string) =>
  new Response(error ? JSON.stringify({ error }) : null, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });

/** Read at most `MAX_BODY_BYTES` of the body as text; null when it is longer. */
async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * POST /api/e: one analytics event from the browser (`navigator.sendBeacon`, `text/plain`).
 *
 * Only what `handleEvent` returns is written: the event, a path, a few game fields, a coarse
 * country and a device class. No IP, no user agent string, no id. Answers 204 on success; with no
 * `EVENTS` binding (local dev, preview, tests) the event is validated and dropped.
 */
export const POST: APIRoute = async ({ request }) => {
  const decision = handleEvent({
    method: request.method,
    host: new URL(request.url).host,
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    contentLength: request.headers.get('content-length'),
    contentType: request.headers.get('content-type'),
    body: await readCapped(request),
    userAgent: request.headers.get('user-agent'),
    country: (request as Request & { cf?: { country?: string } }).cf?.country,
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
export const ALL: APIRoute = () =>
  new Response(JSON.stringify({ error: 'POST only' }), {
    status: 405,
    headers: { Allow: 'POST', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
