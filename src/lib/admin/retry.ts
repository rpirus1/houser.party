/**
 * Retries for GitHub reads (found live: a 504 from GitHub's compare call failed a whole admin page,
 * seconds before the same call worked). A `fetch` wrapper shared by `github-api.ts` and
 * `github-store.ts`:
 *
 *   - only GET and HEAD are retried; a POST or PATCH is never repeated (a ref update must not be
 *     replayed blindly), whatever it answered
 *   - on 502, 503, 504 and on a network error: up to 2 retries, after ~300 ms then ~900 ms (+ jitter)
 *   - on 429, or 403 with Retry-After (the secondary rate limit): one retry if Retry-After is ≤ 2 s,
 *     otherwise the answer is returned as it is
 *   - limits: at most 2 retries per call, 6 per client, and ~2.5 s of waiting per call, because
 *     every retry is a subrequest (50 per Worker request on the free plan) and the request has a
 *     wall-clock limit. Sleeping costs no CPU time.
 *   - each retry is logged with the status and the path only (never headers, the token or a body)
 */

export interface RetryOptions {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  maxRetries?: number;
  /** Retries one client may spend in total. */
  budget?: number;
  /** Longest total wait for one call. */
  maxWaitMs?: number;
  log?: (line: string) => void;
}

const TRANSIENT = new Set([502, 503, 504]);
const BACKOFF_MS = [300, 900];
const MAX_RETRY_AFTER_S = 2;

/** Which method each answered Response was for, so error text can tell a read from a write. */
const methodOf = new WeakMap<Response, string>();
export const wasRead = (res: Response): boolean => (methodOf.get(res) ?? 'GET') === 'GET';

export function isTransientStatus(status: number): boolean {
  return TRANSIENT.has(status);
}

/** `pathOf('https://api.github.com/repos/o/r/git/ref/heads/x?y=1')` → `/repos/o/r/git/ref/heads/x` */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '(url)';
  }
}

export function retryingFetch(inner: typeof fetch, o: RetryOptions = {}): typeof fetch {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = o.random ?? Math.random;
  const maxRetries = o.maxRetries ?? 2;
  const maxWait = o.maxWaitMs ?? 2500;
  const log = o.log ?? ((l: string) => console.error(l));
  let budget = o.budget ?? 6;

  return async (input, init) => {
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const url = input instanceof Request ? input.url : String(input);
    const idempotent = method === 'GET' || method === 'HEAD';
    let waited = 0;

    for (let attempt = 0; ; attempt++) {
      let res: Response | undefined;
      let failure = '';
      try {
        res = await inner(input, init);
      } catch (e) {
        if (!idempotent) throw e;
        failure = 'network error';
        if (attempt >= maxRetries || budget <= 0) throw e;
      }

      let wait = -1;
      if (res) {
        methodOf.set(res, method);
        if (!idempotent) return res;
        if (TRANSIENT.has(res.status)) {
          failure = String(res.status);
          wait = BACKOFF_MS[attempt] ?? 900;
        } else if (res.status === 429 || (res.status === 403 && res.headers.has('retry-after'))) {
          const s = Number(res.headers.get('retry-after'));
          if (Number.isFinite(s) && s >= 0 && s <= MAX_RETRY_AFTER_S && attempt === 0) {
            failure = String(res.status);
            wait = s * 1000;
          }
        }
        if (wait < 0 || attempt >= maxRetries || budget <= 0) return res;
        wait += Math.round(random() * 100);
        if (waited + wait > maxWait) return res;
        void res.body?.cancel();
      } else {
        wait = (BACKOFF_MS[attempt] ?? 900) + Math.round(random() * 100);
        if (waited + wait > maxWait) throw new Error('GitHub did not answer');
      }

      budget--;
      waited += wait;
      log(`GitHub ${failure} on ${method} ${pathOf(url)}; retry ${attempt + 1} in ${wait} ms`);
      await sleep(wait);
    }
  };
}
