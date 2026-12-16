/**
 * The slug pattern on its own, so client code can use it without bundling Zod (which
 * `content-schema.ts` imports). Zod in an island also probes `Function('')`, a CSP violation.
 */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
