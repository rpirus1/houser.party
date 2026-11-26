# Houser — Phase 1 plan (architecture, tasks, session setup)

> Approved 26 Nov 2026. Source of truth for architecture and task scope; `docs/decisions.md` wins where they differ. Section numbers (C1…C15, §2c…) are referenced from task cards.

## Context

`D:\Code\Houser` is empty except `houser-kickoff.md` (the brief). We are building Phase 1 (Subgenre DNA MVP: subgenre pages, DNA visual, A/B compare pages, daily "Name this subgenre" game, guest progress, PWA). The data model must also support Phase 2 (Lineup Decoder). Constraints: D1–D5 are fixed, it should run on free tiers, and the Claude Code setup should be cheap on tokens and easy to oversee. No application code until this plan is approved.

---

## 1. Challenges to the brief

### Data & licensing (§7)

| #   | Risk in brief                                                                                                                                                                           | Recommendation                                                                                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **Deezer is a single point of failure for all audio.** Its developer FAQ only says previews are allowed. It doesn't settle commercial use or quiz/game use.                             | Put all preview access behind a `PreviewProvider` interface. W1-03 spike: Ruslan reads the current Deezer terms, and I draft an email to Deezer asking for written OK (game + future affiliate links). Optional fallback: the Apple iTunes Search API (free, no auth, stable 30s previews, requires an Apple Music badge or link). **Approved 26 Nov 2026** as the fallback provider (D12). |
| C2  | Discogs dump import in **Week 1** is the heaviest, riskiest job (the releases dump is many GB of XML). Phase 1 doesn't need it: key artists and labels on 17 pages are curated by hand. | **Move `discogs-import` to Week 3** (Phase 2 artist DNA). Phase 1 uses hand-curated `discogs_styles` mapping and anchor artists/labels in front-matter.                                                                                                                                                                                                                                     |
| C3  | MusicBrainz is in the Phase 1 pipeline only for ISRC.                                                                                                                                   | Drop it from Phase 1. Deezer supports `track/isrc:<ISRC>` lookup directly. Revisit for Phase 2 alias resolution (CC0 core data only).                                                                                                                                                                                                                                                       |
| C4  | Cue timestamps ("0:12 hand drums") refer to the **Deezer-chosen 30s segment**, which can change.                                                                                        | Store `preview_duration` and a checksum per track. A weekly CI job re-checks previews and flags drift. Cue copy is phrased loosely ("from ~0:10").                                                                                                                                                                                                                                          |
| C5  | Audio fades on iOS: `audio.volume` is ignored on iOS Safari. Web Audio fades need CORS headers on Deezer's CDN (unknown).                                                               | Test this in the W1-03 spike. If there's no CORS, fade on desktop and Android only and cut cleanly on iOS. No audio proxying (that counts as rehosting and costs Worker requests).                                                                                                                                                                                                          |
| C6  | Essentia `discogs-effnet` models are CC BY-NC-SA.                                                                                                                                       | Offline label validation only, never shipped. Defer to Phase 3.                                                                                                                                                                                                                                                                                                                             |
| C7  | Ground truth: "wrong answers destroy trust".                                                                                                                                            | A track is game-eligible only if a curator label has confidence ≥ 0.8 **and** the subgenre has no conflicting curator label. Discogs style disagreement flags it for review.                                                                                                                                                                                                                |

### Stack on Cloudflare (§11)

| #   | Risk in brief                                                                                                                                                                                                     | Recommendation                                                                                                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C8  | **Next.js via OpenNext on the Workers Free plan** is capped at a 3 MiB compressed Worker with 10 ms CPU per request. Next bundles regularly hit that, and every SSR page costs a request from the 100k/day quota. | **Astro** (static-first) + React islands. Static assets on Workers are free and unlimited. Only `/api/*` runs as Worker code. See open point 2.                                                                                                                                              |
| C9  | `daily_game` table + Cron Trigger to precompute games.                                                                                                                                                            | Generate games **at build time** into static JSON (60 days ahead). A weekly scheduled GitHub Action rebuilds and redeploys. No cron, no DB, nothing to fail at midnight. Answers sit in the client JSON (as with Wordle), which is acceptable for an MVP.                                    |
| C10 | Curation UI as an admin route on prod means building auth now.                                                                                                                                                    | **Dev-only local page** (`/dev/curate`, excluded from the prod build) that writes to `content/tracks/*.yaml`. Git history becomes the curation audit trail. No attack surface.                                                                                                               |
| C11 | `next/og` runtime OG images (heavy WASM inside the 3 MiB limit).                                                                                                                                                  | **Build-time OG** with satori + resvg in Node. Game share: 6 static share pages (`/daily/share/0…5`) with score OG images, not a page per result.                                                                                                                                            |
| C12 | Plausible costs money; self-hosted Umami needs a server and a DB.                                                                                                                                                 | Cloudflare Web Analytics (pageviews) + a tiny `/api/e` endpoint writing funnel events to **Workers Analytics Engine** (free: 100k events/day). Cookieless, no new third party, $0.                                                                                                           |
| C13 | Serwist is Next-oriented.                                                                                                                                                                                         | `@vite-pwa/astro` (Workbox): shell + static assets cached, audio excluded.                                                                                                                                                                                                                   |
| C14 | HeroUI is React. In Astro it works only inside islands and may exceed the 50 KB/island rule.                                                                                                                      | Static content uses Astro components styled from the same Tailwind tokens. HeroUI only inside interactive islands (game, player, practice filters). Measured in W1-04. If an island exceeds 50 KB gz, I ask you before adding it. Motion only in the game island; CSS transitions elsewhere. |
| C15 | Preview URL resolution = 1 Worker request per play.                                                                                                                                                               | Batch endpoint `/api/previews?ids=…` (1 request per game or compare page) + Cache API (~10 min). That gives roughly 10k+ engaged users/day on the free tier.                                                                                                                                 |

### Product (smaller)

- **"Synced play controls" for two different tracks** doesn't mean much. Use an **A/B toggle** instead: one transport, switching between A and B at the same offset (like a studio A/B).
- **Taste DNA from game accuracy is a category error**: being good at spotting afro house ≠ liking it. Split it into **Taste DNA** (likes, "I'd go to this night") and an **Ear profile** (accuracy per subgenre). The match score in Phase 2 uses taste; the explanation can cite the ear profile.
- **Curation load on you**: about 17×10 tracks (5–6 h) + reviewing 27 texts (about 6 h). Start curation in Week 1, not Week 2.
- **.party reputation**: the web/SEO impact is neutral, but the TLD has a spam history that can hurt **email** deliverability (Phase 3 magic links). Send mail later from a subdomain with SPF/DKIM/DMARC set up.

## 2. Recommendations for the "Still open" points

1. **houser.party**: commit. Buy it in **Week 1** (Cloudflare Registrar, at cost; check the _renewal_ price). It's cheap, removes the squatting risk and lets Search Console start earlier. Don't hold a reserve domain unless a matching .com/.app costs under €15/yr.
2. **Astro, not Next/OpenNext.** Reasons: free-plan Worker size and CPU limits (C8), free static assets, JS < 200 KB on content pages comes easily, a content-collections + zod model fits `content/*.md`, and Cloudflare acquired Astro in Jan 2026 (first-class adapter, workerd dev server). Trade-off: less "Next.js" signal for the portfolio. Note it in the case study as a deliberate cost and performance call.
3. **Cloudflare D1, not Supabase.** Phase 1 needs **no runtime DB at all** (content and games are static). For Phase 2: D1 free tier (5 GB, 5M rows read/day, 100k writes/day, enforced since 1 Sep 2026) is plenty, and there's no external hop or Hyperdrive. Supabase free pauses after 7 days idle. Decoder fuzzy matching runs **in the Worker** over a prebuilt normalized-name and trigram index (a few thousand house artists, under 1 MB, fully Vitest-testable), with D1 doing exact alias lookups. Create the database with an EU location or jurisdiction (verify the option at creation). Phase 3 auth: re-decide then (likely Better Auth on D1 + Resend free tier).

## 5. Tech stack (free-tier first)

| Layer          | Choice                                                                                                      | Cost                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Framework      | Astro (latest stable) + TypeScript strict + React islands                                                   | $0                                     |
| Hosting        | Cloudflare Workers + static assets (`@astrojs/cloudflare`), workers.dev preview URLs                        | $0 (100k dynamic req/day; static free) |
| UI             | Tailwind v4 tokens in `src/styles/tokens.css`; HeroUI in islands; Lucide (tree-shaken); Motion in game only | $0                                     |
| Charts         | Custom SVG DNA radar/bars                                                                                   | $0                                     |
| Content        | Markdown/YAML in `content/`, Astro content collections + zod                                                | $0                                     |
| Data (P2)      | D1 (SQLite) + KV cache                                                                                      | $0                                     |
| Audio          | Deezer API via `/api/previews` + Cache API; global audio store (nanostores); Media Session                  | $0                                     |
| OG images      | satori + resvg at build                                                                                     | $0                                     |
| PWA            | @vite-pwa/astro                                                                                             | $0                                     |
| Analytics      | CF Web Analytics + Workers Analytics Engine                                                                 | $0                                     |
| Tests/CI       | Vitest, Playwright, Lighthouse CI on GitHub Actions                                                         | $0 (private repo: 2,000 min/mo)        |
| LLM drafting   | **Claude Code sessions**, not an API script                                                                 | $0 extra (no API key)                  |
| Recurring cost | domain only                                                                                                 | ~€? /yr, check renewal                 |

## 2b. Repo structure

```
houser/
├─ CLAUDE.md                  # ≤100 lines: stack, commands, conventions, pointers
├─ .claude/
│  ├─ settings.json           # permission allowlist (pnpm, git read, wrangler dev)
│  ├─ skills/task/            # /task W1-06 → standard workflow (branch→build→test→changelog→PR)
│  ├─ skills/draft-subgenre/  # content drafting rules + template
│  └─ agents/                 # qa (haiku: runs tests/Lighthouse, summarizes), content-reviewer (sonnet)
├─ docs/
│  ├─ BRIEF.md  decisions.md  changelog.md
│  ├─ roadmap.md              # THE overview: task table w/ status, owner, session, PR
│  └─ tasks/W1-01.md …        # one short task card per task (scope, files, AC)
├─ content/
│  ├─ CLAUDE.md               # voice, fact-checking, answer-first rules (loaded only here)
│  ├─ subgenres/<slug>.md     # front-matter: dna, bpm, era, cues, relations, anchors, discogs_styles, status
│  ├─ comparisons/<a>-vs-<b>.md
│  └─ tracks/<slug>.yaml      # candidates + approved, deezer_id, bpm, confidence, status
├─ src/
│  ├─ core/                   # pure TS, no I/O: dna.ts tempo.ts match.ts game.ts seed.ts names.ts + *.test.ts
│  ├─ content.config.ts       # zod schemas
│  ├─ lib/                    # deezer.ts preview-provider.ts analytics.ts seo.ts progress-store.ts
│  ├─ components/             # *.astro (static) — DnaChart, TrackCard, Breadcrumbs…
│  ├─ islands/                # *.tsx — AudioController, PlayButton, ABPlayer, DailyGame, Practice, MyProgress
│  ├─ layouts/  styles/tokens.css
│  └─ pages/                  # index, learn, subgenres/[slug], compare/[pair], daily, daily/share/[n],
│                             # practice, me, about, 404, llms.txt.ts, api/previews.ts, api/e.ts, dev/curate (dev only)
├─ scripts/                   # see §2d
├─ migrations/0001_init.sql
├─ tests/e2e/                 # Playwright
├─ public/                    # icons; generated: daily/*.json, og/*.png (gitignored)
├─ wrangler.jsonc  astro.config.mjs  package.json  .env.example
└─ .github/workflows/  ci.yml  deploy.yml  weekly-refresh.yml
```

Single package, no monorepo: `src/core` is imported by both the app and `scripts/` (run with `tsx`).

## 2c. DB schema — `migrations/0001_init.sql` (D1/SQLite, Phase 1+2)

Rule: `content/` is the source of truth for reviewed text. The DB mirrors only what Phase 2 queries at runtime. Phase 3 tables (`profile`, `vote`, auth) go in a later migration.

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE subgenre (
  id TEXT PRIMARY KEY,                         -- slug, e.g. 'afro-house'
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES subgenre(id),
  family TEXT NOT NULL CHECK (family IN ('house','neighbour')),
  bpm_min INTEGER NOT NULL, bpm_max INTEGER NOT NULL,
  era TEXT,
  dna TEXT NOT NULL CHECK (json_valid(dna)),   -- {tempo,groove,percussion,melody,vocals,energy} 0–10
  discogs_styles TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(discogs_styles)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subgenre_relation (
  a_id TEXT NOT NULL REFERENCES subgenre(id),
  b_id TEXT NOT NULL REFERENCES subgenre(id),
  type TEXT NOT NULL CHECK (type IN ('related','often_confused','evolved_from')),
  PRIMARY KEY (a_id, b_id, type),
  CHECK (type = 'evolved_from' OR a_id < b_id)  -- symmetric types stored once
);

CREATE TABLE label (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  discogs_id INTEGER UNIQUE,
  subgenre_mix TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(subgenre_mix))
);

CREATE TABLE artist (
  id TEXT PRIMARY KEY,                         -- slug
  name TEXT NOT NULL, name_norm TEXT NOT NULL,
  country TEXT,
  discogs_id INTEGER UNIQUE, mbid TEXT UNIQUE, deezer_id INTEGER UNIQUE,
  dna TEXT CHECK (dna IS NULL OR json_valid(dna)),
  subgenre_mix TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(subgenre_mix)),
  house_release_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX artist_name_norm ON artist(name_norm);

CREATE TABLE artist_alias (
  artist_id TEXT NOT NULL REFERENCES artist(id) ON DELETE CASCADE,
  alias TEXT NOT NULL, alias_norm TEXT NOT NULL,
  PRIMARY KEY (artist_id, alias_norm)
);
CREATE INDEX artist_alias_norm ON artist_alias(alias_norm);

CREATE TABLE artist_style (                    -- raw Discogs aggregation, explains subgenre_mix
  artist_id TEXT NOT NULL REFERENCES artist(id) ON DELETE CASCADE,
  subgenre_id TEXT NOT NULL REFERENCES subgenre(id),
  release_count INTEGER NOT NULL, share REAL NOT NULL CHECK (share BETWEEN 0 AND 1),
  PRIMARY KEY (artist_id, subgenre_id)
);

CREATE TABLE track (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist_id TEXT REFERENCES artist(id),
  artist_display TEXT NOT NULL,                -- as credited ("A & B feat. C")
  label_id TEXT REFERENCES label(id),
  year INTEGER, isrc TEXT,
  deezer_id INTEGER UNIQUE,
  bpm REAL, preview_duration REAL, preview_checked_at TEXT,
  discogs_release_id INTEGER,
  dna TEXT CHECK (dna IS NULL OR json_valid(dna)),
  buy_url TEXT,
  status TEXT NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','approved','rejected'))
);
CREATE INDEX track_artist ON track(artist_id);

CREATE TABLE track_subgenre (
  track_id TEXT NOT NULL REFERENCES track(id) ON DELETE CASCADE,
  subgenre_id TEXT NOT NULL REFERENCES subgenre(id),
  confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  source TEXT NOT NULL CHECK (source IN ('discogs','curator','community','model')),
  PRIMARY KEY (track_id, subgenre_id, source)
);
CREATE INDEX track_subgenre_by_sub ON track_subgenre(subgenre_id, confidence);

CREATE TABLE comparison (
  id TEXT PRIMARY KEY,                         -- 'afro-house-vs-organic-house'
  subgenre_a TEXT NOT NULL REFERENCES subgenre(id),
  subgenre_b TEXT NOT NULL REFERENCES subgenre(id),
  track_a TEXT REFERENCES track(id), track_b TEXT REFERENCES track(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed'))
);

CREATE TABLE lineup_decode (                   -- Phase 2
  id TEXT PRIMARY KEY,
  public_slug TEXT NOT NULL UNIQUE,
  event_name TEXT, city TEXT, event_date TEXT, ticket_url TEXT,
  raw_input TEXT NOT NULL,
  dna TEXT NOT NULL CHECK (json_valid(dna)),
  subgenre_mix TEXT NOT NULL CHECK (json_valid(subgenre_mix)),
  indexable INTEGER NOT NULL DEFAULT 0,        -- noindex until enough content
  owner_id TEXT,                               -- Phase 3
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE lineup_decode_artist (
  decode_id TEXT NOT NULL REFERENCES lineup_decode(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,                   -- order in lineup (headliner weighting)
  input_name TEXT NOT NULL,
  artist_id TEXT REFERENCES artist(id),        -- NULL = unresolved
  match_confidence REAL,
  PRIMARY KEY (decode_id, position)
);
```

Brief deviations: no `daily_game` table (static JSON, C9). `uuid[]` becomes a join table. `jsonb` becomes JSON TEXT with `json_valid` checks. Descriptions and cues stay in Markdown.

## 2d. Scripts (§10, revised)

| Script              | Phase  | What                                                                                                                                                    | Runs              |
| ------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `validate-content`  | 1      | zod + graph checks: DNA 0–10, relations reference real slugs, every subgenre has ≥2 `often_confused`, only `reviewed` content gets published            | CI                |
| `find-candidates`   | 1      | per subgenre: Deezer search by anchor artists and labels → candidates with preview + BPM → `content/tracks/<slug>.yaml`                                 | manual            |
| `resolve-deezer`    | 1      | refresh `deezer_id`, BPM, preview availability and duration for approved tracks; flag dead or changed previews                                          | weekly CI         |
| `build-daily-games` | 1      | deterministic (seeded) 60 days ahead: difficulty ramp, `often_confused` distractors, subgenre balance, no repeat within 14 days → `public/daily/*.json` | build             |
| `build-og`          | 1      | satori → PNG for subgenre, compare, daily-share pages                                                                                                   | build             |
| draft content       | 1      | **Claude Code skill `/draft-subgenre`**, not a script (no API key)                                                                                      | session           |
| `discogs-import`    | 2 (W3) | stream-parse releases dump (SAX), filter Electronic + mapped styles → artist/label style counts CSV                                                     | local, once/month |
| `sync-db`           | 2      | content + tracks + Discogs CSV → D1 (idempotent upserts)                                                                                                | manual/CI         |
| `build-name-index`  | 2      | artists + aliases → compact fuzzy index for the Decoder Worker                                                                                          | build             |

## 3. Week 1 & Week 2 tasks (each ≤ ½ day)

Owner: **CC** = Claude Code session, **R** = Ruslan. Each CC task = one task card, one branch, one PR.

### Week 1

| ID    | Task                                                                                                                                                                                          | Owner                   | Acceptance criteria                                                                                                                             | Deps             |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| W1-01 | Bootstrap: git, pnpm, Astro + TS strict, Tailwind v4, ESLint/Prettier, Vitest, Playwright; `docs/` (BRIEF, decisions D1–D5 + new ADRs, changelog, roadmap, task cards), CLAUDE.md, `.claude/` | CC (coordinator)        | `pnpm dev/check/test/build` green; ADRs D6–D9 (Astro, D1, analytics, static games) written                                                      | —                |
| W1-02 | Cloudflare deploy + CI: `wrangler.jsonc`, GH Actions (typecheck, lint, test, build, deploy on main; preview URL per PR)                                                                       | CC                      | Hello page live on workers.dev; PR shows a preview URL; no secrets in repo                                                                      | W1-01, R: tokens |
| W1-03 | Spike: Deezer preview flow + iOS audio + terms check; `/api/previews` batch route with Cache API                                                                                              | CC + R                  | Route returns playable URLs for 5 IDs in 1 request; iOS/Android/desktop results and CORS finding recorded in decisions.md; Deezer email drafted | W1-02            |
| W1-04 | Design tokens + base layout (header, footer with Discogs/Deezer attribution, type scale, dark theme), HeroUI in one test island, bundle measured                                              | CC                      | Tokens in one file; static page ships 0 KB JS; island size reported (ask if >50 KB)                                                             | W1-01            |
| W1-05 | Content schemas (content collections + zod) + `validate-content`                                                                                                                              | CC                      | Bad DNA or a dangling relation fails CI; draft content hidden from prod build                                                                   | W1-01            |
| W1-06 | `src/core` DNA math, test-first: tempo mapping, track DNA, cosine + mix overlap, taste DNA and ear profile updates                                                                            | CC (Opus)               | Vitest ≥ 90% line coverage on `core/`; edge cases (BPM 0, missing data) handled                                                                 | W1-01            |
| W1-07 | DNA visual: SVG radar + bar view, 2-series overlay, text/table equivalent, pattern + colour (not colour alone)                                                                                | CC                      | Renders without JS; screen-reader text lists all 6 values; same component works at 3 sizes                                                      | W1-04, W1-06     |
| W1-08 | Draft 17 subgenre files (`status: draft`): answer-first paragraph, BPM, era, 3–5 cues, DNA seeds, relations, 3–5 anchor artists/labels, Discogs style mapping, sources                        | CC (Sonnet) → R reviews | 17 files pass validation; relation graph symmetric; R signs off on DNA seeds and anchors                                                        | W1-05            |
| W1-09 | Subgenre page template + `/subgenres` index + `/learn` hub, JSON-LD (DefinedTerm/Set, FAQPage, Breadcrumb)                                                                                    | CC                      | 17 SSG pages; Rich Results test valid; related/confused-with links resolve                                                                      | W1-07, W1-08     |
| W1-10 | `find-candidates` script (rate-limited ≤ 50 req/5 s, cached)                                                                                                                                  | CC                      | ≥ 20 candidates per subgenre with preview + BPM written to YAML                                                                                 | W1-03, W1-08     |
| W1-11 | Global audio controller island: one-at-a-time, fade (where supported), scrub, Space/←/→ keys, Media Session                                                                                   | CC                      | Starting a second track stops the first, across islands; keyboard-only works; Playwright test                                                   | W1-03, W1-04     |
| W1-12 | Dev-only curation page `/dev/curate`: per subgenre list, play, approve/reject, confidence, writes YAML                                                                                        | CC                      | R curates 20 tracks in < 10 min; route absent from prod build (test)                                                                            | W1-10, W1-11     |
| W1-13 | D1: create DB (EU), apply `0001_init.sql` locally + remote                                                                                                                                    | CC                      | `wrangler d1 migrations apply` clean on both; not used at runtime yet                                                                           | W1-02            |
| W1-R  | Curation round 1 (≥ 5 tracks/subgenre), review DNA seeds, buy houser.party                                                                                                                    | R                       | Recorded in YAML via PRs; domain on CF account                                                                                                  | W1-12            |

### Week 2

| ID    | Task                                                                                                                                                                   | Owner             | Acceptance criteria                                                                                                         | Deps                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| W2-01 | Content review pass: 17 subgenres flipped to `reviewed`; curation to 8–10 tracks/subgenre                                                                              | R (CC fixes)      | ≥ 136 approved tracks; all 17 `reviewed`                                                                                    | W1-R                      |
| W2-02 | 10 comparison drafts (pairs proposed by CC, approved by R) with cues relative to the preview                                                                           | CC (Sonnet) → R   | 10 files validate; each pair is `often_confused` or `related`                                                               | W1-08                     |
| W2-03 | Compare page: A/B toggle player at the same offset, DNA overlay, clickable timestamped cues, FAQ JSON-LD                                                               | CC                | 10 SSG pages; A↔B switch < 150 ms; keyboard `A`/`B`                                                                         | W1-11, W2-02              |
| W2-04 | `core/game.ts` generator + `build-daily-games`, property tests                                                                                                         | CC (Opus)         | Same date gives the same game; rounds 1–2 distinct, 4–5 confused; no track repeat within 14 days; only eligible tracks (C7) | W1-06, W2-01 (partial ok) |
| W2-05 | Daily game UI: play → optional hint → 4 options → reveal (DNA overlay pick vs answer, compare link)                                                                    | CC                | Playwright: full 5-round flow, keyboard-only; local-date day boundary                                                       | W2-04, W1-11, W1-07       |
| W2-06 | Result screen + Wordle-style share text + Web Share/clipboard; `/daily/share/0…5` with OG images (`build-og`)                                                          | CC                | Share text matches spec; OG passes the Facebook/X validators; 9:16 story card variant                                       | W2-05                     |
| W2-07 | Guest progress: versioned localStorage store (streak, ear profile, likes → taste DNA), `/me` page, practice mode with pair filter                                      | CC                | Survives reload; schema migration test; practice filter works                                                               | W2-05, W1-06              |
| W2-08 | OG images for subgenre + compare pages                                                                                                                                 | CC                | Every public page has a unique og:image                                                                                     | W2-06                     |
| W2-09 | PWA: manifest, icons, service worker (shell + static, no audio), offline page                                                                                          | CC                | Installable on Android/desktop; offline shows shell; Lighthouse PWA checks pass                                             | W1-04                     |
| W2-10 | Analytics: CF Web Analytics + `/api/e` → Analytics Engine (events: compare_play, game_round, game_complete, share_tap, first_visit) + saved SQL funnel queries in docs | CC                | Activation/share/D7 queries return data from preview deploy; no cookies set                                                 | W1-02                     |
| W2-11 | SEO: titles/descriptions, canonical, sitemap, robots, `/llms.txt`, breadcrumbs, about/attribution/privacy page, 404; Lighthouse CI budgets                             | CC                | Lighthouse mobile perf ≥ 90, LCP < 2.5 s, CLS < 0.1, JS < 200 KB on content pages; CI fails on regression                   | W1-09, W2-03              |
| W2-12 | Custom domain + Search Console verification + sitemap submit                                                                                                           | R + CC            | houser.party serves prod over HTTPS; sitemap accepted                                                                       | W2-11                     |
| W2-13 | Launch QA (real iPhone + Android), launch checklist, changelog, tag `v0.1.0`                                                                                           | CC (qa agent) + R | Checklist green; go/no-go by R                                                                                              | all                       |

## 4. What I need from you, and when

| When                | What                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Before W1-01**    | ✅ Plan + §2 decisions approved (Astro, D1, Analytics Engine, static games). ✅ Private GitHub repo `houser.party` created. ✅ iTunes Search API approved as preview fallback (C1), so it's added to §7 sources and the footer attribution. Still to check: `gh auth login` done locally, Node 22 LTS + pnpm installed (W1-01 verifies both). |
| **W1-02**           | `wrangler login` locally. Create a Cloudflare API token (Workers Scripts:Edit, D1:Edit, Account Analytics:Read) and add it plus your account ID as GitHub secrets **yourself**. I never handle tokens.                                                                                                                                        |
| **W1-03**           | Read Deezer's current developer terms. Decide whether to send my drafted email to Deezer.                                                                                                                                                                                                                                                     |
| **W1-08 (≈ day 3)** | ~2 h: correct DNA seed values, anchor artists/labels, and `often_confused` pairs for the 17 styles.                                                                                                                                                                                                                                           |
| **End W1**          | ~3 h: curation round 1 in `/dev/curate`. Buy houser.party.                                                                                                                                                                                                                                                                                    |
| **W2 start**        | ~6 h across the week: review 17 + 10 texts, curate up to 8–10 tracks/subgenre. Approve the 10 comparison pairs. Create a Google Search Console account. Optional: brand colour or wordmark preference (otherwise a placeholder).                                                                                                              |
| **W2 end**          | Go/no-go for v0.1.                                                                                                                                                                                                                                                                                                                            |
| **W3 (Phase 2)**    | Discogs account + personal token; ~20 GB free disk for the dump.                                                                                                                                                                                                                                                                              |
| **Not needed**      | Supabase, Spotify, Plausible, Last.fm, any paid plan, an LLM API key.                                                                                                                                                                                                                                                                         |

## 6. Claude Code project structure & sessions

**Principles:** state lives in the repo, not in chat. Every session starts small (CLAUDE.md + one task card), ends with a PR, and is then archived.

- **CLAUDE.md (root, ≤ 100 lines)**: commands, conventions (conventional commits, ADR rule, the 50 KB rule, rate limits), folder map, and "read `docs/BRIEF.md §N` only when the task card says so". The brief is **not** auto-loaded.
- **Nested `content/CLAUDE.md`**: writing and fact rules. It loads only when content files are touched.
- **`docs/roadmap.md`** is your single overview: one row per task (ID, status, owner, session link, PR). The coordinator updates it after every merge. `docs/tasks/<ID>.md` cards hold about 20 lines each: goal, files allowed to touch, AC, brief § refs.
- **`/task <ID>` skill** encodes the standard loop (branch → implement → tests → `pnpm check` → changelog → PR → wrap-up). It saves restating the workflow in each session.
- **Subagents**: `qa` (Haiku: runs Playwright/Lighthouse, returns a 10-line summary so logs never fill the main context) and `content-reviewer` (Sonnet: checks facts, tone, answer-first).
- **Memory**: auto-memory only for _your_ preferences and working style. Project facts go in `decisions.md`, which is versioned and visible to all sessions.
- **Sidebar groups**: "Houser · Coordinator", "Houser · Week 1", "Houser · Week 2". Sessions are named by task ID ("W1-06 core DNA math").

**Coordinator (this session)**: owns the plan, roadmap, task cards, ADRs and PR review (`/code-review` at low/medium). It does W1-01 itself, because that's mostly writing the docs and cards this session already knows. It writes no feature code afterwards, to keep its context lean. You approve merges.

**Session waves** (fresh context, own git worktree, at most 3 in parallel so review doesn't become your bottleneck; lanes never share files):

| Wave | Sessions (model)                                                                                  | Files                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 0    | Coordinator: W1-01 → then W1-02 session (Sonnet)                                                  | all / config                                                                                       |
| 1    | W1-06 core (Opus) · W1-03→W1-11 audio (Sonnet) · W1-05→W1-08 content (Sonnet)                     | `src/core` · `src/lib/deezer`, `islands/Audio*`, `pages/api` · `content/`, `content.config.ts`     |
| 2    | W1-04→W1-07 design + DNA (Sonnet) · W1-10→W1-12 candidates + curation (Sonnet) · W1-13 D1 (Haiku) | `styles`, `components` · `scripts`, `pages/dev` · `migrations`                                     |
| 3    | W1-09 pages (Sonnet) · W2-02 comparisons (Sonnet) · W2-04 game engine (Opus)                      | `pages/subgenres`, `learn` · `content/comparisons` · `src/core/game*`, `scripts/build-daily-games` |
| 4    | W2-03 compare page · W2-05→W2-06 game UI + share · W2-09 PWA                                      | per page/island                                                                                    |
| 5    | W2-07 progress · W2-08+W2-11 SEO/OG · W2-10 analytics                                             | …                                                                                                  |
| 6    | W2-13 launch QA (qa agent)                                                                        | —                                                                                                  |

Opus goes only where logic must be right (DNA math, game generator). Sonnet does UI, scripts and content. Haiku does mechanical or read-only jobs.

## Verification

- Every PR: CI runs typecheck, lint, Vitest (`src/core` ≥ 90%), `validate-content`, build, and Playwright on the preview deploy.
- Weekly scheduled CI: `resolve-deezer` (dead or changed previews), rebuild of 60 days of games, redeploy.
- Before v0.1: Lighthouse CI budgets green; manual run on a real iPhone (Safari, plus installed PWA) and Android Chrome. Play a full daily game, an A/B compare and practice mode; share to WhatsApp/Instagram and check the OG image; check that offline mode shows the shell.
- Free-tier check: Cloudflare dashboard shows dynamic requests ≪ 100k/day and Analytics Engine ≪ 100k points/day during the launch week.
