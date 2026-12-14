# SEO-01 — Internal links in slash form

**Model:** Opus (coordinator) · **Deps:** W2-11 · **Refs:** decisions D40

## Goal

Every internal page link points at the slash form (`/subgenres/deep-house/`), so no click goes through Cloudflare's 307 to the slash form and Google stops finding the slashless URLs (Search Console, 14 Dec: "Page with redirect" for `/subgenres` and `/subgenres/organic-house`).

## Files you may touch

`src/lib/seo.ts`, `src/components/subgenre/Breadcrumbs.astro`, `src/pages/compare/[pair].astro`, `src/pages/daily/index.astro`, `src/pages/practice.astro`, `src/islands/**` (link hrefs only), `tests/e2e/*.spec.ts`.

## Do

- `subgenrePath`, `SUBGENRE_INDEX.path` and `LEARN.path` return the slash form; breadcrumbs render `canonicalPath(c.path)`.
- Hard-coded island links (`/daily`, `/practice`, `/me`, `/subgenres/<slug>`, `/compare/<id>`, `/practice?pair=`) get the slash.

## Acceptance criteria

- [x] The SEO e2e scan fails on any `href="/…"` in the built HTML that is not a file and does not end in `/`.
- [x] Full chromium e2e green.

## Out of scope

- The http → https redirect: a Cloudflare zone setting ("Always Use HTTPS"), Ruslan's to turn on.
- Changing Cloudflare's 307 to a 308/301.
