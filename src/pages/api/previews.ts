import type { APIRoute } from 'astro';
import { knownPreviewIds } from '../../lib/content-ids';
import { servePreviews } from '../../lib/previews-route';

// SSR: runs in the Worker. Everything else on the site is static.
export const prerender = false;

/**
 * GET /api/previews?ids=dz:3135556,it:1440857786,dz:5|it:6 (see `servePreviews`).
 *
 * Only ids of tracks in the content are resolved; any other entry comes back in `missing` without
 * a provider call. The admin panel, which plays Deezer search hits, uses `/api/admin/previews`
 * behind the Access check. `astro dev` skips the check so the dev pages can try any id.
 */
export const GET: APIRoute = async ({ url }) =>
  servePreviews(url, import.meta.env.DEV ? {} : { known: await knownPreviewIds() });
