import { describe, expect, it, vi } from 'vitest';
import { createGh } from './github-api';
import { createGitHubStore } from './github-store';
import { retryingFetch } from './retry';

const ok = (body = '{}') => new Response(body, { status: 200 });
const status = (s: number, headers: Record<string, string> = {}) =>
  new Response('upstream', { status: s, headers });

/** A fetch that answers from a script, then 500s; records calls. */
function scripted(...answers: (Response | Error)[]) {
  const calls: { method: string; url: string }[] = [];
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url: String(input) });
    const a = answers.shift() ?? status(500);
    if (a instanceof Error) throw a;
    return a;
  });
  return { f: f as unknown as typeof fetch, calls };
}
const fast = (extra = {}) => {
  const waits: number[] = [];
  const logs: string[] = [];
  return {
    waits,
    logs,
    opts: {
      sleep: async (ms: number) => void waits.push(ms),
      random: () => 0,
      log: (l: string) => void logs.push(l),
      ...extra,
    },
  };
};
const URL1 = 'https://api.github.com/repos/o/r/git/ref/heads/curation?secret=1';

describe('retryingFetch', () => {
  it('a GET that gets 504 then 200 succeeds on the second attempt, after ~300 ms', async () => {
    const { f, calls } = scripted(status(504), ok('fine'));
    const t = fast();
    const res = await retryingFetch(f, t.opts)(URL1);
    expect(await res.text()).toBe('fine');
    expect(calls).toHaveLength(2);
    expect(t.waits).toEqual([300]);
  });

  it('gives up after 3 attempts (2 retries, 300 then 900 ms) and returns the last answer', async () => {
    const { f, calls } = scripted(status(502), status(503), status(504), ok());
    const t = fast();
    const res = await retryingFetch(f, t.opts)(URL1);
    expect(res.status).toBe(504);
    expect(calls).toHaveLength(3);
    expect(t.waits).toEqual([300, 900]);
  });

  it('adds jitter to the backoff', async () => {
    const { f } = scripted(status(504), ok());
    const t = fast({ random: () => 0.5 });
    await retryingFetch(f, t.opts)(URL1);
    expect(t.waits).toEqual([350]);
  });

  it('never retries a write, whatever it answered, nor a thrown error', async () => {
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      const { f, calls } = scripted(status(504), ok());
      const res = await retryingFetch(f, fast().opts)(URL1, { method });
      expect(res.status, method).toBe(504);
      expect(calls, method).toHaveLength(1);
    }
    const { f, calls } = scripted(new Error('boom'), ok());
    await expect(retryingFetch(f, fast().opts)(URL1, { method: 'POST' })).rejects.toThrow('boom');
    expect(calls).toHaveLength(1);
  });

  it('retries a network error on a GET, and throws after the retries', async () => {
    const a = scripted(new TypeError('fetch failed'), ok('back'));
    expect(await (await retryingFetch(a.f, fast().opts)(URL1)).text()).toBe('back');
    expect(a.calls).toHaveLength(2);
    const b = scripted(new Error('1'), new Error('2'), new Error('3'), ok());
    await expect(retryingFetch(b.f, fast().opts)(URL1)).rejects.toThrow('3');
    expect(b.calls).toHaveLength(3);
  });

  it('does not retry other statuses (404, 401, 500, 422)', async () => {
    for (const s of [404, 401, 500, 422]) {
      const { f, calls } = scripted(status(s), ok());
      expect((await retryingFetch(f, fast().opts)(URL1)).status).toBe(s);
      expect(calls).toHaveLength(1);
    }
  });

  describe('rate limits', () => {
    it('waits Retry-After when it is 2 s or less (429, and 403 with the header), once', async () => {
      for (const s of [429, 403]) {
        const { f, calls } = scripted(status(s, { 'Retry-After': '1' }), ok('through'));
        const t = fast();
        expect(await (await retryingFetch(f, t.opts)(URL1)).text()).toBe('through');
        expect(t.waits, String(s)).toEqual([1000]);
        expect(calls).toHaveLength(2);
      }
      const { f, calls } = scripted(
        status(429, { 'Retry-After': '1' }),
        status(429, { 'Retry-After': '1' }),
        ok(),
      );
      expect((await retryingFetch(f, fast().opts)(URL1)).status).toBe(429);
      expect(calls).toHaveLength(2);
    });

    it('fails at once when Retry-After is longer than 2 s, and a plain 403 is not retried', async () => {
      const a = scripted(status(429, { 'Retry-After': '30' }), ok());
      expect((await retryingFetch(a.f, fast().opts)(URL1)).status).toBe(429);
      expect(a.calls).toHaveLength(1);
      const b = scripted(status(403), ok());
      expect((await retryingFetch(b.f, fast().opts)(URL1)).status).toBe(403);
      expect(b.calls).toHaveLength(1);
    });
  });

  it('stays inside its limits: a client-wide retry budget and a cap on the total wait', async () => {
    const t = fast({ budget: 3 });
    const f1 = retryingFetch(scripted(...Array.from({ length: 20 }, () => status(504))).f, t.opts);
    await f1(URL1); // 2 retries
    await f1(URL1); // 1 retry left, then the budget is gone
    await f1(URL1);
    expect(t.waits).toHaveLength(3);
    const slow = fast({ maxWaitMs: 1000 });
    const g = scripted(status(504), status(504), ok());
    await retryingFetch(g.f, slow.opts)(URL1);
    expect(slow.waits).toEqual([300]); // 300 + 900 would pass 1000 ms
  });

  it('logs the status and the path only: never the query, headers or a body', async () => {
    const { f } = scripted(status(504), ok());
    const t = fast();
    await retryingFetch(f, t.opts)(URL1, { headers: { Authorization: 'Bearer SECRET' } });
    expect(t.logs).toEqual([
      'GitHub 504 on GET /repos/o/r/git/ref/heads/curation; retry 1 in 300 ms',
    ]);
    expect(t.logs.join('')).not.toMatch(/SECRET|secret=1|upstream/);
  });
});

describe('through the GitHub clients', () => {
  const retryLogs = () => vi.spyOn(console, 'error').mockImplementation(() => {});

  it('createGh: a read survives a 504; an exhausted read says GitHub is not answering and that changes are safe', async () => {
    retryLogs();
    vi.useFakeTimers();
    try {
      const ok1 = scripted(status(504), Response.json({ ahead_by: 1 }));
      const p = createGh({ repo: 'o/r', token: 't', fetch: ok1.f }).json<{ ahead_by: number }>(
        'GET',
        '/compare/main...curation',
        'comparing',
      );
      await vi.runAllTimersAsync();
      expect((await p).ahead_by).toBe(1);

      const dead = scripted(status(504), status(504), status(504));
      const q = createGh({ repo: 'o/r', token: 't', fetch: dead.f })
        .json('GET', '/compare/main...curation', 'comparing')
        .catch((e: Error) => e);
      await vi.runAllTimersAsync();
      const err = (await q) as Error & { status: number };
      expect(err.status).toBe(502);
      expect(err.message).toBe(
        'GitHub is not answering right now (504). Your changes are safe on the curation branch. Try again in a minute.',
      );
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('createGh: a write that gets 504 is sent once, and the message does not claim it is safe', async () => {
    const dead = scripted(status(504), ok());
    const err = (await createGh({ repo: 'o/r', token: 't', fetch: dead.f })
      .json('PATCH', '/git/refs/heads/curation', 'moving the curation branch', { sha: 'x' })
      .catch((e: Error) => e)) as Error;
    expect(dead.calls).toHaveLength(1);
    expect(err.message).toMatch(/not answering right now \(504\).*may not have been saved/);
  });

  it('the read store retries too, and says the same thing when it gives up', async () => {
    retryLogs();
    vi.useFakeTimers();
    try {
      const dead = scripted(status(504), status(504), status(504));
      const store = createGitHubStore({
        repo: 'o/r',
        token: 't',
        branch: 'curation',
        fetch: dead.f,
      });
      const p = store.ping().catch((e: Error) => e);
      await vi.runAllTimersAsync();
      expect(((await p) as Error).message).toMatch(
        /^GitHub is not answering right now \(504\)\. Your changes are safe/,
      );
      expect(dead.calls).toHaveLength(3);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});
