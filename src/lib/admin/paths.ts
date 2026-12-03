/**
 * Where the curation islands read from and link to (P-01a). The same islands serve the dev-only
 * `/dev/curate` pages and the hosted `/admin/` pages. Each page may pass its own bases; these are
 * the defaults.
 *
 * The dev-only values sit behind `import.meta.env.DEV`, which a production build replaces with
 * `false`, so the strings never reach `dist/` (tests/e2e/curate.spec.ts looks for them there).
 */
export const DEFAULT_API_BASE: string = import.meta.env.DEV
  ? '/api/dev/curate'
  : '/api/admin/curate';
export const DEFAULT_PAGE_BASE: string = import.meta.env.DEV ? '/dev/curate' : '/admin';
