/**
 * HTTP layer of the admin API (P-01a, D59). A plain `Request` in, a plain `Response` out, so the
 * Worker route (`src/pages/api/admin/[...path].ts`) stays a few lines and the tests need no server.
 *
 *   GET /api/admin/curate          → { subgenres: [{ slug, name, summary }], target }
 *   GET /api/admin/curate/<slug>   → snapshot (tracks, summary, subgenre list)
 *   GET /api/admin/flags           → { flags } open "Wrong subgenre?" flags grouped by track (G-01)
 *   GET /api/admin/flags/count     → { open }                                (the nav)
 *   POST /api/admin/flags/<track>/resolve → marks that track's open flags handled → { resolved }
 *   GET /api/admin/previews?ids=…   → previews of any Deezer/iTunes id (the public route: content only)
 *   GET /api/admin/metrics?days=&bots=&mine=&fresh → the metrics dashboard model (MET-01, D72)
 *   GET /api/admin/status          → { email, branch, fallback, tokenExpires? }
 *   GET /api/admin/curate/_search?q=…         → Deezer hits for "Add a track"
 *   POST /api/admin/curate/<slug>             → { id, action, version? } → snapshot (+ rank / moved)
 *   POST /api/admin/curate/<slug>/tracks      → { deezer_id, approve?, confidence?, version? }
 *   GET  /api/admin/publish         → what changed, the diff link, the open PR
 *   GET  /api/admin/publish/count   → { unpublished }                       (the bar)
 *   GET  /api/admin/publish/checks  → { checks } of the open PR's head      (polled by the screen)
 *   POST /api/admin/publish         → opens the PR, or reuses the open one
 *   POST /api/admin/publish/merge   → merges it, only if `ci` and `lighthouse` are green
 *   POST /api/admin/publish/discard → { expected } resets `curation` to `main`
 *   POST /api/admin/candidates      → { slug, mode, text? } starts the Find-candidates workflow → { requestId }
 *   GET  /api/admin/candidates?request=<id> → { state, runUrl?, result? }
 *   GET  /api/admin/sources/<slug>  → { playlists }  (saved Deezer playlists, D63)
 *   POST /api/admin/sources/<slug>  → { add: <link or id> } or { remove: <id> } → { playlists }
 *
 * Same shapes as the dev-only curation API (`src/lib/curate/handler.ts`), so the curation islands
 * read both. The Access check comes first and covers every path and method: a request that fails
 * it gets a bare 401, whatever it asked for (so an unknown URL does not reveal what exists).
 * Writes (P-01b, D60) go to the `curation` branch as commits; Publish merges it. Like the dev API,
 * a write needs `Content-Type: application/json` and a same-origin `Origin`, so a page the curator
 * happens to have open cannot edit their files.
 */
import { TARGET_APPROVED } from '../../core/curate';
import { createFetchDeezerClient, createDeezerLookup } from '../curate/deezer-lookup';
import { parseAction } from '../curate/action';
import { CurateError, SLUG_RE } from '../curate/snapshot';
import { verifyAccessJwt, type AccessDeps } from './access';
import { createGitHubWriter } from './github-writer';
import {
  LINK_ERROR,
  parseSourceInput,
  resolveShortLink,
  type SourceKind,
} from '../curate/deezer-links';
import { createCandidates, lookupSource, validateStart } from './candidates';
import { createPublisher } from './publish';
import { countOpenFlags, listOpenFlags, resolveTrackFlags, type TrackInfo } from './flags';
import { MetricsError, loadMetrics, type MetricsDeps, type MetricsEnv } from './metrics';

export const ADMIN_API = '/api/admin';

/** The Worker's vars (`wrangler.jsonc`) and secrets (`ADMIN_EMAILS`, `GITHUB_TOKEN`: dashboard). */
export interface AdminEnv extends MetricsEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** A Worker secret: the allowed sign-in email(s), comma separated. Missing denies everything. */
  ADMIN_EMAILS?: string;
  GITHUB_REPO?: string;
  CURATION_BRANCH?: string;
  /** A Worker secret, set in the dashboard. */
  GITHUB_TOKEN?: string;
  /** Optional: the User-Agent for Deezer calls (D12). */
  HOUSER_USER_AGENT?: string;
  /** D1 database `houser` (flags, G-01). */
  DB?: D1Database;
}

/** What the Worker route adds to the Access dependencies. */
export interface AdminDeps extends AccessDeps {
  /**
   * Local dev only (`astro dev`): skip the Access check so `/admin` can be tried without a
   * Cloudflare token. The route sets it from `import.meta.env.DEV`, which is false in every build.
   */
  devBypass?: boolean;
  /** Title and artist for a flagged track id (from `content/tracks`); loaded only for the flags list. */
  loadTrackInfo?: () => Promise<(id: string) => TrackInfo | undefined>;
  /** `GET /api/admin/previews`: resolves any provider id (see `servePreviews`). */
  servePreviews?: (url: URL) => Promise<Response>;
  /** Clock, memory cache and the dev-only fixture for `GET /api/admin/metrics`. */
  metrics?: Pick<MetricsDeps, 'now' | 'cache' | 'fixture'>;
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
  deps: AdminDeps = {},
): Promise<Response> {
  const user = deps.devBypass
    ? { email: 'dev@localhost' }
    : await verifyAccessJwt(
        request.headers.get('cf-access-jwt-assertion'),
        {
          teamDomain: env.ACCESS_TEAM_DOMAIN ?? '',
          aud: env.ACCESS_AUD ?? '',
          adminEmails: env.ADMIN_EMAILS ?? '',
        },
        deps,
      );
  if (!user) return unauthorized();

  const url = new URL(request.url);
  const rest = url.pathname.slice(ADMIN_API.length).replace(/^\/+|\/+$/g, '');
  const method = request.method;

  // Previews of any track, Deezer search hits included; the public route plays only content ids.
  if (rest === 'previews') {
    if (method !== 'GET') return json(405, { error: 'GET only' });
    return deps.servePreviews ? deps.servePreviews(url) : json(404, { error: 'Not found' });
  }
  if (method !== 'GET' && method !== 'POST') {
    return new Response(JSON.stringify({ error: 'method not allowed' }), {
      status: 405,
      headers: { ...JSON_HEADERS, Allow: 'GET, POST' },
    });
  }

  // Metrics come from Analytics Engine: no GitHub either (MET-01).
  if (rest === 'metrics') {
    if (method !== 'GET') return json(405, { error: 'GET only' });
    try {
      const { model, cached, via } = await loadMetrics(url, env, deps.metrics);
      return json(200, { ...model, cached, via });
    } catch (e) {
      if (e instanceof MetricsError) return json(e.status, { error: e.message });
      return json(502, { error: 'Analytics could not be read. Try again in a minute.' });
    }
  }

  // Flags live in D1: they need neither GitHub nor the curation branch.
  if (rest === 'flags' || rest.startsWith('flags/'))
    return handleFlags(rest, method, request, env, deps);

  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return json(503, { error: 'GitHub access is not configured (GITHUB_REPO, GITHUB_TOKEN).' });
  }
  const common = {
    repo: env.GITHUB_REPO,
    token: env.GITHUB_TOKEN,
    branch: env.CURATION_BRANCH || 'curation',
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  };
  const writer = createGitHubWriter({
    ...common,
    lookup: createDeezerLookup(
      createFetchDeezerClient(deps.fetch ?? fetch, env.HOUSER_USER_AGENT || undefined),
    ),
  });
  const publisher = createPublisher(common);
  const candidates = createCandidates({
    repo: common.repo,
    token: common.token,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });

  try {
    if (method === 'POST') {
      const origin = request.headers.get('origin');
      if (origin !== null && new URL(origin).host !== url.host) {
        return json(403, { error: 'cross-origin request refused' });
      }
      if (
        !(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')
      ) {
        return json(415, { error: 'send application/json' });
      }
      let sent: Record<string, unknown>;
      try {
        sent = ((await request.json()) ?? {}) as Record<string, unknown>;
      } catch {
        return json(400, { error: 'invalid JSON' });
      }

      if (rest === 'publish') return json(200, await publisher.open());
      if (rest === 'publish/merge') return json(200, await publisher.merge());
      if (rest === 'publish/discard') {
        const n = sent['expected'];
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) {
          return json(400, { error: 'expected must be the number of unpublished changes' });
        }
        await publisher.discard(n);
        return json(200, { discarded: n });
      }

      if (rest === 'candidates') {
        const started = await candidates.start(validateStart(sent));
        return json(202, started);
      }
      const src = /^sources\/([^/]+)$/.exec(rest);
      if (src?.[1]) {
        const slug = src[1];
        if (!SLUG_RE.test(slug) || slug.startsWith('_')) return json(404, { error: 'Not found' });
        // "kind" is the curator's choice for a bare id (default playlist); links carry their own.
        const chosen = sent['kind'];
        if (chosen !== undefined && chosen !== 'playlist' && chosen !== 'album') {
          return json(400, { error: 'kind must be "playlist" or "album"' });
        }
        const bareKind: SourceKind = chosen ?? 'playlist';
        if (typeof sent['remove'] === 'number' && Number.isInteger(sent['remove'])) {
          return json(200, {
            playlists: await writer.editSources(slug, {
              remove: { kind: bareKind, id: sent['remove'] },
            }),
          });
        }
        const input = sent['add'];
        if (typeof input !== 'string' || input.length > 600) {
          return json(400, { error: LINK_ERROR });
        }
        const parsed = parseSourceInput(input);
        if (!parsed.ok) return json(400, { error: parsed.message });
        const ua = env.HOUSER_USER_AGENT || undefined;
        let kind: SourceKind;
        let id: number;
        if ('short' in parsed) {
          const r = await resolveShortLink(deps.fetch ?? fetch, parsed.short, ua);
          if (!r.ok) return json(400, { error: r.message });
          ({ kind, id } = r);
        } else {
          kind = parsed.kind ?? bareKind;
          id = parsed.id;
        }
        const info = await lookupSource(deps.fetch ?? fetch, kind, id, ua);
        const playlists = await writer.editSources(slug, {
          add: { kind, id: info.id, title: info.title },
        });
        return json(200, {
          playlists,
          added: { kind, id: info.id, title: info.title, tracks: info.tracks },
        });
      }

      if (rest.startsWith('compare/')) {
        const side = sent['side'];
        const track = sent['track'];
        const v = sent['version'];
        if (side !== 'a' && side !== 'b') return json(400, { error: 'side must be "a" or "b"' });
        if (track !== null && (typeof track !== 'string' || track === '' || track.length > 200)) {
          return json(400, { error: 'track must be a track id, or null to follow #1' });
        }
        if (v !== undefined && (typeof v !== 'string' || v.length > 100)) {
          return json(400, { error: 'version must be the text token from the last list' });
        }
        return json(
          200,
          await writer.setCompareTrack(rest.slice('compare/'.length), side, track, { version: v }),
        );
      }

      const version = sent['version'];
      if (version !== undefined && (typeof version !== 'string' || version.length > 100)) {
        return json(400, { error: 'version must be the text token from the last snapshot' });
      }
      const m = /^curate\/([^/]+)(?:\/(tracks))?$/.exec(rest);
      if (!m?.[1] || !SLUG_RE.test(m[1])) return json(404, { error: 'Not found' });
      const slug = m[1];
      if (m[2] === 'tracks') {
        const id = sent['deezer_id'];
        if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
          return json(400, { error: 'deezer_id must be a positive integer' });
        }
        const c = sent['confidence'];
        if (c !== undefined && (typeof c !== 'number' || !(c >= 0 && c <= 1))) {
          return json(400, { error: 'confidence must be a number from 0 to 1' });
        }
        return json(
          200,
          await writer.addTrack(slug, id, {
            approve: sent['approve'] === true,
            version,
            ...(c === undefined ? {} : { confidence: c }),
          }),
        );
      }
      const trackId = sent['id'];
      if (typeof trackId !== 'string' || trackId === '')
        return json(400, { error: 'id is required' });
      return json(200, await writer.act(slug, trackId, parseAction(sent['action']), { version }));
    }

    if (rest === 'status') {
      const store = await writer.reader();
      await store.ping();
      const { name } = await store.ref();
      const tokenExpires = store.tokenExpires();
      return json(200, {
        email: user.email,
        branch: name,
        fallback: name === 'main',
        ...(tokenExpires ? { tokenExpires } : {}),
      });
    }
    if (rest === 'curate') {
      return json(200, { subgenres: await writer.overview(), target: TARGET_APPROVED });
    }
    if (rest === 'curate/_search') {
      return json(200, await writer.search(url.searchParams.get('q') ?? ''));
    }
    const m = /^curate\/([^/]+)$/.exec(rest);
    if (m?.[1]) return json(200, await writer.snapshot(m[1]));
    if (rest === 'candidates') {
      return json(200, await candidates.status(url.searchParams.get('request') ?? ''));
    }
    const srcGet = /^sources\/([^/]+)$/.exec(rest);
    if (srcGet?.[1]) {
      if (!SLUG_RE.test(srcGet[1]) || srcGet[1].startsWith('_'))
        return json(404, { error: 'Not found' });
      return json(200, { playlists: await writer.sources(srcGet[1]) });
    }
    if (rest === 'compare') return json(200, { rows: await writer.compareRows() });
    if (rest === 'publish') return json(200, await publisher.state());
    if (rest === 'publish/count') return json(200, { unpublished: await publisher.unpublished() });
    if (rest === 'publish/checks') return json(200, { checks: await publisher.checks() });
    return json(404, { error: 'Not found' });
  } catch (e) {
    if (e instanceof CurateError) {
      return json(e.status, e.code ? { error: e.message, code: e.code } : { error: e.message });
    }
    return json(500, { error: 'unexpected error' });
  }
}

// -------------------------------------------------------------------------------------- flags

/** `flags`, `flags/count` and `flags/<track>/resolve` (G-01). Access has already been checked. */
async function handleFlags(
  rest: string,
  method: string,
  request: Request,
  env: AdminEnv,
  deps: AdminDeps,
): Promise<Response> {
  const db = env.DB;
  if (!db) return json(503, { error: 'The database is not available.' });
  try {
    if (method === 'GET' && rest === 'flags') {
      return json(200, { flags: await listOpenFlags(db, await deps.loadTrackInfo?.()) });
    }
    if (method === 'GET' && rest === 'flags/count') {
      return json(200, { open: await countOpenFlags(db) });
    }
    const m = /^flags\/([^/]+)\/resolve$/.exec(rest);
    if (method === 'POST' && m?.[1]) {
      const origin = request.headers.get('origin');
      if (origin !== null && new URL(origin).host !== new URL(request.url).host) {
        return json(403, { error: 'cross-origin request refused' });
      }
      if (
        !(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')
      ) {
        return json(415, { error: 'send application/json' });
      }
      return json(200, { resolved: await resolveTrackFlags(db, decodeURIComponent(m[1])) });
    }
    return json(404, { error: 'Not found' });
  } catch {
    return json(503, { error: 'The database could not answer.' });
  }
}
