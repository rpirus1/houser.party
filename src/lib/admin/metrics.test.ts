import { describe, expect, it, vi } from 'vitest';
import { fixtureRows } from './metrics-fixture';
import { CACHE_MS, MetricsError, loadMetrics, runAll, sqlRunner } from './metrics';
import { QUERY_NAMES, buildQueries } from './metrics-sql';

const NOW = new Date('2026-12-16T15:00:00Z');
const url = (q = '') => new URL(`https://houser.party/api/admin/metrics${q}`);

describe('sqlRunner', () => {
  it('is null without the binding, and reads `data` from it', async () => {
    expect(sqlRunner({})).toBeNull();
    const query = vi.fn(async () => ({ data: [{ n: 1 }] }));
    const runner = sqlRunner({ ANALYTICS_SQL: { query } });
    expect(await runner?.run('SELECT 1')).toEqual([{ n: 1 }]);
    expect(query).toHaveBeenCalledWith({ query: 'SELECT 1' });
  });
});

describe('runAll', () => {
  it('runs every query once, a few at a time', async () => {
    let inFlight = 0;
    let peak = 0;
    const seen: string[] = [];
    const runner = {
      run: async (sql: string) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        seen.push(sql);
        await new Promise((r) => setTimeout(r, 1));
        inFlight--;
        return [];
      },
    };
    const rows = await runAll(runner, buildQueries({ days: 7, bots: false, mine: false }, NOW), 3);
    expect(Object.keys(rows).sort()).toEqual([...QUERY_NAMES].sort());
    expect(seen).toHaveLength(QUERY_NAMES.length);
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('a failed query fails the answer with its name, not its SQL', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const runner = { run: async () => Promise.reject(new Error('unknown column')) };
    await expect(
      runAll(runner, buildQueries({ days: 7, bots: false, mine: false }, NOW)),
    ).rejects.toMatchObject({
      status: 502,
      message: expect.stringMatching(/^Analytics query "\w+" failed$/),
    });
    err.mockRestore();
  });
});

describe('loadMetrics', () => {
  it('503 without the binding (and no fixture)', async () => {
    await expect(loadMetrics(url(), {})).rejects.toBeInstanceOf(MetricsError);
    await expect(loadMetrics(url(), {})).rejects.toMatchObject({ status: 503 });
  });

  it('uses the dev fixture only when there is no binding', async () => {
    const r = await loadMetrics(url('?days=7'), {}, { fixture: fixtureRows, now: () => NOW });
    expect(r.via).toBe('fixture');
    expect(r.model.days).toBe(7);
  });

  it('keeps an answer for five minutes per filter set; ?fresh skips it', async () => {
    const query = vi.fn(async () => ({ data: [] }));
    const env = { ANALYTICS_SQL: { query } };
    const cache = new Map();
    let t = NOW.getTime();
    const deps = { cache, now: () => new Date(t) };
    const first = await loadMetrics(url('?days=7'), env, deps);
    expect(first.cached).toBe(false);
    const calls = query.mock.calls.length;
    expect(calls).toBe(QUERY_NAMES.length);
    expect((await loadMetrics(url('?days=7'), env, deps)).cached).toBe(true);
    expect((await loadMetrics(url('?days=7&bots=1'), env, deps)).cached).toBe(false);
    expect((await loadMetrics(url('?days=7&fresh=1'), env, deps)).cached).toBe(false);
    t += CACHE_MS + 1;
    expect((await loadMetrics(url('?days=7'), env, deps)).cached).toBe(false);
  });
});
