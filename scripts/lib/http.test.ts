import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDeezerClient, createDiskCache, createThrottle } from './http';

/** A fake clock: `sleep` advances time instead of waiting. */
function fakeClock(start = 1_000_000) {
  let t = start;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: (ms: number) => {
      sleeps.push(ms);
      t += ms;
      return Promise.resolve();
    },
    sleeps,
  };
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });

describe('createThrottle', () => {
  it('lets `max` requests through at once, then makes the next one wait out the window', async () => {
    const clock = fakeClock();
    const throttle = createThrottle({ max: 3, windowMs: 5000, ...clock });
    const stamps: number[] = [];
    for (let i = 0; i < 4; i++) {
      await throttle.acquire();
      stamps.push(clock.now());
    }
    expect(stamps.slice(0, 3)).toEqual([1_000_000, 1_000_000, 1_000_000]);
    expect(stamps[3]).toBe(1_005_000);
    expect(clock.sleeps).toEqual([5000]);
  });

  it('never exceeds 50 requests in any 5 s window, even with 200 concurrent callers', async () => {
    const clock = fakeClock();
    const throttle = createThrottle({ max: 50, windowMs: 5000, ...clock });
    const stamps: number[] = [];
    await Promise.all(
      Array.from({ length: 200 }, async () => {
        await throttle.acquire();
        stamps.push(clock.now());
      }),
    );
    expect(stamps).toHaveLength(200);
    for (const s of stamps) {
      expect(stamps.filter((x) => x >= s && x < s + 5000).length).toBeLessThanOrEqual(50);
    }
  });

  it('defaults to a safe 40 per 5 s', async () => {
    const clock = fakeClock();
    const throttle = createThrottle(clock);
    for (let i = 0; i < 41; i++) await throttle.acquire();
    expect(clock.now()).toBe(1_005_000);
  });

  it('rejects a nonsensical limit', () => {
    expect(() => createThrottle({ max: 0 })).toThrow();
  });
});

describe('createDeezerClient', () => {
  const noThrottle = { acquire: () => Promise.resolve() };

  it('sends the User-Agent and returns the parsed body', async () => {
    const fetch = vi.fn().mockResolvedValue(json({ data: [1] }));
    const client = createDeezerClient({ fetch, throttle: noThrottle, userAgent: 'Test/1' });
    expect(await client.get('/search/artist?q=x')).toEqual({ data: [1] });
    expect(fetch).toHaveBeenCalledWith('https://api.deezer.com/search/artist?q=x', {
      headers: { 'User-Agent': 'Test/1', Accept: 'application/json' },
    });
  });

  it('acquires the throttle before every request', async () => {
    const acquire = vi.fn().mockResolvedValue(undefined);
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(json({})));
    const client = createDeezerClient({ fetch, throttle: { acquire } });
    await client.get('/a');
    await client.get('/b');
    expect(acquire).toHaveBeenCalledTimes(2);
  });

  it('backs off exponentially on 429 and then succeeds', async () => {
    const clock = fakeClock();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(json({ ok: true }));
    const client = createDeezerClient({
      fetch,
      throttle: noThrottle,
      sleep: clock.sleep,
      baseDelayMs: 1000,
    });
    expect(await client.get('/x')).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(clock.sleeps).toEqual([1000, 2000]);
  });

  it('honours Retry-After on a 429', async () => {
    const clock = fakeClock();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '7' } }))
      .mockResolvedValueOnce(json({ ok: true }));
    const client = createDeezerClient({ fetch, throttle: noThrottle, sleep: clock.sleep });
    await client.get('/x');
    expect(clock.sleeps).toEqual([7000]);
  });

  it('treats the quota error (HTTP 200, code 4) like a 429', async () => {
    const clock = fakeClock();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: 4, message: 'Quota limit exceeded' } }))
      .mockResolvedValueOnce(json({ ok: true }));
    const client = createDeezerClient({ fetch, throttle: noThrottle, sleep: clock.sleep });
    expect(await client.get('/x')).toEqual({ ok: true });
    expect(clock.sleeps).toHaveLength(1);
  });

  it('gives up after maxRetries', async () => {
    const clock = fakeClock();
    const fetch = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response('', { status: 429 })));
    const client = createDeezerClient({
      fetch,
      throttle: noThrottle,
      sleep: clock.sleep,
      maxRetries: 2,
    });
    await expect(client.get('/x')).rejects.toThrow(/429/);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('returns null for "no such object" (code 800) and throws on other API errors', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: 800, message: 'no data' } }))
      .mockResolvedValueOnce(json({ error: { code: 300, message: 'oauth' } }));
    const client = createDeezerClient({ fetch, throttle: noThrottle });
    expect(await client.get('/track/1')).toBeNull();
    await expect(client.get('/track/2')).rejects.toThrow(/error 300/);
  });

  it('throws on a non-retryable HTTP error', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    const client = createDeezerClient({ fetch, throttle: noThrottle });
    await expect(client.get('/x')).rejects.toThrow(/404/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('disk cache', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = mkdtempSync(path.join(tmpdir(), 'houser-cache-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('round-trips JSON and misses on unknown keys', async () => {
    const cache = createDiskCache(path.join(tmp(), 'nested'));
    expect(await cache.get('/a')).toBeUndefined();
    await cache.set('/a', { x: 1 });
    expect(await cache.get('/a')).toEqual({ x: 1 });
    expect(await cache.get('/b')).toBeUndefined();
  });

  it('ignores entries older than the TTL', async () => {
    const dir = tmp();
    await createDiskCache(dir).set('/a', { x: 1 });
    const later = createDiskCache(dir, { ttlMs: 1000, now: () => Date.now() + 5000 });
    expect(await later.get('/a')).toBeUndefined();
  });

  it('a cached response costs no request, and errors are never cached', async () => {
    const cache = createDiskCache(tmp());
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: 800, message: 'no data' } }))
      .mockResolvedValueOnce(json({ data: ['hit'] }));
    const onRequest = vi.fn();
    const client = createDeezerClient({
      fetch,
      cache,
      onRequest,
      throttle: { acquire: () => Promise.resolve() },
    });
    expect(await client.get('/q')).toBeNull(); // 800 is not cached…
    expect(await client.get('/q')).toEqual({ data: ['hit'] }); // …so this goes out again
    expect(await client.get('/q')).toEqual({ data: ['hit'] }); // …and now it is a cache hit
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onRequest).toHaveBeenCalledTimes(2);
  });
});
