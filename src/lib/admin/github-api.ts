/**
 * A thin GitHub REST client for the write side (P-01b): one place that adds the headers, never
 * puts the token or a response body into an error. The read side (`github-store.ts`) has its own
 * small copy of the same call for historical reasons (P-01a); both send the same headers.
 */
import { CurateError } from '../curate/snapshot';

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
  return new CurateError(
    502,
    res.status === 401 || res.status === 403
      ? `GitHub refused the token (${res.status}) while ${what}. Check GITHUB_TOKEN, its expiry and its permissions.`
      : `GitHub answered ${res.status} while ${what}.`,
  );
}

export function createGh(opts: GhOptions): Gh {
  const doFetch = opts.fetch ?? fetch;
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
      if (!res.ok) throw ghFailed(what, res);
      return (await res.json()) as T;
    },
  };
}
