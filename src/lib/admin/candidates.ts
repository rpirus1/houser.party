/**
 * "Find candidates" from the admin (P-01d): the Worker only STARTS the GitHub workflow and reads
 * back how it went. The search itself (Deezer, throttled, minutes long) runs in
 * `.github/workflows/find-candidates.yml`, which commits to the `curation` branch.
 *
 *   start()   POST …/actions/workflows/find-candidates.yml/dispatches  (204, no run id in the answer)
 *   status()  finds the run by the `request_id` the workflow puts in its run name, then, once it
 *             succeeded, reads the `find-candidates-result` artifact (a one-file zip) for the summary.
 *
 * Subrequests: start 1; status 1 while the run is waiting or running, 4 when it is done.
 */
import { CurateError, SLUG_RE } from '../curate/snapshot';
import { FIND_MODES, MAX_LIST_LINES, type FindMode, type FindResult } from '../curate/find-result';
import type { SourceKind } from '../curate/deezer-links';
import { createGh, ghFailed, logRefusal, type Gh } from './github-api';

export const WORKFLOW_FILE = 'find-candidates.yml';
export const RESULT_ARTIFACT = 'find-candidates-result';
export const MAX_LIST_CHARS = 20000;
const REQUEST_ID_RE = /^[a-z0-9]{8,32}$/;

export interface FindStart {
  slug: string;
  mode: FindMode;
  text?: string | undefined;
}

export type FindState =
  | { state: 'waiting' | 'running'; runUrl?: string }
  | { state: 'done'; runUrl: string; result?: FindResult }
  | { state: 'failed'; runUrl: string; conclusion: string };

export interface CandidatesOptions {
  repo: string;
  token: string;
  fetch?: typeof fetch | undefined;
  /** For tests: the request id the next start() uses. */
  newId?: () => string;
}

/** Throws a 400 CurateError for anything the dispatch must not carry. */
export function validateStart(sent: Record<string, unknown>): FindStart {
  const slug = sent['slug'];
  if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 80) {
    throw new CurateError(400, 'slug must be a subgenre slug');
  }
  const mode = sent['mode'];
  if (typeof mode !== 'string' || !(FIND_MODES as readonly string[]).includes(mode)) {
    throw new CurateError(400, `mode must be one of ${FIND_MODES.join(', ')}`);
  }
  const text = sent['text'];
  if (mode !== 'list') {
    if (text !== undefined && text !== '') throw new CurateError(400, 'text is only for mode list');
    return { slug, mode: mode as FindMode };
  }
  if (typeof text !== 'string' || text.trim() === '') {
    throw new CurateError(400, 'Paste at least one "Artist – Title" line.');
  }
  if (text.length > MAX_LIST_CHARS) {
    throw new CurateError(400, `The list is too long (limit ${MAX_LIST_CHARS} characters).`);
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '').length;
  if (lines > MAX_LIST_LINES) {
    throw new CurateError(400, `At most ${MAX_LIST_LINES} lines per list; this one has ${lines}.`);
  }
  return { slug, mode: 'list', text };
}

function randomId(): string {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return [...b]
    .map((x) => x.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

export function createCandidates(opts: CandidatesOptions) {
  const gh: Gh = createGh(opts);

  return {
    /** Dispatches the workflow; returns the id `status()` finds the run by. */
    async start(req: FindStart): Promise<{ requestId: string }> {
      const requestId = (opts.newId ?? randomId)();
      const res = await gh.call('POST', `/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
        body: {
          ref: 'main',
          inputs: {
            subgenre: req.slug,
            mode: req.mode,
            list_text: req.text ?? '',
            request_id: requestId,
          },
        },
      });
      if (res.status === 404 || res.status === 422) {
        await logRefusal('starting the find-candidates workflow', res);
        throw new CurateError(
          502,
          `GitHub could not start the ${WORKFLOW_FILE} workflow (${res.status}). It must exist on main, and the token needs the Actions permission.`,
        );
      }
      if (!res.ok) {
        await logRefusal('starting the find-candidates workflow', res);
        throw ghFailed('starting the find-candidates workflow', res);
      }
      return { requestId };
    },

    async status(requestId: string): Promise<FindState> {
      if (!REQUEST_ID_RE.test(requestId)) throw new CurateError(400, 'bad request id');
      const list = await gh.json<{
        workflow_runs?: {
          id: number;
          status: string;
          conclusion: string | null;
          html_url: string;
          display_title?: string;
          name?: string;
        }[];
      }>(
        'GET',
        `/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=30`,
        'looking for the find-candidates run',
      );
      const run = (list.workflow_runs ?? []).find((r) =>
        `${r.display_title ?? ''} ${r.name ?? ''}`.includes(requestId),
      );
      // Dispatch is asynchronous: for a few seconds there is no run yet.
      if (!run) return { state: 'waiting' };
      if (run.status !== 'completed') {
        return {
          state: run.status === 'in_progress' ? 'running' : 'waiting',
          runUrl: run.html_url,
        };
      }
      if (run.conclusion !== 'success') {
        return { state: 'failed', runUrl: run.html_url, conclusion: run.conclusion ?? 'unknown' };
      }
      const result = await readResult(run.id);
      return { state: 'done', runUrl: run.html_url, ...(result ? { result } : {}) };
    },
  };

  async function readResult(runId: number): Promise<FindResult | undefined> {
    const arts = await gh.json<{ artifacts?: { id: number; name: string; expired?: boolean }[] }>(
      'GET',
      `/actions/runs/${runId}/artifacts`,
      'reading the find-candidates result',
    );
    const art = (arts.artifacts ?? []).find((a) => a.name === RESULT_ARTIFACT && !a.expired);
    if (!art) return undefined;
    // 302 to a short-lived blob URL; fetch follows it and drops the Authorization header.
    const res = await gh.call('GET', `/actions/artifacts/${art.id}/zip`);
    if (!res.ok) {
      await logRefusal('downloading the find-candidates result', res);
      return undefined;
    }
    try {
      const text = await unzipSingleFile(await res.arrayBuffer());
      return JSON.parse(text) as FindResult;
    } catch {
      return undefined;
    }
  }
}

/**
 * The text of the first file of a zip. Reads the central directory (upload-artifact writes sizes
 * after the data, so the local header cannot be trusted), then inflates with the platform's
 * DecompressionStream. Handles stored (0) and deflated (8) entries.
 */
export async function unzipSingleFile(buf: ArrayBuffer): Promise<string> {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const cd = v.getUint32(eocd + 16, true);
  if (v.getUint32(cd, true) !== 0x02014b50) throw new Error('bad central directory');
  const method = v.getUint16(cd + 10, true);
  const csize = v.getUint32(cd + 20, true);
  const local = v.getUint32(cd + 42, true);
  if (v.getUint32(local, true) !== 0x04034b50) throw new Error('bad local header');
  const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
  const data = u8.slice(start, start + csize);
  if (method === 0) return new TextDecoder().decode(data);
  if (method !== 8) throw new Error('unsupported compression');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

export interface SourceInfo {
  kind: SourceKind;
  id: number;
  title: string;
  tracks: number;
}

/**
 * Checks a playlist or album id with Deezer (`/playlist/{id}`, `/album/{id}`) before it is saved,
 * and returns its title so the panel can show what was added. One subrequest.
 */
export async function lookupSource(
  doFetch: typeof fetch,
  kind: SourceKind,
  id: number,
  userAgent?: string,
): Promise<SourceInfo> {
  let res: Response;
  try {
    res = await doFetch(`https://api.deezer.com/${kind}/${id}`, {
      headers: userAgent ? { 'User-Agent': userAgent } : {},
    });
  } catch {
    throw new CurateError(502, `Could not reach Deezer to check the ${kind}. Try again.`);
  }
  if (!res.ok) throw new CurateError(502, `Deezer answered ${res.status} for that ${kind}.`);
  const body = (await res.json().catch(() => null)) as {
    title?: string;
    nb_tracks?: number;
    public?: boolean;
    error?: unknown;
  } | null;
  if (!body || body.error || typeof body.title !== 'string' || body.title === '') {
    throw new CurateError(404, `Deezer has no ${kind} ${id}. Check the link.`);
  }
  if (kind === 'playlist' && body.public === false) {
    throw new CurateError(422, 'That playlist is private on Deezer. Make it public, then add it.');
  }
  return { kind, id, title: body.title.slice(0, 120), tracks: body.nb_tracks ?? 0 };
}
