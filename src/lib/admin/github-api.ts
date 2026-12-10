/**
 * A thin GitHub REST client for the write side (P-01b): one place that adds the headers, never
 * puts the token or a response body into an error. The read side (`github-store.ts`) has its own
 * small copy of the same call for historical reasons (P-01a); both send the same headers.
 */
import { CurateError } from '../curate/snapshot';
import { isTransientStatus, retryingFetch, wasRead } from './retry';

const API = 'https://api.github.com';

export interface GhOptions {
  /** `owner/name` */
  repo: string;
  /** A fine-grained token. Never logged, never put in an error message. */
  token: string;
  fetch?: typeof fetch | undefined;
}

export interface Gh {
  readonly repo: string;
  /** `path` is relative to `/repos/<repo>`. */
  call(method: string, path: string, init?: { body?: unknown; accept?: string }): Promise<Response>;
  /** A JSON call that must succeed; any other status is a `CurateError(502)` naming `what`. */
  json<T>(method: string, path: string, what: string, body?: unknown): Promise<T>;
}

/** Never includes the token or the response body. */
export function ghFailed(what: string, res: Response): CurateError {
  // GitHub itself hiccuping (reads were already retried): say so, and say whether anything was at risk.
  if (isTransientStatus(res.status)) {
    return new CurateError(
      502,
      wasRead(res)
        ? `GitHub is not answering right now (${res.status}). Your changes are safe on the curation branch. Try again in a minute.`
        : `GitHub is not answering right now (${res.status}) while ${what}. The change may not have been saved: reload the page to check, then try again.`,
    );
  }
  return new CurateError(
    502,
    res.status === 401 || res.status === 403
      ? `GitHub refused the token (${res.status}) while ${what}. Check GITHUB_TOKEN, its expiry and its permissions.`
      : `GitHub answered ${res.status} while ${what}.`,
  );
}

/**
 * Writes GitHub's refusal to the Worker log (observability): the status and the `message` field
 * of its JSON answer, nothing else. Never the token, the request or the rest of the body.
 */
export async function logRefusal(what: string, res: Response): Promise<void> {
  let message = '';
  try {
    const body = (await res.clone().json()) as { message?: unknown };
    if (typeof body.message === 'string') message = body.message.slice(0, 300);
  } catch {
    // not JSON: the status alone is logged
  }
  console.error(`GitHub ${res.status} while ${what}${message ? `: ${message}` : ''}`);
}

export function createGh(opts: GhOptions): Gh {
  const doFetch = retryingFetch(opts.fetch ?? fetch);
  const call: Gh['call'] = (method, path, init = {}) =>
    doFetch(`${API}/repos/${opts.repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: init.accept ?? 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'houser-admin',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  return {
    repo: opts.repo,
    call,
    async json<T>(method: string, path: string, what: string, body?: unknown): Promise<T> {
      const res = await call(method, path, body === undefined ? {} : { body });
      if (!res.ok) {
        await logRefusal(what, res);
        throw ghFailed(what, res);
      }
      return (await res.json()) as T;
    },
  };
}
