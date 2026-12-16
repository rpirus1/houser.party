import { describe, expect, it, vi } from 'vitest';
import { createDeezerProvider, parseDeezerExp } from './deezer';
import { createItunesProvider } from './itunes';
import {
  MAX_CANDIDATES,
  MAX_IDS,
  cacheKey,
  cacheTtlSeconds,
  createMemoryCache,
  createWorkersCache,
  layeredCache,
  parseId,
  parsePreviewIds,
  previewIdsOf,
  resolvePreviews,
  splitKnown,
  type CacheLike,
  type Preview,
  type PreviewProvider,
} from './preview-provider';

const NOW = 1_795_718_840_000;
const now = () => NOW;

const signed = (id: string, expSeconds: number) =>
  `https://cdnt-preview.dzcdn.net/api/1/1/${id}.mp3?hdnea=exp=${expSeconds}~acl=/api/1/1/${id}.mp3*~data=user_id=0,application_id=42~hmac=abc`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function deezerFetch(tracks: Record<string, unknown>) {
  return vi.fn(async (url: string, _init?: RequestInit) => {
    const id = url.split('/track/')[1] ?? '';
    return json(tracks[id] ?? { error: { type: 'DataException', code: 800, message: 'no data' } });
  });
}

describe('parseId / parsePreviewIds', () => {
  it('parses provider-prefixed ids', () => {
    expect(parseId('dz:123')).toEqual({ provider: 'dz', id: '123' });
    expect(parseId(' it:789 ')).toEqual({ provider: 'it', id: '789' });
    expect(parseId('xx:1')).toBeNull();
    expect(parseId('dz:abc')).toBeNull();
    expect(parseId('dz:')).toBeNull();
    expect(parseId('123')).toBeNull();
  });

  it('parses a list, dedupes and keeps order', () => {
    const r = parsePreviewIds('dz:1,it:2,dz:1, dz:3');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.entries.map((e) => e.key)).toEqual(['dz:1', 'it:2', 'dz:3']);
  });

  it('parses fallback pairs', () => {
    expect(parsePreviewIds('dz:5|it:6')).toEqual({
      ok: true,
      entries: [
        {
          key: 'dz:5|it:6',
          candidates: [
            { provider: 'dz', id: '5' },
            { provider: 'it', id: '6' },
          ],
        },
      ],
    });
  });

  it('rejects missing, invalid and too many ids', () => {
    expect(parsePreviewIds(null).ok).toBe(false);
    expect(parsePreviewIds('').ok).toBe(false);
    expect(parsePreviewIds(' , ').ok).toBe(false);
    expect(parsePreviewIds('dz:1,nope').ok).toBe(false);
    const many = Array.from({ length: MAX_IDS + 1 }, (_, i) => `dz:${i + 1}`).join(',');
    const tooMany = parsePreviewIds(many);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain('max');
    const ok = Array.from({ length: MAX_IDS }, (_, i) => `dz:${i + 1}`).join(',');
    expect(parsePreviewIds(ok).ok).toBe(true);
  });

  it('allows at most MAX_CANDIDATES ids in one fallback chain', () => {
    expect(MAX_CANDIDATES).toBe(2);
    expect(parsePreviewIds('dz:1|it:2').ok).toBe(true);
    const long = parsePreviewIds('dz:1|it:2|dz:3');
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.error).toContain('fallbacks');
  });
});

describe('known ids', () => {
  it('collects the provider ids of tracks as cache keys', () => {
    const ids = previewIdsOf([
      { deezer_id: 1, itunes_id: 2 },
      { deezer_id: 3 },
      { itunes_id: 4 },
      {},
    ]);
    expect([...ids].sort()).toEqual(['dz:1', 'dz:3', 'it:2', 'it:4']);
  });

  it('keeps an entry only when every candidate is known', () => {
    const r = parsePreviewIds('dz:1,dz:1|it:2,dz:9,dz:1|it:9');
    if (!r.ok) throw new Error(r.error);
    const { known, unknown } = splitKnown(r.entries, new Set(['dz:1', 'it:2']));
    expect(known.map((e) => e.key)).toEqual(['dz:1', 'dz:1|it:2']);
    expect(unknown).toEqual(['dz:9', 'dz:1|it:9']);
  });
});

describe('cache keys and TTL', () => {
  it('keys are provider-prefixed ids', () => {
    expect(cacheKey({ provider: 'dz', id: '42' })).toBe('dz:42');
    expect(cacheKey({ provider: 'it', id: '42' })).toBe('it:42');
  });

  const p = (expiresAt: number): Preview => ({
    url: 'u',
    expiresAt,
    duration: 30,
    source: 'deezer',
  });

  it('caps at 10 minutes', () => {
    expect(cacheTtlSeconds(p(NOW + 3_600_000), NOW)).toBe(600);
  });
  it('stays below the signed-URL expiry (minus a safety margin)', () => {
    expect(cacheTtlSeconds(p(NOW + 15 * 60_000), NOW)).toBe(600);
    expect(cacheTtlSeconds(p(NOW + 5 * 60_000), NOW)).toBe(120);
  });
  it('does not cache URLs that are about to expire', () => {
    expect(cacheTtlSeconds(p(NOW + 170_000), NOW)).toBe(0);
    expect(cacheTtlSeconds(p(NOW - 1000), NOW)).toBe(0);
  });
});

describe('Deezer provider', () => {
  it('reads exp from the signed URL', () => {
    expect(parseDeezerExp(signed('a', 1795719740))).toBe(1795719740_000);
    expect(parseDeezerExp('https://x/y.mp3')).toBeNull();
    expect(parseDeezerExp('https://x/y.mp3?hdnea=acl=/a~hmac=z')).toBeNull();
  });

  it('resolves previews, sends the User-Agent, skips missing tracks', async () => {
    const fetch = deezerFetch({
      '1': {
        id: 1,
        preview: signed('a', 1795719740),
        link: 'https://www.deezer.com/track/1',
        readable: true,
      },
      '2': { id: 2, preview: '', readable: true },
    });
    const p = createDeezerProvider({ fetch, userAgent: 'Test/1', now });
    const out = await p.resolve(['1', '2', '3']);
    expect([...out.keys()]).toEqual(['1']);
    expect(out.get('1')).toEqual({
      url: signed('a', 1795719740),
      expiresAt: 1795719740_000,
      duration: 30,
      source: 'deezer',
      link: 'https://www.deezer.com/track/1',
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ headers: { 'User-Agent': 'Test/1' } });
  });

  it('uses a short fallback lifetime when the URL has no exp', async () => {
    const fetch = deezerFetch({ '1': { preview: 'https://cdn/x.mp3' } });
    const out = await createDeezerProvider({ fetch, now }).resolve(['1']);
    expect(out.get('1')?.expiresAt).toBe(NOW + 300_000);
  });

  it('throws when everything fails (so the fallback can run), tolerates partial failure', async () => {
    const down = vi.fn(async () => new Response('x', { status: 503 }));
    await expect(createDeezerProvider({ fetch: down }).resolve(['1'])).rejects.toThrow(/503/);

    const quota = vi.fn(async () =>
      json({ error: { type: 'Exception', code: 4, message: 'Quota' } }),
    );
    await expect(createDeezerProvider({ fetch: quota }).resolve(['1'])).rejects.toThrow(/Quota/);

    const mixed = vi.fn(async (url: string) =>
      url.endsWith('/1')
        ? json({ preview: signed('a', 1795719740) })
        : new Response('x', { status: 500 }),
    );
    const out = await createDeezerProvider({ fetch: mixed }).resolve(['1', '2']);
    expect([...out.keys()]).toEqual(['1']);
  });
});

describe('iTunes provider', () => {
  it('resolves a batch with one lookup call', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
      json({
        resultCount: 3,
        results: [
          { wrapperType: 'collection', collectionId: 9 },
          {
            wrapperType: 'track',
            trackId: 11,
            previewUrl: 'https://a/11.m4a',
            trackViewUrl: 'https://music.apple.com/11',
          },
          { wrapperType: 'track', trackId: 12 },
        ],
      }),
    );
    const out = await createItunesProvider({ fetch, now, userAgent: 'T/1' }).resolve(['11', '12']);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe('https://itunes.apple.com/lookup?id=11,12&entity=song');
    expect([...out.keys()]).toEqual(['11']);
    expect(out.get('11')).toMatchObject({
      url: 'https://a/11.m4a',
      source: 'itunes',
      duration: 30,
      link: 'https://music.apple.com/11',
    });
  });

  it('throws on HTTP errors and skips the call for no ids', async () => {
    const fetch = vi.fn(async () => new Response('x', { status: 500 }));
    await expect(createItunesProvider({ fetch }).resolve(['1'])).rejects.toThrow(/500/);
    fetch.mockClear();
    expect((await createItunesProvider({ fetch }).resolve([])).size).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});

function fakeProvider(name: 'deezer' | 'itunes', data: Record<string, Preview>) {
  const calls: string[][] = [];
  const provider: PreviewProvider & { calls: string[][] } = {
    name,
    calls,
    resolve: async (ids) => {
      calls.push(ids);
      const found = ids.flatMap((i): [string, Preview][] => {
        const p = data[i];
        return p ? [[i, p]] : [];
      });
      return new Map(found);
    },
  };
  return provider;
}
const pv = (source: 'deezer' | 'itunes', url: string, expiresAt = NOW + 900_000): Preview => ({
  url,
  expiresAt,
  duration: 30,
  source,
});
const broken: PreviewProvider = {
  name: 'deezer',
  resolve: async () => Promise.reject(new Error('down')),
};

describe('resolvePreviews', () => {
  const entries = (raw: string) => {
    const r = parsePreviewIds(raw);
    if (!r.ok) throw new Error(r.error);
    return r.entries;
  };

  it('resolves 5 ids with one provider call, then serves the second request from cache', async () => {
    const dz = fakeProvider(
      'deezer',
      Object.fromEntries([1, 2, 3, 4, 5].map((i) => [String(i), pv('deezer', `u${i}`)])),
    );
    const providers = { dz, it: fakeProvider('itunes', {}) };
    const cache = createMemoryCache(now);
    const e = entries('dz:1,dz:2,dz:3,dz:4,dz:5');

    const first = await resolvePreviews({ entries: e, providers, cache, now });
    expect(first.previews.size).toBe(5);
    expect(first.cached.size).toBe(0);
    expect(dz.calls).toEqual([['1', '2', '3', '4', '5']]);

    const second = await resolvePreviews({ entries: e, providers, cache, now });
    expect(second.previews.size).toBe(5);
    expect(second.cached.size).toBe(5);
    expect(dz.calls).toHaveLength(1);
  });

  it('only fetches the uncached ids', async () => {
    const dz = fakeProvider('deezer', { '1': pv('deezer', 'u1'), '2': pv('deezer', 'u2') });
    const providers = { dz, it: fakeProvider('itunes', {}) };
    const cache = createMemoryCache(now);
    await resolvePreviews({ entries: entries('dz:1'), providers, cache, now });
    const r = await resolvePreviews({ entries: entries('dz:1,dz:2'), providers, cache, now });
    expect(dz.calls[1]).toEqual(['2']);
    expect([...r.cached]).toEqual(['dz:1']);
  });

  it('does not serve or keep nearly-expired previews', async () => {
    const dz = fakeProvider('deezer', { '1': pv('deezer', 'soon', NOW + 30_000) });
    const cache = createMemoryCache(now);
    const providers = { dz, it: fakeProvider('itunes', {}) };
    await resolvePreviews({ entries: entries('dz:1'), providers, cache, now });
    await resolvePreviews({ entries: entries('dz:1'), providers, cache, now });
    expect(dz.calls).toHaveLength(2);
  });

  it('falls back to iTunes when Deezer has no preview', async () => {
    const dz = fakeProvider('deezer', {});
    const it_ = fakeProvider('itunes', { '6': pv('itunes', 'apple6') });
    const r = await resolvePreviews({
      entries: entries('dz:5|it:6,dz:9'),
      providers: { dz, it: it_ },
      now,
    });
    expect(r.previews.get('dz:5|it:6')?.source).toBe('itunes');
    expect(r.missing).toEqual(['dz:9']);
    expect(it_.calls).toEqual([['6']]);
  });

  it('falls back when Deezer throws, and does not call the fallback when the primary works', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const it_ = fakeProvider('itunes', { '6': pv('itunes', 'apple6') });
    const r = await resolvePreviews({
      entries: entries('dz:5|it:6'),
      providers: { dz: broken, it: it_ },
      now,
    });
    expect(r.previews.get('dz:5|it:6')?.url).toBe('apple6');
    warn.mockRestore();

    const dz = fakeProvider('deezer', { '5': pv('deezer', 'd5') });
    const it2 = fakeProvider('itunes', { '6': pv('itunes', 'apple6') });
    await resolvePreviews({ entries: entries('dz:5|it:6'), providers: { dz, it: it2 }, now });
    expect(it2.calls).toEqual([]);
  });

  it('reports a provider outage with no fallback as missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await resolvePreviews({
      entries: entries('dz:1'),
      providers: { dz: broken, it: fakeProvider('itunes', {}) },
      now,
    });
    expect(r.missing).toEqual(['dz:1']);
    warn.mockRestore();
  });

  it('works without a cache', async () => {
    const dz = fakeProvider('deezer', { '1': pv('deezer', 'u1') });
    const r = await resolvePreviews({
      entries: entries('dz:1'),
      providers: { dz, it: fakeProvider('itunes', {}) },
      now,
    });
    expect(r.previews.size).toBe(1);
  });
});

describe('caches', () => {
  it('memory cache expires entries and evicts the oldest at capacity', async () => {
    let t = NOW;
    const c = createMemoryCache(() => t, 2);
    await c.put('a', pv('deezer', 'a'), 10);
    await c.put('b', pv('deezer', 'b'), 10);
    await c.put('c', pv('deezer', 'c'), 10);
    expect(await c.get('a')).toBeUndefined();
    expect((await c.get('c'))?.url).toBe('c');
    t += 11_000;
    expect(await c.get('c')).toBeUndefined();
  });

  function fakeEdge() {
    const store = new Map<string, Response>();
    const puts: [string, Response][] = [];
    const edge: CacheLike = {
      match: async (k) => store.get(k)?.clone(),
      put: async (k, r) => {
        puts.push([k, r]);
        store.set(k, r);
      },
    };
    return { edge, puts };
  }

  it('Workers cache stores one entry per id with max-age = TTL, and reads it back', async () => {
    const { edge, puts } = fakeEdge();
    const c = createWorkersCache(edge, now);
    const preview = pv('deezer', 'u1');
    await c.put('dz:1', preview, 600);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.[0]).toContain(encodeURIComponent('dz:1'));
    expect(puts[0]?.[1].headers.get('Cache-Control')).toBe('public, max-age=600');
    expect(await c.get('dz:1')).toEqual(preview);
    expect(await c.get('dz:2')).toBeUndefined();
  });

  it('Workers cache ignores near-expiry entries and swallows errors', async () => {
    const { edge } = fakeEdge();
    const c = createWorkersCache(edge, now);
    await c.put('dz:1', pv('deezer', 'u', NOW + 10_000), 5);
    expect(await c.get('dz:1')).toBeUndefined();

    const bad: CacheLike = {
      match: async () => Promise.reject(new Error('x')),
      put: async () => Promise.reject(new Error('x')),
    };
    const c2 = createWorkersCache(bad, now);
    await expect(c2.put('k', pv('deezer', 'u'), 5)).resolves.toBeUndefined();
    await expect(c2.get('k')).resolves.toBeUndefined();
  });

  it('layered cache back-fills faster layers', async () => {
    const fast = createMemoryCache(now);
    const slow = createMemoryCache(now);
    await slow.put('k', pv('deezer', 'u'), 600);
    const layered = layeredCache([fast, slow], now);
    expect((await layered.get('k'))?.url).toBe('u');
    expect((await fast.get('k'))?.url).toBe('u');
    expect(await layered.get('missing')).toBeUndefined();
    await layered.put('z', pv('deezer', 'z'), 60);
    expect((await fast.get('z'))?.url).toBe('z');
    expect((await slow.get('z'))?.url).toBe('z');
  });
});
