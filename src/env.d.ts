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
}
