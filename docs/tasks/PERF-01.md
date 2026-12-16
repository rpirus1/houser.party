# PERF-01: Performance bundle (precache, Star markup, nav alignment)

**Goal:** the performance findings from the 16 Dec production scan, plus the held nav fix:
the service worker downloaded 1.2 MB on a first visit (half of it fonts only the dev moodboard
uses, plus the admin islands), and every Star drew its print as up to 331 separate elements.

**Approach (approved 16 Dec, "Yes, start it"):** precache what public pages reach, not name
patterns; merge each print into a few paths; keep the moving Stars as they are.

## Files you may touch

- `astro.config.mjs` (PWA manifest transform), `src/lib/precache.ts` (+ test).
- `src/core/print-path.ts` (+ test), `src/components/dna/PrintShapes.astro`,
  `src/components/dna/star-model.ts` (viewBox rounding).
- `src/components/Header.astro`, `src/styles/components.css` (nav icon alignment), docs.

## Acceptance

- [x] The precache holds only `_astro/` files a public page reaches: 110 → 72 entries, about
      1.2 → 0.56 MB compressed; no admin islands, 3 fonts instead of 29.
- [x] Each Star's print is one filled path, one stroked path per width, and its rings. Elements
      per page: Home 1,342 → 553, Learn 1,664 → 530. Same picture (pixel check of all 17 Stars:
      9 identical, 8 differ on under 0.1% of pixels, anti-aliasing where shapes touch).
- [x] Star viewBoxes without float noise.
- [x] Desktop nav icons centred on their labels' capitals.
- [x] Unit tests; full e2e (offline pages still served from the smaller precache).
- [ ] Transfer size: flat (brotli ±0.7 KB); the win is DOM size, not bytes.
