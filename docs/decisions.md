# Decision log (ADR-lite)

Format: **context → decision → consequences**. Newest at the bottom. Never edit an accepted decision. Supersede it with a new entry that says so.

---

## D1 — Name and domain (26 Nov 2026)

- **Context:** need a short, memorable brand. houser.party was available and cheap.
- **Decision:** product name **Houser**, domain **houser.party**. Buy it in Week 1 (moved up from Week 2, see PLAN §2).
- **Consequences:** a generic TLD has no SEO penalty, and titles carry the keywords. The .party TLD has a spam history, so Phase 3 email must come from a subdomain with SPF/DKIM/DMARC.

## D2 — Launch subgenres (26 Nov 2026)

- **Decision:** 14 house subgenres: deep, tech, afro, organic, melodic, progressive, minimal/deep tech, lo-fi, soulful, jackin', disco/nu-disco, Chicago (classic), electro house, bass house.

## D3 — Adjacent styles (26 Nov 2026)

- **Decision:** at most 2–3. Launch with **UK garage, amapiano, Italo/Balearic**, tagged "neighbour of house" (`family: neighbour`). They get full pages and appear in the game. Melodic techno etc. stay out.

## D4 — Hosting (26 Nov 2026)

- **Decision:** **Cloudflare** (existing account): Workers + static assets, DNS, registrar.

## D5 — Game format (26 Nov 2026)

- **Decision:** **"Name this subgenre"**: one 30 s preview, pick its subgenre from 4 options. Distractors come from `often_confused` first, and difficulty ramps across the 5 daily rounds.

## D6 — Astro instead of Next.js on OpenNext (26 Nov 2026)

- **Context:** the Workers Free plan caps a Worker at 3 MiB compressed and 10 ms CPU per request, and dynamic requests are limited to 100k/day. Next.js via OpenNext often hits the size cap and makes every SSR page a billable request. The site is about 90% static content with a few interactive widgets. Cloudflare acquired Astro in Jan 2026.
- **Decision:** **Astro** (static-first, latest major) + **React islands** for interactive parts, deployed with `@astrojs/cloudflare`. Only `/api/*` runs as Worker code.
- **Consequences:** static pages are free and unlimited, and the JS budget is easy to meet. `next/og` is replaced by build-time OG images (D10). Less "Next.js" signal in the portfolio, which the case study frames as a deliberate cost call.

## D7 — Cloudflare D1 instead of Supabase (26 Nov 2026)

- **Context:** Phase 1 needs no runtime DB (content and games are static). Phase 2 needs artist lookup and fuzzy name matching. Supabase free pauses after 7 days idle and adds an external hop from Workers.
- **Decision:** **D1** (SQLite, EU location) for Phase 2 data. Fuzzy name matching runs in the Worker over a prebuilt index, with D1 doing exact alias lookups. Schema: `migrations/0001_init.sql`.
- **Consequences:** an all-Cloudflare stack on free tiers (5 GB, 5M rows read/day). No Postgres trigram search. Phase 3 auth must be re-decided (likely Better Auth on D1).

## D8 — Daily games built statically (26 Nov 2026)

- **Context:** the brief had a `daily_game` table + Cron Trigger.
- **Decision:** generate games **at build time** (deterministic seed, 60 days ahead) into `public/daily/*.json`. A weekly scheduled GitHub Action rebuilds and redeploys.
- **Consequences:** no cron, DB or midnight failure mode. Answers are visible in client JSON, as with Wordle, which is acceptable for an MVP. The day boundary uses the user's local date.

## D9 — Analytics: Cloudflare Web Analytics + Workers Analytics Engine (26 Nov 2026)

- **Context:** Plausible costs money; self-hosted Umami needs a server and a DB.
- **Decision:** CF Web Analytics for pageviews + `/api/e` writing funnel events to **Workers Analytics Engine** (free: 100k events/day).
- **Consequences:** cookieless, no new third party, $0. Funnels are SQL queries kept in docs.

## D10 — Build-time OG images (26 Nov 2026)

- **Decision:** satori + resvg in Node at build. The game share uses 6 static score pages (`/daily/share/0…5`).
- **Consequences:** zero runtime cost, nothing to hit Worker size limits. There are no per-user OG images, which is fine for an MVP.

## D11 — Dev-only curation UI (26 Nov 2026)

- **Decision:** `/dev/curate` exists only in `astro dev` and writes `content/tracks/*.yaml`. Never deployed.
- **Consequences:** no admin auth needed. Git history is the curation audit trail.

## D12 — Preview providers: Deezer primary, iTunes Search API fallback (26 Nov 2026)

- **Context:** all audio depends on Deezer, and its terms don't clearly cover commercial or game use. Ruslan approved the iTunes Search API as a fallback.
- **Decision:** all preview access goes through a `PreviewProvider` interface. Deezer is primary, iTunes Search API is the fallback. Resolve preview URLs at play time via a batched `/api/previews` route + Cache API. Never rehost audio.
- **Consequences:** the footer and about page credit both, and the Apple Music badge or link is required next to iTunes-sourced previews. Track records may carry `itunes_id` (added with the provider work).

## D13 — Discogs dump import moves to Week 3; MusicBrainz out of Phase 1 (26 Nov 2026)

- **Decision:** Phase 1 uses hand-curated anchor artists/labels and a `discogs_styles` mapping in front-matter. The dump import serves Phase 2 artist DNA. ISRC lookups go directly via Deezer.
- **Consequences:** Week 1 is de-risked. Artist pages wait for Phase 2, as planned.

## D14 — Taste DNA and ear profile are separate (26 Nov 2026)

- **Context:** being good at recognising a style is not the same as liking it.
- **Decision:** **Taste DNA** comes from likes and "I'd go" reactions. The **ear profile** is game accuracy per subgenre. The Phase 2 match score uses taste; its explanation may cite the ear profile.

## D15 — A/B toggle instead of synced dual playback (26 Nov 2026)

- **Decision:** compare pages use one transport that switches between track A and B at the same offset.

## D16 — Toolchain pins (26 Nov 2026)

- **Decision:** TypeScript **6.0.x**, because `@astrojs/check` and `typescript-eslint` don't support TS 7 yet. pnpm 12. Node ≥ 22.12 (local: 24). Single package, no monorepo. `src/core` is shared by the app and `scripts/`.
- **Consequences:** revisit TS 7 when both tools support it.

## D17 — Game eligibility rule (26 Nov 2026)

- **Decision:** a track is game-eligible only if a `curator` label has confidence ≥ 0.8 and no conflicting curator label exists. Discogs disagreement flags it for review.

## D18 — Content schema details (26 Nov 2026)

- **Context:** W1-05 card leaves some schema details open.
- **Decision:** zod comes from `astro/zod` (no extra dependency); schemas and graph checks live in `src/core/content-schema.ts`, shared by `content.config.ts` and `scripts/validate-content.ts` (which adds `yaml` as a devDependency for parsing). Subgenres need 3–5 cues and ≥ 2 sources (per `content/CLAUDE.md`). A track file is `tracks: [...]` in `content/tracks/<slug>.yaml`. A comparison file is `<a>-vs-<b>.md` with `subgenre_a`, `subgenre_b`, `title`, `summary`, `cues[]` (`side: a|b|both`), optional `track_a`/`track_b` track ids. `related` and `often_confused` must be symmetric; `evolved_from` is directed. `publishedOnly(entries, includeDrafts = false)` defaults to production behaviour; pages pass `import.meta.env.DEV`. Examples live in `content/_example/{valid,broken}/` (ignored by the collections, used by the tests).
- **Consequences:** `pnpm check` runs `validate-content` first. Schema changes are made in `src/core/content-schema.ts`.

## D19 — HeroUI v3 measured and kept; its CSS is scoped to island pages (26 Nov 2026)

- **Context:** C14 asked for a measured HeroUI island cost, with a stop-and-ask threshold of 50 KB gz.
- **Decision:** HeroUI 3.2.8 (`@heroui/react` + `@heroui/styles`). A `client:visible` Button island measures **29.9 KB gz** for the HeroUI chunk (React runtime chunks are shared by any island: +69 KB gz), under the 50 KB threshold, so it stays. Its stylesheet (~40 KB gz) is imported by the island itself (`src/styles/heroui.css`), so only pages that render an island download it. Content pages keep ~3.5 KB gz of CSS and 0 KB JS. HeroUI's CSS variables are mapped onto Houser tokens in `heroui.css`; `tokens.css` remains the one place to re-skin.
- **Consequences:** the tokens use `@theme` names; HeroUI variable overrides are unlayered (HeroUI's own sit in `@layer base`, which beats `@layer theme`). Watch the combined JS (~99 KB gz for the probe page) against the 200 KB budget as islands are added. Use per-component imports from `@heroui/react` only (tree-shaken, `sideEffects: false`).

## D20 — DNA math parameters (26 Nov 2026)

- **Context:** W1-06 needed concrete numbers where BRIEF §8, D14 and D17 give only the shape. (Numbered D20 because two open PRs both claim D18. Renumber on merge if needed.)
- **Decision:**
  - Match score = `round(100 · (0.6 · dnaScore + 0.4 · mixOverlap))`, where `dnaScore = (cos + 1) / 2` on DNA centred at 5. DNA only when either side has no mix (taste DNA).
  - Track DNA: a subgenre labelled by several sources counts once, at its highest confidence. A BPM alone never yields a DNA.
  - Taste DNA: decayed running mean, decay 0.9 per signal, like and "I'd go" weighted 1:1 (tunable constants).
  - D17 "conflicting curator label" = another curator label on a different subgenre with confidence ≥ 0.5, so a tie counts as one. "Discogs disagreement" = Discogs has labels and none is the curator answer. It flags for review and doesn't block.
  - No rounding inside `src/core`. Only `score` (integer) and reason texts (1 decimal) are rounded, and `roundDna` is for storage and display.
- **Consequences:** all are named constants in `src/core`. Retune them after real data arrives (W2 curation).

## D21 — DNA chart: series styling and the dev-only showcase (26 Nov 2026)

- **Context:** W1-07. Two overlaid series must differ without colour, and the showcase page must not ship.
- **Decision:**
  - Series `a` = solid accent outline, flat fill, round markers. Series `b` = dashed light outline, diagonal hatch, diamond markers. Each dimension keeps its token colour plus an SVG twin of its `--pattern-*` token. Two series must have different styles (the component throws otherwise).
  - DNA colours are applied with Tailwind `fill-dna-*` classes (listed literally in `src/components/dna/geometry.ts`). Tailwind v4 only emits `--color-dna-*` when a utility uses it, so a bare `var(--color-dna-tempo)` resolved to nothing (black).
  - `src/pages/dev/dna.astro` returns 404 unless `astro dev` or `HOUSER_DEV_PAGES=1` at build. The Playwright webServer sets it so e2e can reach the page; deploy builds do not.
- **Consequences:** a production build still emits `/dev/dna/index.html` containing a 404 body (Astro writes a file for a static route even when it returns 404). For a truly absent route, add an Astro integration that injects `/dev/*` routes only for `astro dev` (needs `astro.config.mjs`; not in this card).

## D22 — Cloudflare adapter settings and deploy flow (26 Nov 2026)

- **Context:** W1-02. `@astrojs/cloudflare` 14 turns on a KV session binding and an Images binding by default, and prerenders in workerd. The site is static and on free tiers (D4, D6).
- **Decision:**
  - `session: false` and `imageService: 'compile'`: no auto-provisioned KV namespace, no runtime Images binding. Re-enable when a feature needs them.
  - `prerenderEnvironment: 'node'`: static pages are rendered in Node at build time. In workerd `process.env.HOUSER_DEV_PAGES` (D21) is empty, so the e2e-only `/dev/dna` page disappeared.
  - `wrangler.jsonc` stays minimal (`name`, `main`, `assets`, `observability`). W1-13 (D1) and W2-10 (Analytics Engine) add their bindings to it. `wrangler` is a devDependency and CI calls it through `pnpm exec` (no wrangler-action).
  - Production: a push to `main` runs `wrangler deploy`. PRs from this repo run `wrangler versions upload`; the preview URL is read from `WRANGLER_OUTPUT_FILE_PATH` and posted as one PR comment that is updated on each push. Fork and Dependabot PRs skip the preview (no secrets).
  - `workerd: true` added to `allowBuilds` in `pnpm-workspace.yaml` (pnpm 12 blocks install scripts otherwise).
- **Consequences:** until the first `/api/*` route exists there is no Worker script (assets only, 0 KiB). From then on the adapter emits `main` and the 3 MiB / 10 ms free-plan limits apply.

## D23 — Drafts visible on workers.dev until the custom domain; W2-12 flips SHOW_DRAFTS off (26 Nov 2026)

- **Context:** W1-09. Every content file is still `status: draft`, and Ruslan, the only visitor of the workers.dev site, reviews the drafts there. `publishedOnly()` alone would leave the deployed site with no subgenre pages.
- **Decision:**
  - `src/lib/site-config.ts` exports `SHOW_DRAFTS` (`true` for now). Every `publishedOnly()` call on the subgenre pages passes it (via `src/pages/subgenres/_data.ts`), in dev and in production builds alike. W2-12 sets it to `false` when the custom domain launches; from then on only `reviewed` content ships.
  - A draft page renders a "Draft — not published" badge and `<meta name="robots" content="noindex">`. `/subgenres` and `/learn` are `noindex` while they show any draft.
  - The `DefinedTermSet` JSON-LD lists `reviewed` entries only (no set is emitted when there are none), and a draft's `DefinedTerm` does not point at it. There is no sitemap yet; when one is added it must skip drafts too.
  - Links to related, confused-with and evolved-from styles render only when the target page exists in the same build, so turning drafts off never leaves a broken link.
  - JSON-LD per page: `DefinedTerm`, `BreadcrumbList`, and a `FAQPage` (what is it, what BPM, how to recognise it by ear) whose answers are the visible summary, BPM line and cues. The page body Markdown renders after the cues, before the reference-track placeholder.
- **Consequences:** when `SHOW_DRAFTS` goes `false`, `tests/e2e/subgenre.spec.ts` needs reviewed content or fixtures (it assumes the 17 draft pages exist). `astro.config.mjs` still has no `site`, so `Seo.astro` emits no `<link rel="canonical">` and JSON-LD URLs are root-relative; set `site` with the custom domain (W2-12) and both become absolute.

## D25 — D1 database created with EU jurisdiction (26 Nov 2026)

- **Context:** W1-13. D7 and PLAN §2c put Phase 2 data in D1. Data must stay in the EU (GDPR). Wrangler 4.168 `d1 create` offers two options: `--location` (a placement hint: weur, eeur, apac, …) and `--jurisdiction` (a restriction: eu, fedramp, us). Per the CLI help, a jurisdiction overrides the location hint.
- **Decision:**
  - Database `houser` created with `npx wrangler d1 create houser --jurisdiction eu`. Wrangler reported region EEUR. The ID is not a secret and is in `wrangler.jsonc`.
  - `wrangler.jsonc` gets `d1_databases` with binding `DB`, `database_name: "houser"` and `migrations_dir: "migrations"`. The binding is named `DB`, not the `houser` that the wrangler snippet suggested.
  - `src/env.d.ts` types `DB` through a minimal structural `D1Database` (prepare/batch/exec, plus bind/all/first/run on statements). `@cloudflare/workers-types` is not a direct dependency, and the card does not allow a `package.json` change. Replace these declarations with the official types if that package becomes a direct dependency.
  - `migrations/0001_init.sql` is applied to the local and remote databases. Later schema changes go in new migrations.
- **Consequences:** the jurisdiction is fixed at creation, so another jurisdiction would mean a new database. No runtime code uses `DB` yet (Phase 1). The Phase 2 `sync-db` script (out of scope here) will write to it.

> > > > > > > origin/main
