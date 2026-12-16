# SEC-01: Security bundle (public API limits, security headers)

**Goal:** close the two biggest gaps from the 16 Dec production scan: the public API could be
used to look up any track through our Worker (spending the Deezer and iTunes limits and the
Worker quota) and to fill the flags table, and no page sent security headers.

**Approach (approved 16 Dec, "Security bundle first"):** limit what each public request can
trigger, in code; send the headers from `_headers` with a CSP built from the real inline scripts.
The rate-limit binding was dropped (see D69): volume belongs to one Cloudflare rate-limit rule.

## Files you may touch

- `src/pages/api/{previews,e,flag}.ts`, `src/pages/api/admin/[...path].ts`, `src/lib/admin/handler.ts`.
- `src/lib/{preview-provider,previews-route,content-ids,http-body,csp}.ts` (+ tests),
  `src/lib/audio/resolver.ts`.
- `src/core/slug.ts`, `src/core/{content-schema,compare}.ts` (keep Zod out of the compare player).
- `astro.config.mjs` (CSP build step), `public/_headers`, `tests/e2e/security.spec.ts`, docs.

## Acceptance

- [x] `/api/previews` resolves only provider ids of tracks in `content/tracks`; others come back
      in `missing` with no provider call. At most two ids per `a|b` chain.
- [x] The admin panel plays any id through `/api/admin/previews`, behind the Access check.
- [x] `/api/flag` stores flags only for tracks in the content.
- [x] One shared body reader, origin check and reply helper for the POST routes.
- [x] Every page sends CSP (hashed inline scripts, no `unsafe-inline` scripts, no framing), HSTS,
      `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP.
- [x] The build fails if a page gains an inline event handler or the CSP placeholder goes missing.
- [x] Unit tests, `security.spec.ts`, real Deezer playback under the CSP (local preview).
- [ ] Ruslan: one Cloudflare rate-limit rule for `/api/*` (dashboard).
- [ ] Checked on a real phone (audio on iOS Safari under the CSP).
