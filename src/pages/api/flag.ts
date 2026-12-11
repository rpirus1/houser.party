import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getCollection } from 'astro:content';
import { MAX_FLAG_BODY_BYTES, parseFlag } from '../../core/flag';
import { publishedOnly } from '../../core/content-schema';
import { SHOW_DRAFTS } from '../../lib/site-config';

// SSR: runs in the Worker (G-01, D65). Everything else on the site is static.
export const prerender = false;

const reply = (status: number, error?: string) =>
  new Response(error ? JSON.stringify({ error }) : null, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });

/** Read at most `MAX_FLAG_BODY_BYTES` of the body as text; null when it is longer. */
async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_FLAG_BODY_BYTES) {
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

/** The slugs of the published subgenres (bundled content, no I/O), the same set the game offers. */
async function knownSlugs(): Promise<string[]> {
  return publishedOnly(await getCollection('subgenres'), SHOW_DRAFTS).map((e) => e.id);
}

/**
 * POST /api/flag: one "Wrong subgenre?" flag, `{ track, labelled, suggested, source, date }`.
 *
 * Same-origin only (as /api/e). Stores one row in D1 (`track_flag`): the five fields and a
 * timestamp. No IP, no user agent, no id. 204 on success, 400 on bad input, 503 if D1 fails.
 */
export const POST: APIRoute = async ({ request }) => {
  const host = new URL(request.url).host;
  const from = request.headers.get('origin') ?? request.headers.get('referer');
  const fromHost = (() => {
    try {
      return from ? new URL(from).host : null;
    } catch {
      return null;
    }
  })();
  if (fromHost !== host) return reply(403, 'cross-origin');

  const body = await readCapped(request);
  if (body === null) return reply(413, 'body too large');
  const parsed = parseFlag(body, await knownSlugs());
  if (!parsed.ok) return reply(400, parsed.error);

  const { track, labelled, suggested, source, date } = parsed.flag;
  try {
    await env.DB.prepare(
      'INSERT INTO track_flag (track_id, labelled, suggested, source, game_date) VALUES (?1, ?2, ?3, ?4, ?5)',
    )
      .bind(track, labelled, suggested, source, date)
      .run();
  } catch {
    return reply(503, 'could not save the flag');
  }
  return reply(204);
};

/** Everything else is 405, with `Allow`. */
export const ALL: APIRoute = () =>
  new Response(JSON.stringify({ error: 'POST only' }), {
    status: 405,
    headers: { Allow: 'POST', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
