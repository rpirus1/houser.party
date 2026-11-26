> **Note (26 Nov 2026):** original kickoff brief, kept unchanged for the case study. Where it conflicts with `docs/decisions.md` or `docs/PLAN.md`, those win (e.g. Astro instead of Next.js, D1 instead of Supabase).

# Houser — Claude Code kickoff brief

> Product: **Houser** · domain candidate: **houser.party** (available, not yet purchased). Owner: Ruslan (Product Owner). Builder: Claude Code.
> Status: idea validated in research (Nov 2026), key decisions made (see §17), ready for architecture + MVP build.
> How to use this file: put it in the repo root as `docs/BRIEF.md`, then start Claude Code in **plan mode** with the first prompt at the bottom.

---

## 1. One-liner

**Learn to hear the difference between house subgenres — then know which night out is for you.**

A PWA that teaches house music subgenres by ear (side-by-side listening, a visual "sound DNA", a daily shareable game) and applies that knowledge to real events through a **Lineup Decoder**: paste a lineup, see what the night will sound like and whether it matches your taste.

## 2. Problem

- House has fragmented into dozens of subgenres (deep, tech, afro, organic, melodic, progressive, minimal, lo-fi, jackin', etc.). Fans who go out occasionally can't name or tell them apart, and can't remember the DJs.
- Existing resources are **text blogs** (LANDR, EDMProd, Native Instruments), **dated** (Ishkur's Guide v3, 2019; Every Noise at Once frozen since Dec 2023), **generic across all music** (Melodigging), or **producer-focused** (Audiotool Genre Lexicon). The only house-style ear-training quiz (dancemusic.wtf, 2018) is abandoned.
- Streaming algorithms keep users in their bubble; nothing explains *why* two tracks feel different.
- Festival/party apps let you preview a lineup's top tracks, but none tell you **what kind of night it will be** sound-wise.

## 3. Target user

- 20–40, English-speaking, global. Enjoys house/EDM, goes out occasionally (not a lifestyle raver, not a DJ).
- Jobs to be done:
  1. "When I hear a track I love, help me know what it is so I can find more like it."
  2. "When I see a party lineup full of names I don't know, help me decide if it's worth a ticket."
  3. "Help me sound like I know what I'm talking about with friends who are deeper into the scene."

## 4. Positioning

| | Houser | Ishkur / Every Noise | Genre blogs | Festival apps |
|---|---|---|---|---|
| Focus | House only, deep | All electronic / all music | Single articles | Schedules |
| Learn by ear (A/B, game) | ✅ | ❌ | ❌ | ❌ |
| Fresh / maintained | ✅ | ❌ | partly | ✅ |
| Mobile-first PWA | ✅ | ❌ | ✅ | ✅ |
| Links knowledge → nights out | ✅ (Decoder) | ❌ | ❌ | partly |

## 5. Product goals & success metrics

**Ruslan's goals:** portfolio case study (consumer product, live-events adjacent — TicketSwap relevance), fun, sharper product building + product marketing.

| Metric | Definition | MVP target (first 8 weeks after launch) |
|---|---|---|
| North Star | Weekly "ear moments" = completed A/B comparisons + game rounds | Growing week over week |
| Activation | % new visitors who complete 1 comparison or 1 game | ≥ 30% |
| Share rate | % game completions that tap Share | ≥ 10% |
| Return | D7 return of game players | ≥ 15% |
| SEO/GEO | Indexed pages; impressions in Search Console; mentions in AI answers | 50+ indexed pages, first impressions |
| Decoder (phase 2) | Lineups decoded / week; decode → "match" view rate | Baseline |

Keep a **decision log** (`docs/decisions.md`) from day 1 — it becomes the portfolio case study.

## 6. Scope

### Phase 1 — MVP "Subgenre DNA" (target ~2 weeks at 20+ h/week)

1. **Subgenre pages** (public, SSG, SEO core) — 14 house subgenres + 3 adjacent styles for launch (list in §17).
   Each page: short AI-drafted + human-reviewed description, "sound DNA" visual, BPM range, origins/era, how to recognise it (3–5 listening cues), 6–10 reference tracks with 30s previews, key artists & labels, related/confused-with subgenres.
2. **Sound DNA visual** — a compact radar/bars component with the same dimensions everywhere (see §8). Must be instantly comparable.
3. **A/B "Hear the difference" pages** — `/compare/afro-house-vs-organic-house` etc. Two tracks side by side, synced play controls, DNA overlay, "what to listen for" cues with timestamps. These are high-intent SEO pages.
4. **Daily game "Name this subgenre"** — 5 rounds/day, same set for everyone (seeded by date). Round = play one 30s preview, choose its subgenre from 4 options. Distractors come from `often_confused` relations first (e.g. afro vs organic vs melodic vs deep), so the game teaches real distinctions rather than easy guesses. Optional hint after first listen: one DNA cue ("listen for hand drums"). After answering: correct subgenre, DNA overlay of your pick vs the right answer, and a "hear the difference" link to the comparison page. Result screen with shareable text grid (Wordle-style) + OG image. Unlimited practice mode, filterable by subgenre pair. Difficulty ramps: rounds 1–2 distinct subgenres, rounds 4–5 often-confused ones.
5. **Guest progress** — streak, accuracy per subgenre, "your taste DNA" (from likes + game answers) stored in `localStorage`. No login required in MVP.
6. **PWA basics** — installable, offline shell, fast on mobile.

### Phase 2 — "Lineup Decoder" (~2 weeks)

1. **Input:** paste lineup text (names separated by commas/lines) + optional event name, date, city, ticket link. (Later: poster image → OCR.)
2. **Artist resolution:** fuzzy match names → artist entities (MusicBrainz/Discogs IDs), user confirms ambiguous matches.
3. **Output — "Night DNA":** aggregated subgenre mix of the lineup (e.g. 45% afro house, 30% melodic, 25% organic), each DJ card with subgenre mix, 3 preview tracks, "sounds like" artists.
4. **Match score** vs the user's taste DNA (from Phase 1) with a one-line explanation ("Mostly afro & organic — you scored 90% on those and liked 6 tracks").
5. **Share:** public decode URL + OG image. Ticket link field (affiliate-ready later — e.g. TicketSwap).
6. **Artist pages** (public, SEO): "Who is <DJ> — what does <DJ> sound like" with DNA + previews.

### Phase 3 — Community & accounts (later)

- Optional account (magic link / Google) to sync progress across devices.
- **Community votes** on track→subgenre labels ("Does this sound like afro house?") feeding a confidence score.
- Suggest a track / correct a label, moderation queue.
- "What's rising" per subgenre (new releases with low popularity but strong subgenre fit).
- Events feed by subgenre per city (only via legal APIs, e.g. Ticketmaster Discovery; no scraping).

### Explicitly out of scope (for now)

- Spotify integration (see §7). Full-track streaming. Native apps. Payments. Scraping Resident Advisor or Bandsintown.

## 7. Data sources & licensing (verified Nov 2026 unless marked)

| Need | Source | Notes / constraints |
|---|---|---|
| Subgenre taxonomy, artist→style, label→style | **Discogs monthly data dumps** | CC0. Very strong electronic coverage, fine-grained styles (Deep House, Tech House, Afro House…). Process offline (large XML) → load a filtered subset into Postgres. |
| Artist/recording IDs, aliases, relationships | **MusicBrainz** core data / API | Core data CC0. Supplementary data (tags, genres) is CC BY-NC-SA → treat as non-commercial; don't rely on it long term. API: 1 req/s, set a proper User-Agent. |
| 30s previews, BPM, cover art, track search | **Deezer public API** | No auth for search/track. Preview URLs are **time-limited** → store Deezer track IDs, resolve preview URL at play time (server route with short cache). BPM sometimes 0/inaccurate. ⚠️ Verify Deezer API terms re: commercial use before monetizing. |
| Extra similarity / tags (optional) | Last.fm API | Non-commercial by default; contact Last.fm before commercial use. Use only as a helper, never as a core dependency. |
| Events (phase 3) | Ticketmaster Discovery API | Free key, 5,000 calls/day; coverage of club nights is weak in NL. User-pasted lineups are the primary Decoder input. |
| Audio-based style detection (optional, later) | Essentia `discogs-effnet` (400 Discogs styles) | ⚠️ Check model license (likely non-commercial). Good for offline validation of labels, not runtime. |
| ❌ Spotify Web API | — | Dev mode capped at 5 users; extended quota requires a registered business + 250k MAU. Do **not** build on it. Offer "Open in Spotify/Deezer/YouTube" deep links via search URLs only. |
| ❌ Resident Advisor | — | No official API; third-party scrapers exist — don't use (ToS + reputational risk with event companies). |

**Attribution:** show "Data from Discogs / MusicBrainz / Deezer" in footer + about page.

## 8. Sound DNA model

Same 6 dimensions for subgenres, tracks, artists, lineups and users:

| Dimension | Scale 0–10 | Example low ↔ high |
|---|---|---|
| Tempo | mapped from BPM 110–135 | lo-fi house ↔ tech house |
| Groove | straight ↔ swung/broken | progressive ↔ jackin' / UK garage-ish |
| Percussion | synthetic ↔ organic/hand drums | minimal ↔ afro / organic |
| Melody | minimal/loop ↔ melodic/harmonic | tech house ↔ melodic house |
| Vocals | none ↔ vocal-led | minimal ↔ soulful / vocal house |
| Energy | laid-back ↔ peak-time | lo-fi / deep ↔ tech / big room |

- **Subgenre DNA:** curated by Ruslan (seed values in `content/subgenres/*.md` front-matter), reviewed.
- **Track DNA:** subgenre DNA weighted by the track's style confidences + real BPM from Deezer. (Later: community votes / audio analysis adjust it.)
- **Artist DNA:** weighted average of their releases' style distribution (Discogs) → subgenre mix → DNA.
- **Lineup DNA:** average of artist DNAs (optionally weighted by headliner position).
- **User taste DNA:** from liked tracks + game accuracy per subgenre.
- **Match score:** cosine similarity of DNA vectors + subgenre-mix overlap, expressed 0–100 with a human-readable reason.

## 9. Data model (first draft — Postgres)

```
subgenre(id, slug, name, parent_id, description_md, bpm_min, bpm_max, era, dna jsonb,
         cues jsonb, status[draft|reviewed], updated_at)
subgenre_relation(a_id, b_id, type[related|often_confused|evolved_from])
artist(id, slug, name, aliases text[], discogs_id, mbid, deezer_id, country, dna jsonb,
       subgenre_mix jsonb, image_url, updated_at)
label(id, slug, name, discogs_id, subgenre_mix jsonb)
track(id, title, artist_id, label_id, year, isrc, deezer_id, bpm, discogs_release_id,
      dna jsonb, status[candidate|approved|rejected])
track_subgenre(track_id, subgenre_id, confidence numeric, source[discogs|curator|community|model])
comparison(id, slug, subgenre_a, subgenre_b, track_a, track_b, cues jsonb, status)
daily_game(date, rounds jsonb)            -- precomputed, same for everyone
lineup_decode(id, public_slug, event_name, city, event_date, ticket_url,
              artist_ids uuid[], dna jsonb, subgenre_mix jsonb, created_at, owner_id null)
-- phase 3
profile(user_id, display_name, taste_dna jsonb, created_at)
vote(user_id, track_id, subgenre_id, value, created_at)
```

Content that needs human review (descriptions, cues, comparisons) lives as **Markdown files in the repo** (`content/`) for easy editing + PR review; a sync script loads it into the DB. Bulk data (artists, tracks) lives only in the DB.

## 10. Content & data pipeline

1. `scripts/discogs-import` — stream-parse Discogs dumps, keep releases with genre=Electronic and house-related styles, aggregate artist→style and label→style counts. Output CSV → load to DB.
2. `scripts/resolve-deezer` — for candidate reference tracks, search Deezer by `artist + title` (or ISRC via MusicBrainz), store `deezer_id`, `bpm`; skip tracks without preview.
3. `scripts/draft-content` — LLM drafts subgenre descriptions, listening cues, comparison texts into `content/` with `status: draft`. Ruslan reviews and flips to `reviewed`. **Only reviewed content is published.**
4. `scripts/build-daily-games` — generate the next 30 days of "Name this subgenre" rounds from approved tracks: 1 track + 3 distractor subgenres per round (prefer `often_confused`), difficulty ramp across the 5 rounds, balanced across subgenres, no track repeated within 14 days. Only tracks with curator-approved, high-confidence labels are eligible (wrong answers in a "name it" game destroy trust).
5. Curation UI (simple, admin-only route, phase 1.5): approve/reject candidate tracks per subgenre with play button. Ruslan is the curator for launch (target: 8 approved tracks per subgenre → ~136 tracks for 17 styles; 10+ per subgenre makes the daily game less repetitive).

## 11. Recommended architecture & stack

(Claude Code: challenge this if something is clearly better; record the decision in `docs/decisions.md`.)

- **Hosting (decided): Cloudflare** — Ruslan already runs projects there. Workers (+ static assets), Cache API / KV for Deezer preview-URL resolution and artist lookups, Cron Triggers for daily game generation and data refreshes, R2 for generated OG images if needed. DNS + domain on Cloudflare.
- **Framework:** Next.js (App Router) + TypeScript (strict) deployed to Workers via the **OpenNext Cloudflare adapter** (`@opennextjs/cloudflare`). Static generation for all public SEO pages; server routes for Deezer preview resolution and decoding. Claude Code: verify current OpenNext support for ISR, `next/og` and middleware; if it's a poor fit, propose Astro (static-first, great for SEO pages) + islands for the game/decoder, and record the decision.
- **UI:** HeroUI (latest stable major) + Tailwind; **Lucide** icons. Design tokens in one place so the later "stunning" UI pass is a re-skin, not a rewrite. Motion: Framer Motion. Charts: custom SVG components (DNA radar/bars) — no heavy chart lib.
- **3D (later pass):** Spline or react-three-fiber, **lazy-loaded**, below the fold or on hero only, `prefers-reduced-motion` fallback to static image, poster image first. Never block LCP.
- **DB/Auth:** Supabase (Postgres + Auth), **EU region**, reached from Workers via Supabase JS / Hyperdrive. RLS on all user tables from day 1. Auth only in phase 3. (Alternative to evaluate: Cloudflare D1 for an all-Cloudflare stack — weigh against Postgres full-text/trigram search needed for the Decoder.)
- **Domain:** houser.party (candidate, buy before launch). `.party` is a generic TLD — no SEO penalty; brand + descriptive page titles carry the keywords.
- **PWA:** Serwist (or next-pwa successor) — manifest, offline shell, cache static assets; don't cache audio previews offline (licensing).
- **Audio:** single global audio controller (one preview playing at a time), fade-in/out, scrub, keyboard controls; Media Session API for lock-screen controls.
- **Analytics:** cookieless → no cookie banner needed. Cloudflare Web Analytics for traffic + a cookieless event tool (Plausible or self-hosted Umami) for activation/share funnels.
- **Search:** Postgres full-text + trigram for artist names (Decoder fuzzy matching).
- **Testing:** Vitest (DNA math, matching, name resolution), Playwright (game flow, decoder flow, PWA install smoke test).
- **CI:** GitHub Actions — typecheck, lint, test, Lighthouse CI budgets.

## 12. SEO & GEO plan (built in, not bolted on)

- Page types: `/subgenres/[slug]`, `/compare/[a]-vs-[b]`, `/artists/[slug]`, `/decode/[slug]` (public decodes, `noindex` until they have enough content), `/learn` hub, `/daily`.
- Each page: unique title/description, canonical, OG image (generated), breadcrumbs, internal links (related subgenres, confused-with, artists).
- Structured data: `DefinedTerm`/`DefinedTermSet` for subgenres, `MusicGroup`/`Person` for artists, `FAQPage` for "how to recognise" cues, `Event` only for decodes with full event data.
- GEO: concise, factual "answer-first" paragraph at the top of each page (what it is, BPM, how to recognise, 3 artists) — the snippet AI answers will quote. Publish `/llms.txt` and a clean sitemap. Cite sources on each page.
- Comparison pages target real queries ("afro house vs organic house", "deep house vs tech house", "melodic house vs progressive house").
- Performance: LCP < 2.5s on mid-range mobile, CLS < 0.1, JS < 200 KB on content pages.

## 13. UX principles

- **Sound first:** every screen should be one tap away from hearing something. Previews start instantly.
- **Show, don't define:** DNA visual + "listen at 0:12 for the hand drums" beats paragraphs.
- **Zero-friction start:** no login, no onboarding wall. First visit → daily game or a comparison.
- **Progress you can feel:** streaks, accuracy per subgenre, a taste DNA that evolves.
- **Shareable by design:** game result, taste DNA card, night DNA card — all with OG images sized for Instagram Stories.
- Accessibility: WCAG 2.1 AA, keyboard-playable game, captions/text for all audio cues, colour not the only DNA signal.

## 14. Privacy & compliance (GDPR)

- MVP collects **no personal data** (progress in localStorage; cookieless analytics).
- Phase 3 accounts: data minimisation (email + display name), EU hosting, privacy policy + terms, export + delete account self-service, DPA with processors (Supabase, hosting, email), lawful basis documented, age gate 16+, community content licence (users grant licence to their votes/suggestions).
- No tracking pixels until there's a consent mechanism.
- Content: only 30s previews from Deezer, no audio rehosting; artist images only from sources that permit it (or none — use generated DNA art instead).

## 15. Latent monetization (don't build yet — keep doors open)

- Ticket affiliate links on decodes/events (TicketSwap and others).
- Bandcamp/Beatport "buy this track" affiliate links.
- Sponsored "label/artist spotlight" per subgenre.
- Premium: unlimited practice, advanced stats, ad-free, custom decoder for promoters.
- B2B: embeddable "Night DNA" widget for promoters/venues.
Design implications now: keep `ticket_url` / `buy_url` fields, keep data licences clean (prefer CC0 sources), avoid Spotify/Last.fm as core dependencies.

## 16. Delivery plan (20+ h/week)

| Week | Deliverable |
|---|---|
| 1 | Repo, stack on Cloudflare, CI, design tokens, DB schema, Discogs import (house subset), Deezer resolver, 17 subgenre pages (draft content), DNA component, audio controller |
| 2 | Content review, 8+ tracks/subgenre curated, 10 comparison pages, "Name this subgenre" daily game + share + OG images, PWA, analytics, SEO basics, buy houser.party, **launch v0.1** |
| 3 | Artist resolution + artist pages, Decoder input + Night DNA |
| 4 | Match score vs taste DNA, share cards, public decode pages, **launch v0.2** |
| 5+ | Community votes, accounts, UI/3D pass, Reddit/TikTok experiments |

## 17. Decisions (26 Nov 2026)

| # | Topic | Decision |
|---|---|---|
| D1 | Name + domain | **Houser**, domain **houser.party** — candidate, available and cheap, not purchased yet. Buy before launch (week 2). |
| D2 | Launch subgenres | **14 house subgenres:** deep, tech, afro, organic, melodic, progressive, minimal/deep tech, lo-fi, soulful, jackin', disco/nu-disco, Chicago (classic), electro house, bass house. |
| D3 | Adjacent styles | **Max 2–3.** Launch with 3: UK garage, amapiano, Italo/Balearic. They get full pages and appear in the game, but are tagged "neighbour of house" and linked mainly via comparisons. Melodic techno etc. stay out for now. |
| D4 | Hosting | **Cloudflare** (existing account/projects). See §11. |
| D5 | Game format | **"Name this subgenre"** — one track, pick its subgenre from 4 options (see §6.4). |

Copy these into `docs/decisions.md` as the first ADR entries.

### Still open

1. Final commit on houser.party (vs keeping an alternative in reserve).
2. Next.js on OpenNext vs Astro — Claude Code to recommend after checking Cloudflare compatibility.
3. Supabase vs Cloudflare D1.

## 18. Working agreements for Claude Code

- Start in **plan mode**: propose architecture, folder structure and a task breakdown before writing code. Wait for approval.
- Work in small, reviewable PRs/commits per feature; conventional commits.
- Keep `docs/decisions.md` (ADR-lite: context → decision → consequences) and `docs/changelog.md` updated.
- Never commit secrets; use `.env.local` + `.env.example`.
- Respect API rate limits (MusicBrainz 1 req/s with User-Agent; Deezer ~50 req/5 s); cache aggressively.
- Write tests for DNA math, matching and name resolution before UI polish.
- Ask before adding any dependency > 50 KB gzipped to client bundles.
- Ask before anything that sends data to a third party not listed in §7/§11.

---

## First prompt to paste into Claude Code

```
Read docs/BRIEF.md fully. We are building Phase 1 (Subgenre DNA MVP) first, with Phase 2 (Lineup Decoder) in mind so the data model supports both.

In plan mode:
1. Challenge anything in the brief that looks risky or overcomplicated, especially §7 (data/licensing) and §11 (stack on Cloudflare). Decisions D1–D5 in §17 are fixed; give me your recommendation for each "Still open" point.
2. Propose the repo structure, DB schema (as a migration), and the list of scripts in §10.
3. Break Week 1 and Week 2 from §16 into tasks of ≤ half a day each, ordered, with acceptance criteria.
4. List what you need from me (API keys, accounts, content decisions) and when.

Don't write application code until I approve the plan.
```
