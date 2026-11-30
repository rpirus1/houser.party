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

## D24 — Preview API, audio spike findings and fade strategy (26 Nov 2026)

- **Context:** W1-03. C1/C5/C15 needed facts about Deezer and iTunes previews, and the fade strategy for iOS, where `audio.volume` is read-only. (Numbered D24 because D22 and D23 are taken.)
- **Verified on 26 Nov 2026** (curl against both APIs, `astro preview` in workerd, and desktop Chromium running `/dev/audio-spike`):
  - **Expiry:** a Deezer preview URL is signed (`hdnea=exp=<epoch s>~acl=…~hmac=…`) and lives **900 s (15 min)**. `exp` is read from the URL, so nothing is hard-coded. Cache TTL is `min(600 s, time to exp − 180 s)`; a URL that has under **3 min** left is neither cached nor served from cache, so every response gives the client at least 3 min of validity (Android saw cached entries served at ~745 s remaining).
  - **CORS:** the Deezer preview CDN (`cdnt-preview.dzcdn.net`) answers GET and OPTIONS with `Access-Control-Allow-Origin: *` (and allows the `Range` header). The iTunes CDN (`audio-ssl.itunes.apple.com`) does the same. A cross-origin `fetch()` with `Range` returns 206, and a `crossOrigin="anonymous"` element routed through `MediaElementSource` delivered real samples to an `AnalyserNode` (RMS 0.045 on desktop Chromium), so Web Audio is not blocked by tainting.
  - **No batch endpoint on Deezer.** `/track/{id}` is one call per id, so `/api/previews` makes up to 10 parallel subrequests inside one Worker request (well under the free plan's 50 subrequests and Deezer's 50 req / 5 s). iTunes `lookup?id=a,b,c` is a true batch (1 call).
  - **Cache API is a no-op on `*.workers.dev`** (Cloudflare docs). So the route layers a per-isolate memory cache in front of `caches.default`: the preview deploy and the current `workers.dev` site still get repeat hits, and a custom domain gets the shared edge cache without code changes. 5 ids: 250 ms cold, 9 ms warm locally.
  - **Desktop Chromium:** a GainNode ramp took the signal from RMS 0.25 → 0.09 → 0.00 over 3 s; `audio.volume` is settable (reads back what you set). These are measured numbers; nobody listened.
- **Decision (strategy):**
  1. One code path on every platform: the audio controller (W1-11) creates each element with `crossOrigin = 'anonymous'`, routes it through `MediaElementSource → GainNode → destination`, and fades with `gain.linearRampToValueAtTime`. Because both CDNs send CORS headers there is no need for a platform split, and no need to proxy audio.
  2. `audio.volume` is not used for fades. It is only a fallback if the Web Audio graph cannot be built.
  3. Android Chrome confirms the path (table below). If the iPhone test shows the graph is silent or crossOrigin playback fails on iOS Safari, iOS falls back to a hard cut (C5's original fallback) and this entry gets amended.
- **Decision (API):** `GET /api/previews?ids=dz:123,it:789` (max 10, deduplicated, `Cache-Control: no-store`, `X-Robots-Tag: noindex`). An entry may be a fallback pair, `dz:123|it:789` ("Deezer, else iTunes"). The fallback is tried only for entries the primary missed or errored on. The result is `{ previews: {id: {url, expiresAt, duration, source, link?}}, missing: [], cached: [] }`. `link` is the Apple Music page; it must be shown next to iTunes-sourced previews (D12). `duration` is the 30 s clip length, not the full track.
- **Decision (spike page):** `/dev/audio-spike` is server-rendered and returns 404 unless `?spike=1` is present (or `astro dev` / `HOUSER_DEV_PAGES=1`). It sends `X-Robots-Tag: noindex, nofollow` and a `noindex` meta. The flag is a gate against stray visitors, not security: the page only plays 30 s previews. Delete the page once W1-11 ships.
- **Phone results.** Android Chrome 158 (Android 10) was run by Ruslan on the PR preview on 26 Nov 2026. **iPhone is still pending.** Fill in the iPhone column from the page's "Copy results" output:

  | Test                                          | iPhone Safari | Android Chrome                                                                           |
  | --------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------- |
  | Plain playback                                | _tbd_         | pass; starts in 20–131 ms; duration 30.0 s                                               |
  | CORS element + Web Audio signal (test 3)      | _tbd_         | pass; Range fetch 206 audio/mpeg; RMS 0.05–0.26; ctx running                             |
  | GainNode fade audible and smooth (test 4)     | _tbd_         | pass; RMS 0.27 → 0.10 → 0.00; heard smooth                                               |
  | `audio.volume` fade (iOS expected: ignored)   | _tbd_         | settable (0.3 reads back); heard smooth                                                  |
  | Media Session controls on lock screen / shade | _tbd_         | pass; play, pause, next, previous, seekto received; `navigator.audioSession` unsupported |
  | Silent switch: plain vs GainNode (iOS)        | _tbd_         | n/a                                                                                      |
  | A/B switch latency; auto-switch without a tap | _tbd_         | pass; tap 2–25 ms, auto (no tap) 3–17 ms                                                 |
  | URL still valid after expiry (expected: 403)  | _tbd_         | 206 at 549 s before expiry; the after-expiry re-check did not complete (page closed)     |

- **Consequences:** the W1-11 audio controller builds on the Web Audio path above. Cue timestamps (C4) stay phrased loosely: previews can change. A throttle is not implemented: 10 ids × many concurrent clients could exceed Deezer's 50 req / 5 s, but the cache makes that unlikely at launch. Revisit if Deezer returns quota errors (code 4; the provider throws on them so the fallback runs and nothing is cached). The Deezer terms question (C1) is unchanged: see `docs/deezer-email-draft.md`.

## D25 — D1 database created with EU jurisdiction (26 Nov 2026)

- **Context:** W1-13. D7 and PLAN §2c put Phase 2 data in D1. Data must stay in the EU (GDPR). Wrangler 4.168 `d1 create` offers two options: `--location` (a placement hint: weur, eeur, apac, …) and `--jurisdiction` (a restriction: eu, fedramp, us). Per the CLI help, a jurisdiction overrides the location hint.
- **Decision:**
  - Database `houser` created with `npx wrangler d1 create houser --jurisdiction eu`. Wrangler reported region EEUR. The ID is not a secret and is in `wrangler.jsonc`.
  - `wrangler.jsonc` gets `d1_databases` with binding `DB`, `database_name: "houser"` and `migrations_dir: "migrations"`. The binding is named `DB`, not the `houser` that the wrangler snippet suggested.
  - `src/env.d.ts` types `DB` through a minimal structural `D1Database` (prepare/batch/exec, plus bind/all/first/run on statements). `@cloudflare/workers-types` is not a direct dependency, and the card does not allow a `package.json` change. Replace these declarations with the official types if that package becomes a direct dependency.
  - `migrations/0001_init.sql` is applied to the local and remote databases. Later schema changes go in new migrations.
- **Consequences:** the jurisdiction is fixed at creation, so another jurisdiction would mean a new database. No runtime code uses `DB` yet (Phase 1). The Phase 2 `sync-db` script (out of scope here) will write to it.

## D26 — Candidate tracks come from anchor artists' Deezer top lists, not label search (26 Nov 2026)

- **Context:** W1-10. The card says to search Deezer with the front-matter anchor artists and labels. Probing the live API showed: `/search/track?q=artist:"Black Coffee"` is fuzzy and returns unrelated artists ("Bossa Nova Musician Artist"); `label:` search matches album titles, not labels (`label:"Defected"` returns "Mis Defectos"); `/search/artist` plus `/artist/{id}/top` returns the right artist's tracks in one or two calls. Deezer's `bpm` field is `0` for most tracks.
- **Decision:**
  - Each `anchors.artists` name is resolved to a Deezer artist by exact normalised name (most fans wins; no lookalike guesses), then `/artist/{id}/top?limit=50` gives the pool. Anchor `labels` are not searched; they stay a curation hint in the front-matter. `content/tracks/_artist-overrides.yaml` (`{name: deezer_id}`, optional) fixes a wrong match.
  - The pool drops tracks without a preview, DJ mixes / remix packs / "(Mixed)" cuts, and durations outside 2–10 min, and collapses re-releases of one song (`Drive`, `Drive (Edit)`). Artists are interleaved round-robin so one prolific artist cannot dominate. `/track/{id}` (BPM, ISRC) is fetched only for tracks that could be added.
  - `--limit N` (default 30) is the target number of **non-rejected** entries per file, not a number to add. Existing entries (candidate, approved, rejected) are never touched, rejected ones are never re-added, and nothing is written when nothing is added, so re-runs are idempotent. Rejecting a track and re-running tops the file back up.
  - A song is listed under one subgenre only: dedupe by Deezer id, ISRC, track id and (artist, title) across all `content/tracks/*.yaml`. Subgenres are processed in file-name order, so earlier ones win shared tracks (e.g. Larry Heard is in both chicago-house and deep-house).
  - Track ids are `<artist>-<title>` slugs (`-<deezer id>` on a clash). Only Deezer ids and metadata are stored: never audio or preview URLs (those expire and are resolved at play time).
  - Throttle 40 req / 5 s (limit is 50), backoff on 429/5xx and on Deezer's quota error (HTTP 200, code 4), responses cached 7 days in `.cache/deezer/`.
- **Consequences:** a Deezer BPM is stored when Deezer has one (about a quarter of tracks) and a note flags values far outside the subgenre range; the rest stay empty for the curator or a later source. Artists with no usable Deezer catalogue (Alfredo, DJ EZ, Raresh) contribute nothing, so those subgenres lean on their other anchors. `src/lib/deezer.ts` is reused only for its `FetchLike` contract and constants: its provider returns just the preview, so the script calls `/track/{id}` itself.

## D27 — Global audio controller: one engine, one fade switch (26 Nov 2026)

- **Context:** W1-11. D24 settled the fade path on Android (Web Audio `GainNode`, CORS allowed by both CDNs); iPhone is not tested yet. The controller had to stay cheap on the JS budget and be easy to flip if iOS disagrees.
- **Decision:**
  1. **Nanostores, no `@nanostores/react`.** `src/lib/audio/store.ts` holds module-level atoms (`current`, `state`, `position`, `duration`, `attribution`, `error`, `fade`). Islands read them through a 10-line `useSyncExternalStore` hook. Every island and inline script imports the same module instance, so they share one engine. The engine (`createController`) takes its dependencies as arguments, so it is unit-tested with fake `Audio`/`AudioContext`.
  2. **One fade switch:** `DEFAULT_FADE` in `src/lib/audio/config.ts` (`gain` | `volume` | `cut`). `?fade=…` on any page overrides it for that visit, so Ruslan can compare strategies on the phone without a deploy. At runtime it can only degrade: no `AudioContext` or a failed graph → `volume`; `volume` that reads back unchanged (iOS) → `cut`; an element that fails twice with `crossOrigin` on → `volume` without CORS; an AudioContext that is not running 400 ms after playback starts (an element in a graph is silent then) → rebuilt as `volume`. If the iPhone test shows `gain` is silent or glitchy, set `DEFAULT_FADE = 'cut'` (one line) and amend D24.
  3. **One `<audio>` element per track, up to 3 kept paused**, each with its own gain node, so `switchTo(ref, { keepOffset })` (the W2-03 A/B toggle) restarts without a refetch. Fades are 120 ms in, 200 ms out. A new `play()` fades the old track out immediately, even while the new URL is still resolving.
  4. **Expiry and errors:** a resolved URL with under 20 s left is re-resolved. An element error is retried once with a forced re-resolve (expired link), then once without Web Audio, then reported. `NotAllowedError` (a start outside a tap, e.g. after an async URL lookup on iOS) leaves the track paused with "Tap play to start."; the URL is cached so the next tap starts at once.
  5. **Prefetch:** `PlayButton` asks for its URL when scrolled into view; asks within 50 ms are merged into one `/api/previews` call (max 10 ids per call).
  6. **Keys:** Space toggles and ←/→ seek ±5 s, only once a track has been chosen. Focused buttons, links, inputs, sliders, text fields and menus keep their own keys; buttons do not use the arrows, so ←/→ work while a PlayButton has focus.
  7. **Attribution (D12):** `MiniPlayer` shows "30 s preview via Deezer / Apple Music" and, for iTunes-sourced previews, the Apple Music link.
- **Consequences:** `PlayButton` + store + engine is about 5.5 KB gz on top of React (see the PR). `MiniPlayer` must be mounted by pages that have play buttons (W1-12 and later); it is deliberately not in `BaseLayout`, which would put JS on every content page. `/dev/audio-spike` stays until the iPhone results for W1-03 are in, then delete it (D24 said "once W1-11 ships").

## D28 — Daily game generator rules (26 Nov 2026)

- **Context:** W2-04. The card and D5, D8 and D17 describe the game's shape. The generator still needed concrete numbers and edge-case rules.
- **Decision:**
  - **Randomness:** FNV-1a with a murmur3 finaliser seeds mulberry32 (`src/core/seed.ts`). The seed is `houser-daily:v<GAME_VERSION>:<date>`. `src/core` never calls `Math.random`.
  - **Eligibility inside the generator:** `generateDay` runs D17 itself (`gameEligibility`), and the answer must be one of the subgenres passed in. The script passes `approved` tracks only.
  - **Selection:** the generator picks the answer subgenre first and then one of its tracks, so a subgenre with many tracks is not asked more often. Constraints, from most to least important: no repeated answer on a day, no track reused within 14 days, the weekly balance. When supply runs short they give way in reverse order, and each one that gives way is reported as a warning (`balance-relaxed`, `repeat-window-relaxed`, `duplicate-answer`). The only errors are fewer than 5 eligible tracks or fewer than 4 subgenres.
  - **Balance cap:** "no more than twice a week, if supply allows" means a rolling 7-day window (the day and the 6 before it) with cap `max(2, ceil(35 / answerable subgenres))`. With 17 subgenres the cap is 3, because 17 × 2 = 34 slots cannot hold 35 rounds. The property test also checks that at most one subgenre reaches 3 in any window. The cap drops to 2 at 18 or more answerable subgenres.
  - **Distractors:** distance is `1 − dnaSimilarity` (cosine on centred DNA, `core/match`). "Unrelated" means no `related` or `often_confused` link in either direction. Easy rounds take 3 random subgenres from the farther half of the unrelated ones. The medium round takes 1 random `related` subgenre (or the nearest `often_confused` one if there is none) plus 2 random unrelated ones. Hard rounds take up to 3 random `often_confused` subgenres and fill any gap with the nearest DNA. The hint is one seeded cue text, or `null` if the subgenre has no cues.
  - **History anchor:** `generateRange` always starts generating at `GAME_EPOCH` (2026-11-01) and passes each day's game into the next day's history. Day N therefore depends only on the input, never on the day the build ran. The script writes 60 days starting yesterday (UTC), so every local date from UTC−12 to UTC+14 is covered (D8).
  - **Output:** each round also carries `title` and `artist`, which the card did not list, for the reveal after an answer and for iTunes fallback lookups. `index.json` is `{ version, dates }`. A file is compact JSON with a trailing newline.
  - **Build hook:** `prebuild` runs `scripts/build-daily-games.ts`. It first removes earlier outputs (`YYYY-MM-DD.json`, `index.json`). With fewer than 5 eligible tracks it writes nothing and exits 0 with a warning. Fixture tracks are used only with `--fixtures`, and they have no provider ids.
- **Consequences:** every approved or removed track changes the history chain, so the upcoming days change. If a redeploy lands mid-day, that day's game can change too. This is acceptable while no progress is stored. Once W2-07 stores progress, deploy at a quiet hour or pin already-published days. Bumping `GAME_VERSION` reseeds every day. `src/core/fixtures/subgenres.ts` is a snapshot of the draft graph and may drift from `content/`, which is fine because only the tests use it.

## D29 — Curation UI: Vite dev middleware, injected routes, YAML Document edits (26 Nov 2026)

- **Context:** W1-12 (D11, D17). The curation page writes `content/tracks/*.yaml`, so it must exist only on Ruslan's machine, and the git diff of a curation session must stay readable.
- **Decision:**
  - **Local dev only, by construction.** An Astro integration in `astro.config.mjs` registers `/dev/curate` and `/dev/curate/[slug]` and a Vite plugin only when `command === 'dev'`. `astro build` adds nothing, so `dist/` has no such route or code (`tests/e2e/curate.spec.ts` walks `dist/` for file names and code markers, and requests the built site for 404s). The page files start with `_` so Astro's file router ignores them. They also return 404 when `import.meta.env.PROD`, and the API handler answers 404 for everything when `NODE_ENV=production`. This is deliberately not `HOUSER_DEV_PAGES` / `?spike=1` (D21, D24): those expose dev pages on deploys, and this one writes local files.
  - **API as Vite middleware, not an Astro API route.** Under the Cloudflare adapter the dev server runs routes in workerd, which cannot touch the real disk. The middleware (`/api/dev/curate[/<slug>]`, `src/lib/curate/`) runs in Node. Writes need `Content-Type: application/json` and a same-origin `Origin`, so a web page open in the same browser cannot post to it. Slugs are matched against the files in the directory, so a path cannot escape it. `HOUSER_CURATE_DIR` points the tracks directory elsewhere; the e2e uses it for a temp copy of `tests/fixtures/curate`.
  - **Minimal diffs.** Edits use the `yaml` Document API (`parseDocument`, `item.set`), so comments, key order, quoting and the order of tracks survive, and re-serialising all 17 real files is byte-identical (tested). Only the touched fields change: approve flips `status` and turns `labels: []` into a one-item list; reject is a one-line diff; approve followed by undo restores the file byte for byte. CRLF files keep CRLF. Writes go through a temp file and `rename`, and edits are serialised.
  - **Actions** (pure rules in `src/core/curate.ts`): _approve_ adds or updates the `curator` label for this subgenre (slider default 0.9, above the D17 floor of 0.8) and sets `approved`; _reject_ sets `rejected`; _undo_ sets `candidate` and removes this subgenre's curator label; _notes_ are one line, blank removes them; _Belongs to ▾_ **moves** the entry to the other subgenre's file as a `candidate` with a curator label (0.9) for it, because duplicate ids across files fail `validate-content` and `find-candidates` skips tracks it already knows from any file. Hearing "this is X" is not "X wants this track as a reference", so approving there stays a separate decision. The target file is written first, so a failure duplicates (validate flags it) rather than loses a track.
  - **Counts.** "Approved n/10" counts `status: approved`. "Game-eligible" counts approved tracks where `gameEligibility` (D17) is eligible and its answer is this subgenre, so a track approved at 0.75 shows as approved but not eligible, and the page says why.
  - **Keys.** J/K move, A approve, R reject, U undo, Space play/pause the selected track, `[` `]` confidence ∓0.05, N notes, M "Belongs to", Esc leaves a field. The handler is on `document` in the capture phase so it runs before the audio controller's own Space handler (which skips handled keys), and it stays out of text fields and menus. Moving or deciding auto-plays the next selected track (checkbox, remembered in `localStorage`, on by default). After a decision the selection jumps to the next undecided row.
  - **Add a track by hand** (`/`). Input is a deezer.com track link, a Deezer id, an ISRC (Spotify shows no ISRC, but most stores and Discogs do) or free text "artist – title". The dev server calls Deezer's public API with no account or key (the same endpoints as `find-candidates`, D12/D26, through its throttled client). The entry gets `status: candidate` (or `approved` with a curator label via "Add & approve"), `notes: Added by hand`, and is appended at the end of the file. It is refused when the song is already in any track file (Deezer id, ISRC or artist + title, so a re-release is caught), or when Deezer has no 30 s preview. **Spotify links are refused on purpose**: reading them means calling Spotify, which D12 and BRIEF §7/§11 do not list; Spotify's own preview URLs are also gone for new apps. Tests set `HOUSER_CURATE_DEEZER_FIXTURE` to a JSON list of fake tracks, so e2e never calls Deezer.
- **Consequences:** the dev server needs no extra dependency. The islands load with `client:only`, so no SSR of dev pages. A track moved by hand in an editor while the page is open is picked up on the next action, since each action re-reads the file. `playwright.config.ts` gained a second webServer (`astro dev` on port 4333, `E2E_CURATE_PORT`) and `E2E_PORT` for the preview port.

## D30 — Daily game UI: plain tokens instead of HeroUI, local-date pick, fixture e2e build (27 Nov 2026)

- **Context:** W2-05. D19 kept HeroUI for islands (29.9 KB gz + ~40 KB CSS), D28 writes 60 days of games from yesterday (UTC), and fixture tracks have no provider ids. (Numbered D30; renumber on merge if another open PR also claims it.)
- **Decision:**
  - **No HeroUI on `/daily`.** The game only needs buttons, a list and a figure, so it uses the Tailwind token classes that `PlayButton` and `MiniPlayer` already use. The page ships no HeroUI JS or CSS. Island chunk: 6.5 KB gz; the whole page is 81.5 KB gz of JS (React 68 KB, audio controller + play button + mini player ~7 KB) and 5.5 KB gz of CSS.
  - **Today = the device's local date** (`localDate()` uses local calendar fields), fetched as `/daily/<date>.json`. A missing file, a non-JSON body (a static host's fallback page) or no `public/daily` at all is the friendly "No game today yet" state, never an error. Only a network failure is an error (with a retry). In dev, the empty state links to the nearest available date (`?date=YYYY-MM-DD`, honoured only when `import.meta.env.DEV`).
  - **One preview batch.** On Start the island calls `prefetch` with all 5 round keys; the first `play` joins that request, so a game costs one `/api/previews` call (more only if a URL expires, D24). The key is `dz:<id>`, `it:<id>` or `dz:<id>|it:<id>`. A round whose track has no provider id still plays as a guess, without audio. The player title is "Round n of 5" until the reveal, so the lock screen and mini player do not give away the artist.
  - **Keys and focus.** `1`–`4`, `H` and `Enter` are handled by the island. Space stays with the audio controller (`keys.ts`), which leaves it to focused buttons. So during a round and at the reveal, focus sits on a heading (`tabindex=-1`), not a button, and Space toggles the audio. `Enter` is ignored on a focused button or link so it never double-fires. The reveal text is mirrored in a polite live region derived from state.
  - **The DNA overlay is a React twin of `DnaRadar.astro`.** Astro components cannot render inside an island, so `src/islands/game/DnaOverlay.tsx` reuses the pure `geometry.ts` (unchanged) and repeats the pattern `<defs>`. Answer = series `a` (solid), wrong pick = series `b` (dashed, hatched), D21; a right pick shows one series. If the radar changes, change both.
  - **Compare links** use a build-time map of the comparisons collection (`/compare/<entry id>`, W2-03), empty until those pages exist. Subgenre links open in a new tab, because progress is not stored (out of scope until W2-07).
  - **E2E fixtures.** `pnpm build:e2e` = `build-daily-games --fixtures && astro build`, and the Playwright web server uses it. `pnpm build` (deploys, CI build) is unchanged and writes no games until tracks are approved. Fixture tracks have no provider ids, so the spec adds fake Deezer ids to the daily JSON in `page.route` and mocks `/api/previews` and the audio files.
- **Consequences:** W2-06 and W2-07 can import `src/islands/game/DnaOverlay.tsx` and `src/lib/game/*`. A cleaner place for the fake ids would be `src/core/fixtures/tracks.ts` (not in this card's files). Leaving `/daily` mid-game loses progress until W2-07.

## D31 — PWA: Workbox via @vite-pwa/astro, a 100-byte inline registration, offline page, never cache audio or the API (27 Nov 2026)

- **Context:** W2-09 (PLAN C13, BRIEF §6). Houser must be installable, readable offline for pages already seen, and must never store audio or API responses (D24: previews are short-lived, signed URLs and may not be rehosted).
- **Decision:**
  - **Tooling.** `@vite-pwa/astro` 2.x (Workbox `generateSW`, `registerType: 'autoUpdate'` so a new worker skips waiting and claims clients) plus its peer `vite-plugin-pwa`, both devDependencies: nothing from them reaches the client. `injectRegister: false`: the Workbox window script is not used.
  - **Exception to the 0 KB rule.** Content pages gain exactly one inline script in `BaseLayout` (production builds only), 100 bytes: `'serviceWorker'in navigator&&addEventListener('load',()=>navigator.serviceWorker.register('/sw.js'))`. It registers after `load`, so it never competes with first paint. No JS file is added to content pages: before and after, they request 0 KB of JavaScript. `tests/e2e/pwa.spec.ts` asserts it stays under 1 KB and is the only executable script.
  - **Precache** (39 entries, 1305 KiB uncompressed, about 276 KiB gzipped, installed once per release): built HTML of every static page, `_astro/*` JS/CSS, icons, the manifest. Not precached: `/dev/*` (pages and dev-page scripts), `daily/*`, `og/*`, `_headers`. SSR routes (`/api/*`, the `?spike=1` dev pages) are not static files, so they are never in it.
  - **Runtime rules.** `/api/*`: NetworkOnly. `/daily/<date>.json`: NetworkFirst, 3 s timeout, one-day cache fallback, 5 entries. Audio CDNs (`*.dzcdn.net`, `*.mzstatic.com`, `audio-ssl.itunes.apple.com`) have **no route at all**, so the browser fetches them directly (Range requests untouched) and no worker code ever sees a response to store. The patterns are RegExps, which Workbox matches from the start for cross-origin URLs, so none can match those hosts by accident. The e2e plays a mocked preview from a `dzcdn.net` URL and checks that no cache holds an `/api/` or CDN URL.
  - **Offline fallback.** Not Workbox's `navigateFallback`: it answers every uncached navigation from the cache without trying the network, so a real 404 (or a page newer than the worker) would show "You're offline" while online. Instead a navigation route is NetworkOnly with `precacheFallback: /offline/`: online it is the real response, offline (fetch fails) it is the precached `/offline` page. `/offline` is `noindex`, static, no JS.
  - **Trailing slashes.** Cloudflare serves a page at `/learn/` and 307-redirects `/learn`, while the site links without slashes. The plugin's default turns `learn/index.html` into `learn`, which misses `/learn/` (a first visit lands there after the redirect). A `manifestTransforms` entry precaches the slash form and `urlManipulation` lets the slashless request find it, so both work offline.
  - **Plugin workaround.** With a static `output` the plugin writes `sw.js` into `dist/`, but the Cloudflare adapter serves `dist/client` (`dist/sw.js` would 404). The plugin only uses `build.client` when it sees `output: 'server'`, so `astro.config.mjs` hands the plugin's setup hook a config copy with that value. Astro's own config is unchanged. Drop this when the plugin handles adapter builds.
  - **Headers.** `public/_headers` (merged by the adapter with its `/_astro/*` rule; verified in `pnpm preview`): `/sw.js` and `/manifest.webmanifest` `Cache-Control: no-cache`; the hashed `workbox-*.js` is immutable.
  - **Icons.** 192, 512, maskable 512 and apple-touch-icon 180 PNGs, rendered by `scripts/build-icons.ts` (Playwright's Chromium, no new dependency) from the current favicon mark in the accent colour on the surface colour. A placeholder until the brand is final: re-run the script after replacing `public/favicon.svg`. iOS status bar style is `black` (content does not run under it).
- **Consequences:** a deploy is picked up on the next navigation after the new worker activates; there is no "update available" toast (out of scope). A page visited online keeps loading offline from the precache even if it changed on the server, until the next release. Real-device install is unverified (Android Chrome, iPhone Safari): Ruslan checks it on the preview URL. If the precache grows (W2-02 comparison pages, W2-05 daily page), watch the number the build prints (`precache N entries`).

## D32 — Comparison drafts: pair selection and no sources of their own (27 Nov 2026)

- **Context:** W2-02 (D15, D18). `comparisonSchema` has no `sources` field, but `content/CLAUDE.md` wants every factual claim backed by a source.
- **Decision:**
  - **Facts come from the subgenre files only.** A comparison restates BPM ranges, relations, cues and origins that are already in the two subgenre files (which carry the `sources`) and adds none of its own. The comparison's own content is the contrast: which listening cue separates the two, and what overlaps. A new fact must go into a subgenre file with a source first.
  - **Pairs:** taken from `often_confused` (one `related` pair, deep vs tech house, because it is the most searched). Chosen so all 17 subgenres appear at least once in 10 pairs, with near-duplicates avoided (no second pair of the same two families). Slugs are alphabetical, `<a>-vs-<b>`. The pair table with alternates is in the W2-02 PR.
  - **Cues:** 5–6 per file (the card says 4–6), each tagged `a`, `b` or `both`, with no `at` and no `track_a` / `track_b` until curation approves tracks.
- **Consequences:** if Ruslan swaps a pair, the new file must follow the same rules. A source field on comparisons can be added later (a schema change) if the compare page needs to show citations.

## D33 — Park amapiano and italo-balearic: 15 launch subgenres (30 Nov 2026)

- **Context:** after curation round 1 (W1-R) Ruslan decided to drop amapiano and italo-balearic "for now" (no curated tracks for either). This amends D2 (and the adjacent-styles line of D3, which listed both).
- **Decision:**
  - Launch with **15 subgenres**. The two styles are **parked, not deleted**: their files carry a `_` prefix (`content/subgenres/_amapiano.md`, `_italo-balearic.md`, `content/tracks/_amapiano.yaml`, `_italo-balearic.yaml`, and the two comparisons that used them, `_afro-house-vs-amapiano.md` and `_italo-balearic-vs-nu-disco.md`). The Astro glob (`[^_]*`), `scripts/validate-content.ts` and `build-daily-games` already skip `_` files, so no code changed.
  - Every relation to the two slugs was removed from the remaining files (graph stays symmetric, every style keeps ≥ 2 `often_confused`). Nu-disco dropped to one partner, so `nu-disco ↔ chicago-house` was added (Ruslan's pick, W2-14b; the pair was `related` and moved to `often_confused`).
  - The two comparisons were replaced by the W2-02 alternates `afro-house-vs-organic-house` and `deep-house-vs-soulful-house` (still 10 comparisons, all drafts, D32 rules).
- **Bring a style back:** (1) `git mv` its subgenre, tracks and comparison files to drop the `_`; (2) re-add its `often_confused` / `related` links in the partner files, symmetric, and the "How to tell it apart" bullets; (3) curate its tracks (`/dev/curate/<slug>`); (4) restore the counts in e2e tests and docs; (5) decide whether the replacement comparisons stay.
- **Left in place on purpose:** `src/core/fixtures/subgenres.ts` (independent 17-style test data, used by `src/core` tests only), the amapiano / italo notes in `docs/content-review.md`, and ADR / BRIEF / changelog history.

## D34 — Reference tracks on subgenre pages: top 10 by file order, previews resolved on play (30 Nov 2026)

- **Context:** W2-15. After curation round 1 each subgenre has 13–27 approved tracks, but a page should show a short, ranked list. The game must keep using all of them (D17).
- **Decision:**
  - **Rank contract** (shared with W2-16): rank = position among the `status: approved` entries of `content/tracks/<slug>.yaml`, from 1. Other statuses take no rank. A page shows the first 10 (`PUBLISHED_REFERENCE_TRACKS`). An approved track with no provider id has nothing to play, so it is skipped and does not take a rank; a repeated id keeps its first entry. All of this lives in `topReferenceTracks` (`src/core/reference-tracks.ts`).
  - **The game is not touched.** The top 10 is a view of the file, not a filter on the pool. `scripts/build-daily-games.all-approved.test.ts` runs the real `content/` and checks that the catalogue holds every approved track and that generated games use tracks no page lists.
  - **Audio budget.** The 10 `PlayButton`s use `prefetchWhenVisible={false}`: no `/api/previews` call happens until someone presses play, then the controller resolves that one track (D27). Islands hydrate on `client:load` (`client:idle` left the buttons dead for seconds on a busy CI runner, and a tap before hydration does nothing); one `MiniPlayer` per page shows the source and the Apple Music link for iTunes previews (D12). `client:visible` does not suit `MiniPlayer`, which renders nothing until a track is chosen and so has no box to observe.
  - **Accessible name** is `PlayButton`'s "Play preview: Title – Artist" (track and artist both in it, state in `aria-pressed`, icon swaps play for pause). The card's example wording "Play Track by Artist" was not followed to the letter because `PlayButton` is shared and outside this card's files.
  - **Preview key** (`dz:…|it:…`) is built in core (`previewKeyFor`), a four-line twin of `previewKey` in `src/lib/game/loader.ts`, because core may not import from `lib`. Change both together.
  - **JSON-LD:** an `ItemList` of `MusicRecording` (`name`, `byArtist` as a `MusicGroup` named with the display string, since the YAML has one free-text artist field) is added to the page's graph, and omitted when the list is empty.
- **Consequences:** subgenre pages are no longer 0 KB of JS: about 77 KB gzipped (React, the audio store and engine, the two islands), measured in `tests/e2e/reference-tracks.spec.ts`, against the 200 KB budget; no HeroUI. `/subgenres` and `/learn` stay at 0 KB. Reordering approved entries in the file reorders the page, which is what W2-16 builds. Amapiano and italo-balearic show an empty state until they have approved tracks (or are parked by W2-14).

## D35 — Analytics: first-party events to Analytics Engine, page views from the inline script, no device storage (28 Nov 2026)

- **Context:** W2-10. D9 chose Cloudflare Web Analytics for page views plus `/api/e` for funnel events. The custom domain does not exist until W2-12, and the card says not to hand-add Cloudflare's beacon script.
- **Decision:**
  - **Endpoint.** `POST /api/e` (SSR, the only new Worker route) writes one Analytics Engine data point per event (`EVENTS` → dataset `houser_events`). The policy lives in the pure `src/core/analytics-event.ts`: an allowlist of 6 event names, strict per-event props (unknown or extra props are a 400, numbers clamped, strings by pattern), body ≤ 1 KB, `text/plain` or JSON, same-origin by Origin (else Referer) host. Status codes beyond the card's 400: 403 cross-origin, 405 wrong method, 413 oversize, 415 content type. Without the binding (dev, preview, tests) the event is validated and dropped. The blobs/doubles layout is in `docs/analytics.md`.
  - **Page views come from the existing inline script**, not Cloudflare's beacon. It grows from 100 B to 188 B (far under the 1 KB cap `pwa.spec.ts` enforces) and does two jobs: register the worker (D31) and `sendBeacon` one `page_view` with `location.pathname`. Still no JS file on content pages. **Cost:** one Worker request per page view against the 100k/day free quota (budget in `docs/analytics.md`). The server drops a trailing slash so `/learn` and `/learn/` are one row. This amends **D31** (one inline script, now two jobs) and **D9** (Web Analytics is not wired by code; W2-12 may switch it on in the dashboard on the custom domain, and if page views outgrow the Worker quota the beacon can be removed).
  - **Game events** (`game_start`, `game_round`, `game_complete`) are sent from an effect in `DailyGame` that derives them from session state, so none fires twice. `track()` is fire-and-forget (`sendBeacon`, `fetch` with `keepalive` as fallback, every error swallowed). `compare_play` and `share_tap` are in the allowlist and schemas; W2-03 and W2-06 call `track()`.
  - **No device storage for analytics.** No cookie, no localStorage, no visitor id. Reading or writing the terminal's storage to recognise a returning visitor falls under ePrivacy art. 5(3) and needs consent unless strictly necessary, which analytics is not; a banner is out of scope (BRIEF §14). A beacon with no stored identifier, to a server that keeps no IP or user agent, stays on the cookieless side. This is our reading, not legal advice; Ruslan owns the call. D7 retention waits for W2-07's progress store (`TODO(W2-07)` in `src/lib/analytics.ts`).
- **Consequences:** the same-origin check stops other sites, not a scripted client that forges `Origin`; a flood could burn the free Worker quota, and the answer is a Cloudflare rate-limit rule in the dashboard, not code. Country and device class are all that is derived; anything finer needs a new ADR. **Not verified:** that rows arrive in Analytics Engine and that the saved SQL runs as written; Ruslan checks after the first deploy (`docs/analytics.md`).

## D36 — Curation v2: rank = order of approved entries, layout rule on every write, versioned writes, move keeps status (30 Nov 2026)

- **Context:** W2-16. The subgenre page (W2-15) publishes the top 10 approved tracks and the game uses all approved ones, so the order of `status: approved` entries in `content/tracks/<slug>.yaml` now matters. Ruslan also asked for a clearer "move to another subgenre". (Numbered D36.)
- **Decision:**
  - **Rank contract (shared with W2-15).** Rank = the position among the `approved` entries in the file; the first is #1. Ranks 1–10 are published ("Published on the page ↑ / Game only ↓" line after #10 in the UI), all approved tracks feed the game. No new field: the YAML order is the data.
  - **File layout rule.** Approved (rank order), then candidates, then rejected. `normalizeOrder` (`src/core/curate.ts`) is a stable partition, so it never changes the relative order inside a group. Every write applies it through the YAML Document (`normalizeDoc` in `yaml-edit.ts`; comments and blank lines belong to the entry and travel with it). Consequences, all by design: approving a candidate (or approving a rejected one, or adding with "Add & approve") puts it at the **end** of the approved block; un-approving drops it from the ranking and it lands first among the candidates; a rejected track sinks below the to-hear ones. `pnpm find-candidates` still appends new candidates at the end of the file; the next curation write moves them up above the rejected ones. Snapshots are returned in layout order, so the page shows the same order before and after the first write.
  - **One-off migration.** `scripts/normalize-tracks.ts` (`--check` to verify) applied the rule to the 15 out-of-order files in its own commit. It refuses to write if the approved order or the set of ids would change, and skips `_` files. Entries are byte-identical, only moved (insertions == deletions in the diff). Ruslan: run `pnpm tsx scripts/normalize-tracks.ts` again after merging if you curated on `main` in between (idempotent), or just curate: the first write normalizes anyway.
  - **Actions.** `reorder { toRank }` (1-based, clamped), `up`, `down`, `top`; only for approved tracks (409 otherwise). The answer carries `rank` / `fromRank` of the acted-on track, which the island turns into the live-region text ("Moved to #3: <title>"). Drag and drop is native HTML5 DnD from a handle (`⠿`), computed by the pure `dropRank`; keys are `Alt+↑/↓` and `Alt+Home`; a rank number field and ↑ ↓ Top buttons cover the rest. No new dependency. The divider is a dashed rule plus text inside the list (an `li`, so the list stays valid; `role="separator"` on an `li` is rejected by axe's list rule).
  - **Move to another subgenre (changes D29).** The entry keeps id, providers, notes, **status** and every other label. Its curator label for the source becomes a curator label for the target with the **same confidence** (0.9 if there was none; an existing target curator label wins and the source one is dropped). It is appended to the target and the layout rule puts it at the end of the approved block if it was approved. D29's "moves as a candidate, approving there is a separate decision" is replaced: Ruslan asked for moves that lose nothing. The answer says where it landed (`moved: { slug, name, status, rank }`) and the page shows "Moved to Deep House, #20" with a link. Order of writes stays: target first, then source, so a failure duplicates rather than loses.
  - **Concurrency.** Writes stay serialised on the server and queued on the page. Snapshots carry `version` (a hash of the file text; opaque, so a GitHub-commit store can use a blob sha). A write that sends a `version` different from the file's is refused with 409 and `code: 'stale'` ("reload the page, then repeat the change"), nothing is written, and the page offers a Reload button. Independently of that, `write()` re-reads the file right before the rename and refuses if it changed since the read, so an external edit is never overwritten even without a version. The earlier behaviour (D29: an external edit is silently picked up on the next action) is replaced by the refusal. `addTrack` accepts `version` too; `CurateAddTrack.tsx` is outside this card's files and does not send it yet (it still gets the re-read guard).
  - **`_` files** (parked subgenres, W2-14) are already skipped by the store's slug list, so they are not in the index, the move target list or the duplicate checks; tests pin it.
- **Consequences:** `CurateStore` gained `version` / `rank` / `moved` in its results and an optional `{ version }` on writes, nothing else; a hosted store implements the same interface. The `/dev/curate` routes and the API are still absent from the build (existing e2e). Fixtures in `tests/fixtures/curate` are now in layout order, plus a 12-approved `tech-house.yaml` and a `_parked-house.yaml`.

## D37 — Share: one OG pipeline at build, six score pages, a site-URL constant, `method` on `share_tap` (30 Nov 2026)

- **Context:** W2-06 (D10, PLAN C11, BRIEF §13). The game needs a result screen, a share text, a story image and link-preview cards, and W2-08 will reuse the card pipeline. (Numbered D37; renumber on merge if another open PR also claims it.)
- **Decision:**
  - **Pipeline.** `scripts/build-og.ts` renders with satori (element tree → SVG) and `@resvg/resvg-js` (SVG → PNG), both devDependencies, nothing reaches the client. `renderCard(template, data, size)` is the generic call; a template is a pure function `(data, size, brand) → element tree` in `scripts/og/` (written with a tiny `h()` helper, so no JSX transform), and W2-08 adds a template file plus entries in the `jobs` list. `prebuild` and `build:e2e` run it after `build-daily-games`; output goes to the gitignored `public/og/` (already excluded from the PWA precache, D31). It takes about 0.5 s for the 12 cards (about 1.3 s with the `tsx` start-up).
  - **Determinism.** satori turns text into paths and resvg is told not to load system fonts, so the bytes depend only on the input, the font files and the library versions (tested: the same call twice gives identical bytes). Bumping `satori` or `resvg` may change bytes, which is fine since the cards are build output.
  - **Brand and font.** Colours are read from `src/styles/tokens.css` (`--color-surface`, `accent` …) at build, so the re-skin pass reaches the cards, and a missing token fails the build. The font is **Inter 400/700/800 (OFL 1.1)** from `@fontsource/inter` (`.woff`; satori cannot read `.woff2`), read from `node_modules`: no network at build. The site itself still uses the system font stack; Inter is only for the cards, because satori needs a real font file.
  - **Cards.** One score template, two layouts: 1200×630 (left aligned) and 1080×1920 (9:16, centred). It shows the score as a number plus five pills and the line "Can you name the subgenre?"; no emoji (satori would need an emoji font fetched at build) and nothing about the player.
  - **Share pages.** `/daily/share/0…5` are static, JS-free and `noindex`; `og:image` is `og/daily-score-<n>.png`. `Seo.astro` gained `image`, `imageAlt`, `imageWidth`, `imageHeight` (defaults unchanged: without an image it still emits `twitter:card=summary`); `BaseLayout.astro` passes `image` and `imageAlt` through, one small change outside the card's file list.
  - **Site URL.** `SITE_URL = 'https://houser.ruslan-pirus.workers.dev'` in `src/lib/site-config.ts` (W2-06b; first `https://houser.party`, which does not exist yet and left previews without an image); `siteUrl()` returns `HOUSER_SITE_URL` when the build sets it (Node only). It feeds `og:image`, the share text and the card footer. `/daily` passes `siteUrl()` to the island as a prop (one line in `src/pages/daily/index.astro`, outside the card's list), so the client never reads the environment. Like `SHOW_DRAFTS` (D23), it is one constant that W2-12 flips when the custom domain launches. A build for another origin (a PR preview) sets `HOUSER_SITE_URL`.
  - **Share text.** `Houser Daily #<n> · <score>/5`, the squares, the share-page URL. #1 is `GAME_EPOCH` (2026-11-01, D28) and the number follows the device's local date (D8). Hints on a wrong answer still show 🟥. No names can leak: the function never receives a subgenre or track name. `navigator.share` gets `text` (two lines) and `url` separately, so apps that append the URL do not show it twice; the clipboard gets all three lines. A dismissed share sheet (`AbortError`) does nothing, sends nothing and does not fall back to a copy.
  - **Story image.** Fetched when the result screen appears, so the tap can call `navigator.share({ files })` inside the user gesture (Safari). Otherwise it downloads `houser-daily-<score>.png`.
  - **`share_tap` gets a `method`** (`web_share` | `clipboard` | `story`), which the card asks for but the D35 schema did not allow (extra props are a 400). It is stored in `blob3` (the difficulty column, empty for this event), so the data-point layout does not change; `docs/analytics.md` says so. `src/core/analytics-event.ts` is outside the card's list; the change is one optional field.
  - **Countdown.** One interval a minute, started only while the line is on screen and the tab is visible (`IntersectionObserver` + `visibilitychange`), cleared otherwise. A changed local date turns it into "A new game is ready".
- **Consequences:** W2-08 only writes templates. The Facebook, X and WhatsApp previews cannot be verified from CI. The cards ship as 12 PNGs of about 30–50 KB each in `dist/`, served as static assets (no Worker request). Progress is still not stored (W2-07): reloading the result screen replays the game. **W2-12: set `SITE_URL` to `https://houser.party` (with `SHOW_DRAFTS = false`) before the domain goes live**; until then shared links, `og:image` and the card footer say workers.dev.
- **Consequences:** W2-08 only writes templates. The Facebook, X and WhatsApp previews cannot be verified from CI. The cards ship as 12 PNGs of about 30–50 KB each in `dist/`, served as static assets (no Worker request). Progress is still not stored (W2-07): reloading the result screen replays the game.

## D38 — Compare pages: one transport over the global controller, cue buttons wired by delegation, fixture times for e2e (30 Nov 2026)

- **Context:** W2-03 (D15: an A/B toggle, not synced dual playback). Numbered D38 after D36; the coordinator renumbers on conflict.
- **Decision:**
  - **Player.** `ABPlayer` (one island) drives the existing controller; no second audio engine. First play calls `prefetch([A, B])` and then `play(first)`, so both previews go out in **one** `/api/previews` request, and `preload(other)` builds the second element while the first starts. A switch is `switchTo(other, { keepOffset: true })`: the kept element is seeked to the playhead of the one that was playing (the controller now reads `el.currentTime`, not the store, which only updates every ~250 ms) and the old one fades out as the new one fades in (`cut` where the browser cannot fade). Choosing a side while paused plays it. Sides are named A and B with the subgenre and track, and the active side has a filled tick disc, a heavier border and the words "Playing" / "Selected" (shape + text, not colour). Keys: `A` / `B` (new `sideKey` in `keys.ts`; ignored in text fields and with modifiers), Space and ←/→ are the controller's, plus Space starting side A before anything has been chosen. `aria-live` announces "Now playing A: Title – Artist". `compare_play` is sent from the first tap, once per page load (a module flag), with the comparison slug.
  - **Latency metric.** The island times each tap to the controller's `playing` state and exposes `data-switch-ms`, `data-switch-count` and `data-first-play-ms` on the player. e2e (Playwright, mocked audio) measured **4–17 ms per switch** on desktop and Pixel 7 emulation; the assertion is < 150 ms. This is a local, mocked-network number: it shows the app adds no delay once both previews are loaded, not what a phone on a mobile connection will see (the second element is fetched while the first one plays).
  - **Cues.** `Cues.astro` is static HTML. A cue with `at` is a `<button data-cue-at data-cue-side>` (text "Hear it (from ~0:10)"), and `ABPlayer` handles clicks on those with one delegated listener on `document`. So the cue list is 0 KB of JS by itself, and without the island the buttons would be dead (the page needs JS to play anyway). A `both` cue seeks on the selected side.
  - **Track pairs.** `track_a` / `track_b` = the first approved track of each subgenre (file order, D34/D36) whose preview resolved through the local `/api/previews`. All 20 first picks resolved, so none is a rank-2 substitute. A missing or unapproved `track_a` / `track_b` falls back to the top-ranked track at build time (`resolveComparisonTracks`), so a page never ships without a pair. The same track can appear in several pairs (the top deep house track is in three).
  - **Fixture times.** No real cue has `at` (D32), so the cue-seek e2e needs some. When the build sets `HOUSER_DEV_PAGES=1` (only the Playwright web server does), `src/pages/compare/_data.ts` gives the first A cue and the first B cue of `deep-house-vs-tech-house` `at: 10` and `at: 20`. A production build never sets the flag. The pure logic (`cueSeek`, `formatCueTime`) has its own unit tests.
  - **FAQ.** `FAQPage` = "How do you tell A from B?" (the summary) plus one question per body section whose heading maps to a natural question (how they differ, where they overlap, a quick test); answers are the section's visible text with Markdown stripped, as Google requires.
  - **Resolver fix (in `src/lib/audio`).** `resolver.flush()` sent every id in `waiters`, which keeps an id until its response arrives, so two `get()`s in the same tick, or a `get()` while another request was in flight, sent the same ids twice. Found by the "exactly one `/api/previews` request" e2e. The resolver now keeps an `unsent` set that each flush empties. Two unit tests pin it.
- **Consequences:** a compare page ships about 102 KB gz of JS (React, store, controller, island), measured in `tests/e2e/compare.spec.ts`; `/compare` ships none. The 10 pages and the index are `noindex` while any comparison is a draft (D23). OG images (W2-08), real `at` times (Ruslan, after listening) and sitemap/canonical (W2-11) are not part of this task.

## D39 — SEO basics: slash-form canonicals, a sitemap read from built HTML, one robots switch, an audit build for Lighthouse (30 Nov 2026)

- **Context:** W2-11. Until now `astro.config.mjs` had no `site`, so no page had a canonical and JSON-LD URLs were root-relative; titles used " | Houser" and ran past 60 characters; there was no sitemap, robots.txt, llms.txt, about, privacy or 404 page. Cloudflare serves `/learn/` and 307-redirects `/learn` (D31). (Numbered D39 after D38; the coordinator renumbers on conflict.)
- **Decision:**
  - **Slash form is canonical.** `canonicalPath()` / `canonicalUrl()` in `src/lib/seo.ts` give `/learn/`, no query or hash; file-like paths (`/robots.txt`) get no slash. `Seo.astro` builds `<link rel="canonical">` and `og:url` from `siteUrl()`; every JSON-LD builder uses the same helper, so JSON-LD URLs equal canonicals (`tests/e2e/seo.spec.ts` checks each one points at a built page). `site` is now set in `astro.config.mjs` from `siteUrl()`.
  - **`trailingSlash` stays `'ignore'`.** `'always'` matches Cloudflare, but Astro's dev server then answers 404 to every slashless link (header nav, `/dev/curate`, the curate e2e), and the card lets me edit only my own files. Pages are already built as `<path>/index.html`, which is what Cloudflare serves with a slash. Internal links in other files that still redirect once are listed in the PR.
  - **Titles** are `<head> · Houser`, at most 60 characters, applied centrally by `pageTitle()` in `Seo.astro` (idempotent; a title that already says "Houser" is kept). Subgenre and comparison titles try a richer wording first and fall back to shorter ones (`subgenrePageTitle`, `comparisonPageTitle`). **Descriptions** are 120–158 characters: `describe()` joins answer-first parts (summary, then cues) until the minimum and cuts at a word. The e2e scan fails on a duplicate title, a missing description or a content-page description outside 120–160.
  - **Sitemap = every built page that is not `noindex`.** `@astrojs/sitemap` runs with a `filter` that reads the built HTML and drops pages carrying `<meta name="robots" content="noindex">` (and `/dev/*`, which exist only in the e2e build). One source of truth: drafts, share pages, the offline page and the 404 are excluded because they say `noindex`, not because a second rule mirrors that. Today (all content draft) it lists `/`, `/daily/`, `/about/` and `/privacy/`; hub pages and content appear when `reviewed` content ships. A page whose HTML cannot be read is left out.
  - **robots.txt has one switch: the site URL.** `indexingAllowed()` (`site-config.ts`) is true only when `siteUrl()` is the custom domain host `houser.party` (`PRODUCTION_HOST`). On workers.dev, localhost or any other origin the file is `Disallow: /` with no sitemap line; on `houser.party` it allows `/`, disallows `/dev/` and `/api/`, and links `sitemap-index.xml`. W2-12 flips it by changing `SITE_URL` (with `SHOW_DRAFTS`); nothing else. Both outputs are unit-tested. Disallow-all stops crawling but cannot by itself remove a URL others link to; pages are not given a blanket `noindex` on workers.dev, because that would empty the sitemap and make this build untestable.
  - **`/llms.txt`** is generated at build from `reviewed` subgenres and comparisons only (summary's first sentence as the one-liner), plus links to the daily game, About and Privacy. While everything is draft it lists none of the content, as intended.
  - **About, Privacy, 404:** static, no JS file. The privacy page says what the code does today (no cookies or accounts; the first-party events of D35 with no ids; Cloudflare; Deezer/Apple previews load straight from their servers, D12) and assumes W2-07 keeps daily progress in `localStorage` only. It names no controller or contact: **Ruslan adds those** (`TODO(Ruslan)` in the page).
  - **Lighthouse CI** (`lighthouserc.json`, a `lighthouse` job in `ci.yml`): `lhci autorun`, default (mobile) preset, 3 runs on `/`, `/subgenres/deep-house/`, `/compare/deep-house-vs-tech-house/` and `/daily/`. Assertions: performance ≥ 90 (median run), accessibility ≥ 95 and SEO ≥ 95 (worst run), LCP < 2.5 s and CLS < 0.1 (median), script transfer < 200 KB (median). It serves `dist/client` with Lighthouse CI's own static server (gzip, like Cloudflare; `astro preview` sends bytes uncompressed, which would make a "KB gz" budget meaningless). Output is `filesystem` into `dist/lighthouse/` (gitignored with the build output) plus a workflow artifact and a step summary: **nothing goes to temporary-public-storage** (a third-party data flow, CLAUDE.md).
  - **The audit build.** Drafts are `noindex`, which fails Lighthouse's "page is not blocked from indexing". CI therefore builds with `HOUSER_SEO_AUDIT=1` and `HOUSER_SITE_URL=http://localhost`: `Seo.astro` then drops `noindex` on subgenre, compare and learn pages only (`isDraftContentPath`; share, offline and 404 keep theirs), and `indexingAllowed()` is true so robots.txt allows the site and canonicals match the origin. This build is never deployed; deploys do not set the flag.
- **Consequences:** `Seo.astro` and `BaseLayout.astro` now emit a canonical on every page (including `noindex` ones; `og:url` needs it). The Lighthouse job measures a build that differs from production in the two env values above and in `noindex` on draft content pages; it does not exercise the Worker (`/api/*`, redirects). The home page still carries the HeroUI probe island (`client:visible`), which loads only when Lighthouse's viewport triggers it, so its script number varies (0 to 103 KB gz) between runs; P-02 removes it. Lighthouse flags `link-in-text-block` (links inside prose are not distinguishable without colour) on subgenre and compare pages: accessibility is 96–97, above the 95 budget, but one or two more such links could drop it under; the fix is a style change outside this card.
