// Worker bindings (wrangler.jsonc). Global script file: no imports or exports.
//
// D1Database is declared here as a minimal structural type covering what Phase 2
// uses. It is not from @cloudflare/workers-types, because that package is not a
// direct dependency of this project. If it becomes one, replace these
// declarations with the official types.

interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: Record<string, unknown>;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = unknown>(): Promise<D1Result<T>>;
  first<T = unknown>(): Promise<T | null>;
  run<T = unknown>(): Promise<D1Result<T>>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

interface Env {
  /** D1 database `houser` (EU jurisdiction). Phase 2 data; unused at runtime in Phase 1. */
  DB: D1Database;
  /** Analytics Engine dataset `houser_events`. Absent locally: writes are skipped. */
  EVENTS?: AnalyticsEngineDataset;
  /** Analytics SQL binding: reads `houser_events` for /admin/metrics (MET-01, D72). Absent locally. */
  ANALYTICS_SQL?: {
    query(input: { query: string }): Promise<{ data?: Record<string, unknown>[] }>;
  };
}

// Workers Analytics Engine (W2-10, D35). Minimal structural type, same reason as D1 above.
// `EVENTS` is optional on purpose: local dev, `astro preview` and tests run without the binding.
interface AnalyticsEngineDataset {
  writeDataPoint(event?: {
    indexes?: readonly string[];
    blobs?: readonly (string | null)[];
    doubles?: readonly number[];
  }): void;
}

declare module 'cloudflare:workers' {
  export const env: Env;
}

interface ImportMetaEnv {
  /** '1' when `astro dev` runs with remote bindings (`HOUSER_REMOTE_BINDINGS=1`), else ''. */
  readonly HOUSER_REMOTE_BINDINGS: string;
}
