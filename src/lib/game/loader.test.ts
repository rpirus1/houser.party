import { describe, expect, it, vi } from 'vitest';
import { isDailyGame, loadDailyGame, previewKey } from './loader';

const round = (n: number) => ({
  trackId: `t${n}`,
  providers: { deezer_id: n },
  answer: 'a',
  options: ['a', 'b', 'c', 'd'],
  difficulty: 'easy',
  hint: null,
});
const game = (date: string) => ({ date, version: 1, rounds: [1, 2, 3, 4, 5].map(round) });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeFetch(files: Record<string, unknown>) {
  return vi.fn(async (url: string) => {
    const hit = files[url];
    return hit === undefined ? new Response('nope', { status: 404 }) : json(hit);
  });
}

describe('loadDailyGame', () => {
  it("fetches today's file by the given local date", async () => {
    const fetch = fakeFetch({ '/daily/2026-11-27.json': game('2026-11-27') });
    const r = await loadDailyGame({ today: '2026-11-27', fetch });
    expect(r.kind).toBe('game');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/daily/2026-11-27.json');
  });

  it('is "none", not an error, when there are no daily files at all (prod, zero tracks)', async () => {
    const fetch = fakeFetch({});
    expect(await loadDailyGame({ today: '2026-11-27', fetch })).toEqual({
      kind: 'none',
      nearest: null,
    });
    // Prod does not read the index.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('treats a 200 HTML fallback page as missing', async () => {
    const fetch = vi.fn(async () => new Response('<html></html>', { status: 200 }));
    expect((await loadDailyGame({ today: '2026-11-27', fetch })).kind).toBe('none');
  });

  it('offers the nearest available date in dev only', async () => {
    const files = { '/daily/index.json': { version: 1, dates: ['2026-11-25', '2026-11-26'] } };
    const dev = await loadDailyGame({ today: '2026-11-27', fetch: fakeFetch(files), dev: true });
    expect(dev).toEqual({ kind: 'none', nearest: '2026-11-26' });
    const prod = await loadDailyGame({ today: '2026-11-27', fetch: fakeFetch(files) });
    expect(prod).toEqual({ kind: 'none', nearest: null });
  });

  it('reports a network failure as an error', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('offline');
    });
    expect((await loadDailyGame({ today: '2026-11-27', fetch })).kind).toBe('error');
  });

  it('rejects a bad date', async () => {
    expect((await loadDailyGame({ today: 'tomorrow' })).kind).toBe('error');
  });
});

describe('isDailyGame', () => {
  it('accepts a generated game and rejects malformed ones', () => {
    expect(isDailyGame(game('2026-11-27'))).toBe(true);
    expect(isDailyGame(null)).toBe(false);
    expect(isDailyGame({ date: '2026-11-27', rounds: [] })).toBe(false);
    expect(isDailyGame({ date: 'x', rounds: [{ ...round(1), options: ['b', 'c'] }] })).toBe(false);
    expect(isDailyGame({ date: 'x', rounds: [{ ...round(1), hint: 3 }] })).toBe(false);
  });
});

describe('previewKey', () => {
  it('builds the /api/previews key, Deezer first', () => {
    expect(previewKey({ providers: { deezer_id: 5 } })).toBe('dz:5');
    expect(previewKey({ providers: { itunes_id: 9 } })).toBe('it:9');
    expect(previewKey({ providers: { deezer_id: 5, itunes_id: 9 } })).toBe('dz:5|it:9');
    expect(previewKey({ providers: { isrc: 'GBAYE0601498' } })).toBeNull();
    expect(previewKey({ providers: {} })).toBeNull();
  });
});
