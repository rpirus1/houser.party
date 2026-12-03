/**
 * HTTP layer of the admin API (P-01a, D59). A plain `Request` in, a plain `Response` out, so the
 * Worker route (`src/pages/api/admin/[...path].ts`) stays a few lines and the tests need no server.
 *
 *   GET /api/admin/curate          → { subgenres: [{ slug, name, summary }], target }
 *   GET /api/admin/curate/<slug>   → snapshot (tracks, summary, subgenre list)
 *   GET /api/admin/status          → { email, branch, fallback, tokenExpires? }
 *
 * Same shapes as the dev-only curation API (`src/lib/curate/handler.ts`), so the curation islands
 * read both. The Access check comes first and covers every path and method: a request that fails
 * it gets a bare 401, whatever it asked for (so an unknown URL does not reveal what exists).
 * Saving is P-01b.
 */
import { TARGET_APPROVED } from '../../core/curate';
import { CurateError } from '../curate/snapshot';
import { verifyAccessJwt, type AccessDeps } from './access';
import { createGitHubStore } from './github-store';

export const ADMIN_API = '/api/admin';

/** The Worker's vars (`wrangler.jsonc`) and secrets (`ADMIN_EMAILS`, `GITHUB_TOKEN`: dashboard). */
export interface AdminEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** A Worker secret: the allowed sign-in email(s), comma separated. Missing denies everything. */
  ADMIN_EMAILS?: string;
  GITHUB_REPO?: string;
  CURATION_BRANCH?: string;
  /** A Worker secret, set in the dashboard. */
  GITHUB_TOKEN?: string;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
};

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

/** The only answer to a failed Access check: nothing to learn from it. */
const unauthorized = () =>
  new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });

export async function handleAdminRequest(
  request: Request,
  env: AdminEnv,
  deps: AccessDeps = {},
): Promise<Response> {
  const user = await verifyAccessJwt(
    request.headers.get('cf-access-jwt-assertion'),
    {
      teamDomain: env.ACCESS_TEAM_DOMAIN ?? '',
      aud: env.ACCESS_AUD ?? '',
      adminEmails: env.ADMIN_EMAILS ?? '',
    },
    deps,
  );
  if (!user) return unauthorized();

  const path = new URL(request.url).pathname;
  const rest = path.slice(ADMIN_API.length).replace(/^\/+|\/+$/g, '');
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'method not allowed' }), {
      status: 405,
      headers: { ...JSON_HEADERS, Allow: 'GET' },
    });
  }

  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return json(503, { error: 'GitHub access is not configured (GITHUB_REPO, GITHUB_TOKEN).' });
  }
  const store = createGitHubStore({
    repo: env.GITHUB_REPO,
    token: env.GITHUB_TOKEN,
    branch: env.CURATION_BRANCH || 'curation',
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });

  try {
    if (rest === 'status') {
      await store.ping();
      const { name, fallback } = await store.ref();
      const tokenExpires = store.tokenExpires();
      return json(200, {
        email: user.email,
        branch: name,
        fallback,
        ...(tokenExpires ? { tokenExpires } : {}),
      });
    }
    if (rest === 'curate') {
      return json(200, { subgenres: await store.overview(), target: TARGET_APPROVED });
    }
    const m = /^curate\/([^/]+)$/.exec(rest);
    if (m?.[1]) return json(200, await store.snapshot(m[1]));
    return json(404, { error: 'Not found' });
  } catch (e) {
    if (e instanceof CurateError) return json(e.status, { error: e.message });
    return json(500, { error: 'unexpected error' });
  }
}
