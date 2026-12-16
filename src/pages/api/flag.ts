import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getCollection } from 'astro:content';
import { MAX_FLAG_BODY_BYTES, parseFlag } from '../../core/flag';
import { publishedOnly } from '../../core/content-schema';
import { knownTrackIds } from '../../lib/content-ids';
import { isSameOrigin, postOnly, readCapped, reply } from '../../lib/http-body';
import { SHOW_DRAFTS } from '../../lib/site-config';

// SSR: runs in the Worker (G-01, D65). Everything else on the site is static.
export const prerender = false;

/** The slugs of the published subgenres (bundled content, no I/O), the same set the game offers. */
async function knownSlugs(): Promise<string[]> {
  return publishedOnly(await getCollection('subgenres'), SHOW_DRAFTS).map((e) => e.id);
}

/**
 * POST /api/flag: one "Wrong subgenre?" flag, `{ track, labelled, suggested, source, date }`.
 *
 * Same-origin only (as /api/e), and only for a track in the content. Stores one row in D1
 * (`track_flag`): the five fields and a timestamp. No IP, no user agent, no id. 204 on success,
 * 400 on bad input, 503 if D1 fails.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!isSameOrigin(request)) return reply(403, 'cross-origin');

  const body = await readCapped(request, MAX_FLAG_BODY_BYTES);
  if (body === null) return reply(413, 'body too large');
  const parsed = parseFlag(body, await knownSlugs());
  if (!parsed.ok) return reply(400, parsed.error);

  const { track, labelled, suggested, source, date } = parsed.flag;
  if (!(await knownTrackIds()).has(track)) return reply(400, 'unknown track');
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
export const ALL: APIRoute = postOnly;
