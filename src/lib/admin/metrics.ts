/**
 * `GET /api/admin/metrics` (MET-01, D72): runs the fixed queries against Workers Analytics Engine
 * through the Analytics SQL binding `ANALYTICS_SQL` (`wrangler.jsonc` → `analytics`; no API
 * token) and answers with the dashboard model.
 *
 * Answers are kept for five minutes per filter set in the isolate's memory, so reloading the page or
 * flipping a switch back usually costs no query. Not the Cache API: this is private data and must not
 * sit in a shared cache under a URL.
 */
import { buildModel, type MetricsModel, type QueryRows, type Row } from './metrics-model';
import {
  QUERY_NAMES,
  buildQueries,
  parseFilters,
  type MetricsFilters,
  type QueryName,
} from './metrics-sql';

/** The Analytics SQL binding, structurally (Wrangler ≥ 4.145). */
export interface AnalyticsSqlBinding {
  query(input: { query: string }): Promise<{ data?: Row[] }>;
}

export interface MetricsEnv {
  ANALYTICS_SQL?: AnalyticsSqlBinding;
}

export interface SqlRunner {
  run(sql: string): Promise<Row[]>;
}

export class MetricsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The binding as a runner, or null when the Worker has none (tests, `astro preview`). */
export function sqlRunner(env: MetricsEnv): SqlRunner | null {
  const binding = env.ANALYTICS_SQL;
  if (!binding || typeof binding.query !== 'function') return null;
  return { run: async (query) => (await binding.query({ query })).data ?? [] };
}

/** Run every query with at most `limit` in flight. A failed query fails the whole answer. */
export async function runAll(
  runner: SqlRunner,
  queries: Record<QueryName, string>,
  limit = 4,
): Promise<QueryRows> {
  const out: Partial<Record<QueryName, Row[]>> = {};
  const names = [...QUERY_NAMES];
  const worker = async () => {
    for (let name = names.shift(); name; name = names.shift()) {
      try {
        out[name] = await runner.run(queries[name]);
      } catch (e) {
        if (e instanceof MetricsError) throw e;
        // Workers logs only: the message names the query's problem, never a secret.
        console.error(`metrics query "${name}" failed:`, e instanceof Error ? e.message : e);
        throw new MetricsError(`Analytics query "${name}" failed`, 502);
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return out as QueryRows;
}

export interface MetricsDeps {
  now?: () => Date;
  /** `astro dev` only: made-up rows when there is no Analytics Engine to ask. */
  fixture?: (filters: MetricsFilters, now: Date) => QueryRows;
  /** Memory cache; the route passes the shared one, tests a fresh one. */
  cache?: Map<string, { at: number; model: MetricsModel }>;
}

export const CACHE_MS = 5 * 60_000;
const shared = new Map<string, { at: number; model: MetricsModel }>();

const cacheKey = (f: MetricsFilters) => `${f.days}|${f.bots ? 1 : 0}|${f.mine ? 1 : 0}`;

/** The dashboard model for `?days=&bots=&mine=`, from the cache when it is fresh. */
export async function loadMetrics(
  url: URL,
  env: MetricsEnv,
  deps: MetricsDeps = {},
): Promise<{ model: MetricsModel; cached: boolean; via: 'binding' | 'fixture' }> {
  const filters = parseFilters(url.searchParams);
  const runner = sqlRunner(env);
  if (!runner && deps.fixture) {
    const now = deps.now?.() ?? new Date();
    return {
      model: buildModel(deps.fixture(filters, now), filters, now),
      cached: false,
      via: 'fixture',
    };
  }
  if (!runner) {
    throw new MetricsError(
      'Analytics access is not configured (no ANALYTICS_SQL binding on this Worker).',
      503,
    );
  }
  const key = cacheKey(filters);
  const cache = deps.cache ?? shared;
  const now = deps.now?.() ?? new Date();
  const hit = cache.get(key);
  if (hit && now.getTime() - hit.at < CACHE_MS && !url.searchParams.has('fresh')) {
    return { model: hit.model, cached: true, via: 'binding' };
  }
  const rows = await runAll(runner, buildQueries(filters, now));
  const model = buildModel(rows, filters, now);
  cache.set(key, { at: now.getTime(), model });
  return { model, cached: false, via: 'binding' };
}
