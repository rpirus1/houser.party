import { describe, expect, it, vi } from 'vitest';
import { createMemoryCache } from './preview-provider';
import { servePreviews } from './previews-route';

const NOW_S = Math.floor(Date.now() / 1000);
const signed = (id: string) =>
  `https://cdnt-preview.dzcdn.net/api/1/1/${id}.mp3?hdnea=exp=${NOW_S + 3600}~acl=/api/1/1/${id}.mp3*~hmac=abc`;

/** A Deezer API stand-in: every track id has a preview. */
const deezer = () =>
  vi.fn(async (url: string) => {
    const id = url.split('/track/')[1] ?? '';
    return new Response(JSON.stringify({ id: Number(id), preview: signed(id) }), {
      headers: { 'Content-Type': 'application/json' },
    });
  });

const call = async (ids: string, known?: Set<string>) => {
  const fetch = deezer();
  const res = await servePreviews(new URL(`https://houser.party/api/previews?ids=${ids}`), {
    fetch,
    cache: createMemoryCache(),
    ...(known ? { known } : {}),
  });
  return { res, fetch, body: (await res.json()) as Record<string, unknown> };
};

describe('servePreviews', () => {
  it('resolves only known ids and reports the rest as missing, without calling a provider', async () => {
    const { res, fetch, body } = await call('dz:1,dz:2,dz:1|it:5', new Set(['dz:1']));
    expect(res.status).toBe(200);
    expect(Object.keys(body['previews'] as object)).toEqual(['dz:1']);
    expect(body['missing']).toEqual(['dz:2', 'dz:1|it:5']);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/track/1');
  });

  it('makes no provider call at all when nothing is known', async () => {
    const { res, fetch, body } = await call('dz:7,dz:8', new Set());
    expect(res.status).toBe(200);
    expect(body['missing']).toEqual(['dz:7', 'dz:8']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('resolves any id without a known set (the admin route)', async () => {
    const { body } = await call('dz:42');
    expect(Object.keys(body['previews'] as object)).toEqual(['dz:42']);
  });

  it('answers 400 for bad input and never lets the answer be cached or sniffed', async () => {
    const { res } = await call('dz:1|it:2|dz:3', new Set(['dz:1']));
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
