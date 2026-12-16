/**
 * Small helpers shared by the public POST routes (`/api/e`, `/api/flag`).
 */

/** Read at most `maxBytes` of the body as text; `null` when it is longer. */
export async function readCapped(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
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
 * True when the request's `Origin` (else `Referer`) is this host. It stops other sites' pages, not
 * a script that forges the header; volume is the job of the Cloudflare rate-limit rule (D35).
 */
export function isSameOrigin(request: Request): boolean {
  const host = new URL(request.url).host;
  const from = request.headers.get('origin') ?? request.headers.get('referer');
  if (!from) return false;
  try {
    return new URL(from).host === host;
  } catch {
    return false;
  }
}

/** A bodyless (or `{ error }`) reply for the POST routes: never cached, never indexed. */
export function reply(status: number, error?: string, extra: Record<string, string> = {}) {
  return new Response(error ? JSON.stringify({ error }) : null, {
    status,
    headers: {
      ...(error ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      ...extra,
    },
  });
}

/** `405` with `Allow: POST`, for any other method on a POST route. */
export const postOnly = () => reply(405, 'POST only', { Allow: 'POST' });
