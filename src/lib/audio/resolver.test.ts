import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Preview } from '../preview-provider';
import { createResolver, defaultEndpoint, PreviewError } from './resolver';

const NOW = 1_000_000;
const preview = (id: string, expiresIn = 600_000): Preview => ({
  url: `https://cdn.example/${id}.mp3`,
  expiresAt: NOW + expiresIn,
  duration: 30,
  source: 'deezer',
});

function fakeFetch(opts: { missing?: string[]; status?: number; expiresIn?: number } = {}) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: string) => {
    calls.push(decodeURIComponent(input.split('ids=')[1] ?? ''));
    if (opts.status && opts.status !== 200) return new Response('{}', { status: opts.status });
    const ids = decodeURIComponent(input.split('ids=')[1] ?? '').split(',');
    const previews: Record<string, Preview> = {};
    for (const id of ids)
      if (!opts.missing?.includes(id)) previews[id] = preview(id, opts.expiresIn);
    return new Response(JSON.stringify({ previews, missing: opts.missing ?? [], cached: [] }));
  });
  return { fn, calls };
}

describe('createResolver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('batches prefetches made in the same window into one request', async () => {
    const f = fakeFetch();
    const r = createResolver({ fetch: f.fn, now: () => NOW });
    r.prefetch(['dz:1']);
    r.prefetch(['dz:2', 'dz:3']);
    r.prefetch(['dz:1']); // duplicate
    await vi.advanceTimersByTimeAsync(60);
    expect(f.fn).toHaveBeenCalledTimes(1);
    expect(f.calls[0]).toBe('dz:1,dz:2,dz:3');
    expect(r.peek('dz:2')?.url).toContain('dz:2');
  });

  it('splits more than 10 ids into several requests', async () => {
    const f = fakeFetch();
    const r = createResolver({ fetch: f.fn, now: () => NOW });
    r.prefetch(Array.from({ length: 12 }, (_, i) => `dz:${i + 1}`));
    await vi.advanceTimersByTimeAsync(60);
    expect(f.fn).toHaveBeenCalledTimes(2);
    expect(f.calls[0]?.split(',')).toHaveLength(10);
    expect(f.calls[1]?.split(',')).toHaveLength(2);
  });

  it('get() serves from cache and does not refetch a fresh entry', async () => {
    const f = fakeFetch();
    const r = createResolver({ fetch: f.fn, now: () => NOW });
    const a = await r.get('dz:1');
    const b = await r.get('dz:1');
    expect(b).toBe(a);
    expect(f.fn).toHaveBeenCalledTimes(1);
  });

  it('get() joins a queued prefetch instead of sending a second request', async () => {
    const f = fakeFetch();
    const r = createResolver({ fetch: f.fn, now: () => NOW });
    r.prefetch(['dz:1', 'dz:2']);
    const p = await r.get('dz:2'); // wants it now: flushes the queue
    expect(p.url).toContain('dz:2');
    expect(f.fn).toHaveBeenCalledTimes(1);
    expect(f.calls[0]).toBe('dz:1,dz:2');
  });

  it('two immediate get()s on queued ids still make one request (A/B first play)', async () => {
    const f = fakeFetch();
    const r = createResolver({ fetch: f.fn, now: () => NOW });
    r.prefetch(['dz:1', 'dz:2']);
    const both = Promise.all([r.get('dz:1'), r.get('dz:2')]);
    await both;
    expect(f.fn).toHaveBeenCalledTimes(1);
    expect(f.calls[0]).toBe('dz:1,dz:2');
  });

  it('an id already on its way is not sent again by a later flush', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => (release = res));
    const calls: string[] = [];
    const slow = async (input: string) => {
      calls.push(decodeURIComponent(input.split('ids=')[1] ?? ''));
      await gate;
      const ids = decodeURIComponent(input.split('ids=')[1] ?? '').split(',');
      return new Response(
        JSON.stringify({
          previews: Object.fromEntries(ids.map((id) => [id, preview(id)])),
          missing: [],
          cached: [],
        }),
      );
    };
    const r = createResolver({ fetch: slow, now: () => NOW });
    const first = r.get('dz:1'); // request 1 is in flight
    await Promise.resolve();
    const second = r.get('dz:2'); // flushes again while dz:1 is still waiting
    release();
    await Promise.all([first, second]);
    expect(calls).toEqual(['dz:1', 'dz:2']);
  });

  it('re-resolves an entry that is about to expire, and on force', async () => {
    const f = fakeFetch({ expiresIn: 10_000 }); // under the 20 s margin: never fresh
    const r = createResolver({ fetch: f.fn, now: () => NOW });
    await r.get('dz:1');
    await r.get('dz:1');
    expect(f.fn).toHaveBeenCalledTimes(2);

    const g = fakeFetch();
    const r2 = createResolver({ fetch: g.fn, now: () => NOW });
    await r2.get('dz:1');
    await r2.get('dz:1', { force: true });
    expect(g.fn).toHaveBeenCalledTimes(2);
  });

  it('throws PreviewError(missing) for ids the API has no preview for', async () => {
    const f = fakeFetch({ missing: ['dz:9'] });
    const r = createResolver({ fetch: f.fn, now: () => NOW, retryDelayMs: 0 });
    await expect(r.get('dz:9')).rejects.toMatchObject({
      kind: 'missing',
      message: expect.stringMatching(/Try again/),
    });
    expect(f.fn).toHaveBeenCalledTimes(2); // asked once more before giving up
  });

  it('retries once after a pause when the first answer has no preview (a provider hiccup)', async () => {
    let calls = 0;
    const fn = vi.fn(async (input: string) => {
      calls += 1;
      const id = decodeURIComponent(input.split('ids=')[1] ?? '');
      const previews = calls === 1 ? {} : { [id]: preview(id) };
      return new Response(JSON.stringify({ previews, missing: [], cached: [] }));
    });
    const r = createResolver({ fetch: fn, now: () => NOW, retryDelayMs: 600 });
    const got = r.get('dz:7');
    await vi.advanceTimersByTimeAsync(0);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(700);
    await expect(got).resolves.toMatchObject({ source: 'deezer' });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws PreviewError(network) on HTTP errors and keeps the failure out of the cache', async () => {
    const bad = fakeFetch({ status: 500 });
    const r = createResolver({ fetch: bad.fn, now: () => NOW, retryDelayMs: 0 });
    await expect(r.get('dz:1')).rejects.toBeInstanceOf(PreviewError);
    await expect(r.get('dz:1')).rejects.toMatchObject({ kind: 'network' });
    expect(bad.fn).toHaveBeenCalledTimes(4); // two lookups per get
  });

  it('prefetch never throws', async () => {
    const r = createResolver({ fetch: fakeFetch({ status: 500 }).fn, now: () => NOW });
    r.prefetch(['dz:1']);
    await vi.advanceTimersByTimeAsync(60);
    expect(r.peek('dz:1')).toBeUndefined();
  });
});

describe('defaultEndpoint', () => {
  it('sends admin pages to the Access-protected route and everything else to the public one', () => {
    expect(defaultEndpoint('/admin')).toBe('/api/admin/previews');
    expect(defaultEndpoint('/admin/deep-house/')).toBe('/api/admin/previews');
    expect(defaultEndpoint('/daily/')).toBe('/api/previews');
    expect(defaultEndpoint('/administer/')).toBe('/api/previews');
    expect(defaultEndpoint(undefined)).toBe('/api/previews');
  });
});
