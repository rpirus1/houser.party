# Changelog

Format: [Keep a Changelog](https://keepachangelog.com). One line per merged task, newest first, with the task ID.

## [Unreleased]

### Added

- W2-02: 10 comparison drafts (`content/comparisons/*.md`, all `status: draft`, no `at`, no tracks yet) covering all 17 subgenres, and a comparisons checklist in `docs/content-review.md`. Decision D30.
- W1-12: dev-only curation UI. `/dev/curate` (progress per subgenre) and `/dev/curate/<slug>` (play, BPM, labels; keys J/K A R U Space; confidence slider, notes, "Belongs to" moves a track to another subgenre's file) write `content/tracks/*.yaml` with minimal diffs via the `yaml` Document API. Registered by an Astro integration and a Vite middleware for `astro dev` only, so `dist/` has none of it (tested). "Add a track" (`/`): paste a Deezer link or ISRC, or search artist – title, listen, then add as candidate or approved. Decision D29.
- W1-11: global audio controller (`src/lib/audio`, nanostores): one track at a time across islands, `play`/`pause`/`seek`/`switchTo(ref,{keepOffset})`, batched preview prefetch, re-resolve on expiry or error, GainNode fades behind one switch (`DEFAULT_FADE`), Media Session, Space and ←/→ keys. `PlayButton` and `MiniPlayer` islands, dev page `/dev/audio?spike=1`. Decision D27.
- W2-04: daily game generator `src/core/game.ts` (5 rounds, easy→hard distractors, hint cue, 14-day no-repeat, weekly balance, graceful degradation) with seeded PRNG `src/core/seed.ts` and fixtures; `scripts/build-daily-games.ts` runs as `prebuild` and writes `public/daily/*.json` for 60 days (exits 0 with a warning while no tracks are approved; `--fixtures` for local dev). Decision D28.

- W1-10: `pnpm find-candidates` (`--subgenre`, `--limit`, `--dry-run`): anchor artists → Deezer top tracks → `content/tracks/<slug>.yaml` as `status: candidate`, throttled (40 req / 5 s), 429 backoff, `.cache/` disk cache, idempotent merge. 510 candidates generated (30 per subgenre). Decision D26.
- W1-03: `GET /api/previews` (batched preview URLs, max 10 ids, memory + Cache API, Deezer primary with iTunes fallback, `PreviewProvider` in `src/lib/`), the phone audio spike `/dev/audio-spike?spike=1`, findings in D24 and the Deezer email draft `docs/deezer-email-draft.md`.
- W1-13: D1 database `houser` in the EU jurisdiction (D25), `DB` binding in `wrangler.jsonc` with `migrations_dir`, typed in `src/env.d.ts`. `0001_init.sql` applied locally and remotely (11 tables).
- W1-09: `/subgenres/[slug]` (17 drafts: answer-first summary, DNA chart, BPM/era, cues, reference-track placeholder, anchors, related, sources), `/subgenres` index (house vs neighbours, mini DNA charts), `/learn` hub, JSON-LD (DefinedTerm/Set, FAQPage, BreadcrumbList), `src/lib/seo.ts`. Drafts show on workers.dev with a badge and `noindex` while `SHOW_DRAFTS` is on (D23; W2-12 turns it off). 0 KB JS.
- W1-08: draft content for the 17 launch styles (`content/subgenres/*.md`, all `status: draft`), the relation graph and Ruslan's review checklist in `docs/content-review.md`.
- W1-02: Cloudflare deploy and CI. `@astrojs/cloudflare` + `wrangler.jsonc` (Worker `houser`, static assets), `ci.yml` (check, test, build, Playwright chromium) and `deploy.yml` (`wrangler deploy` on main, `versions upload` + PR preview comment on PRs). Decision D22.
- W1-07: `DnaChart.astro` (radar and bars, sm/md/lg, 1–2 series told apart by dash, hatch and marker, `role="img"` + hidden data table, 0 KB JS) and the dev-only showcase `/dev/dna` (D21).
- W1-04: design tokens (`src/styles/tokens.css`: dark-first palette, 6 DNA colours + pattern ids, type scale, radii, motion, reduced motion), `BaseLayout` with skip link, header, footer attribution, `Seo`, and a temporary HeroUI probe island (29.9 KB gz, decision D19).
- W1-05: content collections and zod schemas (`subgenres`, `comparisons`, `tracks`), `publishedOnly()`, and `scripts/validate-content.ts` (schema + graph checks, draft list) wired into `pnpm check`.
- W1-06: `src/core` DNA math. DNA types, BPM → tempo, track/mix/average DNA, match score (centred cosine + Σ min mix overlap) with deterministic reasons, taste DNA (decayed mean) and ear profile kept separate (D14), game eligibility (D17). Rounding only at API boundaries (`src/core/README.md`).
- W1-01: repo bootstrap. Astro 7 + React islands + Tailwind v4, TypeScript strict (6.0), ESLint, Prettier, Vitest, Playwright smoke test. Docs (brief, plan, decision log D1–D17, roadmap, task cards). D1 schema migration `0001_init.sql` (not applied yet). Claude Code project setup (CLAUDE.md, `/task` and `/draft-subgenre` skills, `qa` and `content-reviewer` agents).
