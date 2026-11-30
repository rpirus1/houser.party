/**
 * HTTP layer of the dev-only curation API (W1-12). Framework-free: it takes a plain request and
 * returns a plain response, so the Vite middleware and the tests share it.
 *
 *   GET  /api/dev/curate           → { subgenres: [{ slug, name, summary }], target }
 *   GET  /api/dev/curate/<slug>    → snapshot (tracks, summary, subgenre list)
 *   POST /api/dev/curate/<slug>    → body { id, action, version? } → the new snapshot (+ rank / moved)
 *   GET  /api/dev/curate/_search?q=…   → Deezer hits for "Add a track" (link, ISRC, id or text)
 *   POST /api/dev/curate/<slug>/tracks → body { deezer_id, approve?, confidence?, version? } → snapshot + added
 *
 * `version` is the token of the snapshot the page holds; if the file changed since, the write is
 * refused with 409 and `code: 'stale'` (the page offers a reload).
 *
 * Guards: `prod` makes every call a 404 (belt and braces: the middleware is not even registered
 * outside `astro dev`); writes need `Content-Type: application/json` (a cross-site form cannot
 * send that without a preflight) and a same-origin `Origin`, so a web page the curator happens to
 * have open cannot edit their files.
 */
import { TARGET_APPROVED, type CurateAction } from '../../core/curate';
import { SLUG_RE, CurateError, type CurateStore } from './store';

export const CURATE_API = '/api/dev/curate';

export interface ApiRequest {
  method: string;
  pathname: string;
  /** Raw query string without the `?`. */
  search?: string;
  headers: Readonly<Record<string, string | undefined>>;
  body: string;
}
export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const respond = (status: number, data: unknown): ApiResponse => ({
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  },
  body: JSON.stringify(data),
});

const fail = (status: number, message: string, code?: string) =>
  respond(status, code ? { error: message, code } : { error: message });

const NOTE_MAX = 500;
const RANK_MAX = 100_000;

/** Validates untrusted JSON into a `CurateAction`; throws `CurateError(400)` otherwise. */
export function parseAction(value: unknown): CurateAction {
  const bad = (m: string) => new CurateError(400, m);
  if (typeof value !== 'object' || value === null) throw bad('action must be an object');
  const a = value as Record<string, unknown>;
  switch (a['type']) {
    case 'approve': {
      const c = a['confidence'];
      if (c !== undefined && (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 1)) {
        throw bad('confidence must be a number from 0 to 1');
      }
      return c === undefined ? { type: 'approve' } : { type: 'approve', confidence: c };
    }
    case 'reject':
      return { type: 'reject' };
    case 'reset':
      return { type: 'reset' };
    case 'note': {
      const n = a['notes'];
      if (typeof n !== 'string' || n.length > NOTE_MAX) {
        throw bad(`notes must be text of at most ${NOTE_MAX} characters`);
      }
      // One line: the YAML stays diff-friendly.
      return { type: 'note', notes: n.replace(/\s+/g, ' ') };
    }
    case 'reorder': {
      const r = a['toRank'];
      if (typeof r !== 'number' || !Number.isInteger(r) || r < 1 || r > RANK_MAX) {
        throw bad('toRank must be a whole number from 1');
      }
      return { type: 'reorder', toRank: r };
    }
    case 'up':
      return { type: 'up' };
    case 'down':
      return { type: 'down' };
    case 'top':
      return { type: 'top' };
    case 'move': {
      const to = a['to'];
      if (typeof to !== 'string' || !SLUG_RE.test(to)) throw bad('"to" must be a subgenre slug');
      return { type: 'move', to };
    }
    default:
      throw bad('unknown action type');
  }
}

export function createCurateHandler(store: CurateStore, opts: { prod: boolean }) {
  return async function handle(req: ApiRequest): Promise<ApiResponse> {
    if (opts.prod) return fail(404, 'Not found');
    if (req.pathname !== CURATE_API && !req.pathname.startsWith(`${CURATE_API}/`)) {
      return fail(404, 'Not found');
    }
    const rest = req.pathname.slice(CURATE_API.length).replace(/^\/|\/$/g, '');

    try {
      if (req.method === 'GET') {
        if (rest === '_search') {
          const q = new URLSearchParams(req.search ?? '').get('q') ?? '';
          return respond(200, await store.search(q));
        }
        if (rest === '') {
          return respond(200, { subgenres: await store.overview(), target: TARGET_APPROVED });
        }
        return respond(200, await store.snapshot(rest));
      }

      if (req.method === 'POST' && rest !== '') {
        const origin = req.headers['origin'];
        if (origin !== undefined && new URL(origin).host !== req.headers['host']) {
          return fail(403, 'cross-origin request refused');
        }
        if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
          return fail(415, 'send application/json');
        }
        let json: unknown;
        try {
          json = JSON.parse(req.body);
        } catch {
          return fail(400, 'invalid JSON');
        }
        const sent = (json ?? {}) as Record<string, unknown>;
        const version = sent['version'];
        if (version !== undefined && (typeof version !== 'string' || version.length > 100)) {
          return fail(400, 'version must be the text token from the last snapshot');
        }
        const [slug, sub, ...extra] = rest.split('/');
        if (slug === undefined || extra.length > 0) return fail(404, 'Not found');
        if (sub === 'tracks') {
          const b = (json ?? {}) as Record<string, unknown>;
          const id = b['deezer_id'];
          if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
            return fail(400, 'deezer_id must be a positive integer');
          }
          const c = b['confidence'];
          if (c !== undefined && (typeof c !== 'number' || !(c >= 0 && c <= 1))) {
            return fail(400, 'confidence must be a number from 0 to 1');
          }
          return respond(
            200,
            await store.addTrack(slug, id, {
              approve: b['approve'] === true,
              version,
              ...(c === undefined ? {} : { confidence: c }),
            }),
          );
        }
        if (sub !== undefined) return fail(404, 'Not found');
        const { id, action } = (json ?? {}) as { id?: unknown; action?: unknown };
        if (typeof id !== 'string' || id === '') return fail(400, 'id is required');
        return respond(200, await store.act(slug, id, parseAction(action), { version }));
      }

      return fail(405, 'method not allowed');
    } catch (e) {
      if (e instanceof CurateError) return fail(e.status, e.message, e.code);
      return fail(500, e instanceof Error ? e.message : 'unexpected error');
    }
  };
}
