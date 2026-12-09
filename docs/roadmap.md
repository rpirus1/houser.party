# Roadmap: Phase 1 (v0.1)

**Live:** https://houser.party (since 3 Dec, W2-12; the old houser.ruslan-pirus.workers.dev still answers, marked noindex). Deploys on every push to `main`; PRs get a preview URL comment.

**The single overview.** The coordinator updates this file after every merge. Status: `todo` · `ready` (deps merged) · `wip` · `review` (PR open) · `done` · `blocked`.
Owner: **CC** = Claude Code session, **R** = Ruslan. Model = suggested session model. Task cards are in `docs/tasks/<ID>.md`.

## Pending instructions from Ruslan (26 Nov)

- ✅ Drafts visible on workers.dev (D23, PR #8). ✅ W2-12 flipped `SHOW_DRAFTS` off with the custom domain (PR #51, D58).

## Week 1

| ID    | Task                                               | Owner            | Model  | Deps            | Status                                      | Session / PR |
| ----- | -------------------------------------------------- | ---------------- | ------ | --------------- | ------------------------------------------- | ------------ |
| W1-01 | Bootstrap repo, tooling, docs, Claude setup        | CC (coordinator) | Opus   | —               | done                                        | PR #1        |
| W1-02 | Cloudflare deploy + CI                             | CC               | Sonnet | W1-01, R tokens | done                                        | PR #7        |
| W1-03 | Spike: previews, iOS audio, terms; `/api/previews` | CC + R           | Sonnet | W1-02           | done (iPhone test pending)                  | PR #10       |
| W1-04 | Design tokens + base layout + HeroUI measure       | CC               | Sonnet | W1-01           | done                                        | PR #2        |
| W1-05 | Content schemas + `validate-content`               | CC               | Sonnet | W1-01           | done                                        | PR #3        |
| W1-06 | `src/core` DNA math (test-first)                   | CC               | Opus   | W1-01           | done                                        | PR #4        |
| W1-07 | DNA visual component                               | CC               | Sonnet | W1-04, W1-06    | done                                        | PR #6        |
| W1-08 | Draft 17 subgenre files                            | CC → R           | Sonnet | W1-05           | done (drafts; R review pending)             | PR #5        |
| W1-09 | Subgenre pages + index + /learn                    | CC               | Sonnet | W1-07, W1-08    | done                                        | PR #8        |
| W1-10 | `find-candidates` script                           | CC               | Sonnet | W1-03, W1-08    | done                                        | PR #12       |
| W1-11 | Global audio controller                            | CC               | Sonnet | W1-03, W1-04    | done (iPhone test pending)                  | PR #13       |
| W1-12 | Dev-only curation UI                               | CC               | Sonnet | W1-10, W1-11    | done                                        | PR #14       |
| W1-13 | Create D1 (EU) + apply migration                   | CC               | Haiku  | W1-02           | done                                        | PR #9        |
| W1-R  | Curation round 1, DNA seed review, buy domain      | R                | —      | W1-12           | done (curation, domain; DNA review pending) | PR #19       |

## Week 2

Task cards for Week 2 are written by the coordinator just-in-time (end of Week 1), so they reflect what Week 1 actually produced. Scope and AC are in `docs/PLAN.md` §3.

| ID    | Task                                          | Owner        | Model  | Deps                   | Status                                          | Session / PR |
| ----- | --------------------------------------------- | ------------ | ------ | ---------------------- | ----------------------------------------------- | ------------ |
| W2-01 | Content review + curation to 8–10/subgenre    | R (CC fixes) | —      | W1-R                   | wip (review done, PR #35; R curating)           |              |
| W2-02 | 10 comparison drafts                          | CC → R       | Sonnet | W1-08                  | done (R pair approval pending)                  | PR #16       |
| W2-03 | Compare page (A/B toggle)                     | CC           | Sonnet | W1-11, W2-02           | done (R: confirm track pairs)                   | PR #26       |
| W2-04 | Game generator + `build-daily-games`          | CC           | Opus   | W1-06, W2-01 (partial) | done                                            | PR #11       |
| W2-05 | Daily game UI                                 | CC           | Sonnet | W2-04, W1-11, W1-07    | done                                            | PR #17       |
| W2-06 | Result + share + score OG pages               | CC           | Sonnet | W2-05                  | done (site URL follow-up open)                  | PR #25       |
| W2-07 | Guest progress, /me, practice mode            | CC           | Sonnet | W2-05, W1-06           | done                                            | PR #31       |
| W2-08 | OG images for subgenre + compare              | CC           | Sonnet | W2-06                  | done (link previews unverified)                 | PR #29       |
| W2-09 | PWA                                           | CC           | Sonnet | W1-04                  | done (Android install OK 3 Dec; iPhone pending) | PR #18       |
| W2-10 | Analytics (Web Analytics + Analytics Engine)  | CC           | Sonnet | W1-02                  | done (live data unverified)                     | PR #22       |
| W2-11 | SEO basics + Lighthouse CI budgets            | CC           | Sonnet | W1-09, W2-03           | done                                            | PR #30       |
| W2-12 | Custom domain + Search Console                | R + CC       | Haiku  | W2-11                  | done                                            | PR #51       |
| W2-13 | Launch QA + `v0.1.0`                          | CC (qa) + R  | Sonnet | all                    | todo                                            |              |
| W2-14 | Park amapiano + italo-balearic (15 subgenres) | CC → R       | Sonnet | W2-02, W1-R            | done (nu-disco ↔ chicago-house, PR #24)         | PR #20, #24  |
| W2-15 | Reference tracks (top 10) on subgenre pages   | CC           | Sonnet | W1-R, W1-09, W1-11     | done                                            | PR #21       |
| W2-16 | Curation tool v2: ordering, clearer moves     | CC           | Sonnet | W1-12, W1-R            | done                                            | PR #23       |

## Post-launch

| ID    | Task                                                                                                                                                                      | Owner  | Model  | Deps                        | Status                                                                                                                                                                                                                                                                                                                                                         | Session / PR                                                                                                                                                                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-01  | Hosted curation (admin panel, curate from any device; cards P-01a–d). Decided 3 Dec: Access email code, Publish button, no Spotify, curation only via the panel once live | CC + R | Sonnet | W2-16, W2-12                | P-01a–c live; P-01d next                                                                                                                                                                                                                                                                                                                                       | #52                                                                                                                                                                                                                                                                                                                                                                                       |
| P-01a | Admin: Access login (JWT checked in the Worker) + read-only GitHub store; R: Zero Trust Free, Access app, GitHub token                                                    | CC + R | Sonnet | P-01 cards                  | done (live 3 Dec; workers.dev answers 401)                                                                                                                                                                                                                                                                                                                     | PR #54                                                                                                                                                                                                                                                                                                                                                                                    |
| P-01b | Admin: saves as commits on `curation`, Publish (PR, merge on green CI)                                                                                                    | CC     | Sonnet | P-01a                       | done (first live publish 4 Dec, #58)                                                                                                                                                                                                                                                                                                                           | PR #55                                                                                                                                                                                                                                                                                                                                                                                    |
| P-01c | Curation UI v3, phone-first (rejected hidden, auto-next, touch ranking)                                                                                                   | CC     | Sonnet | P-01a (parallel with P-01b) | done (live 4 Dec; phone feedback #59 live, real-phone drag to check)                                                                                                                                                                                                                                                                                           | PR #56, #59                                                                                                                                                                                                                                                                                                                                                                               |
| P-01d | Admin: Find more candidates (GitHub Action per subgenre)                                                                                                                  | CC     | Sonnet | P-01b                       | todo                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                                                                                                                                                                                                           |
| P-01e | Admin: choose compare-page tracks (per side: "follow #1" or one of the top 10), entry point on /admin; plus a progress bar in the curation bottom bar (P-01c follow-up)   | CC     | Sonnet | P-01b, P-01c                | done (live 9 Dec; first compare pick to try)                                                                                                                                                                                                                                                                                                                   | PR #65, #66                                                                                                                                                                                                                                                                                                                                                                               |
| P-02  | Final UI pass: copy polish (share pages and elsewhere), share card / thumbnail design, brand mark (replaces placeholder icons)                                            | CC + R | Sonnet | Ruslan starts it            | all steps merged (steps 1–3, home, Sound DNA Star, subgenre page, daily game, compare pages, learn hub, subgenre index, /me, practice, small pages and footer, a11y and Lighthouse audit, home corner prints and photo, brand mark, share cards and emoji-free sharing, footer wordmark on phones); sharing checked on Android; footer fix to check on Android | #32 · #33 · #34 · #35 (review) · #36 (CI fix) · #37 (home) · #38 (DNA Star, D45) · #39 (subgenre page, D46) · #40 (daily game, D47) · #41 (compare, D48) · #42 (learn and index, D49) · #43 (/me, D50) · #44 (practice, D51) · #45 (small pages and footer, D52) · #46 (audit, D53) · #47 (home art, D54) · #48 (brand mark, D55) · #49 (share, D56) · #50 (footer wordmark, D57), merged |

## Session waves (at most 3 in parallel; lanes never share files)

| Wave | Sessions                                                   |
| ---- | ---------------------------------------------------------- |
| 0    | W1-01 (coordinator) → W1-02                                |
| 1    | W1-06 · W1-05→W1-08 · W1-04 (W1-03→W1-11 once W1-02 lands) |
| 2    | W1-07 · W1-10→W1-12 · W1-13                                |
| 3    | W1-09 · W2-02 · W2-04                                      |
| 4    | W2-03 · W2-05→W2-06 · W2-09                                |
| 5    | W2-07 · W2-08+W2-11 · W2-10                                |
| 6    | W2-13                                                      |

## Waiting on Ruslan

- [x] Node 24, pnpm, `gh` logged in
- [x] `wrangler login`, Cloudflare API token + account ID as GitHub secrets (26 Nov)
- [x] Curation round 1: 303 approved tracks, 15 subgenres (30 Nov, PR #19)
- [x] **Content review** of 15 subgenres + 10 comparisons → `status: reviewed` (PR #35)
- [ ] Confirm the comparison pairs (PR #16 + W2-14 replacements). ✅ nu-disco ↔ chicago-house chosen (30 Nov)
- [x] Buy houser.party (3 Dec); domain live (PR #51)
- [x] Cloudflare dashboard (3 Dec): Email Routing for feedback@houser.party, www → houser.party Redirect Rule (301), AI Crawl Control allows all crawlers, DMARC `p=none` (move to `p=reject` once reports are clean, unless replies are sent as feedback@)
- [x] Google Search Console domain property + sitemap (33 pages read), Bing Webmaster Tools import + sitemap (3 Dec)
- [ ] iPhone audio test (W1-03, W1-11) and PWA install on iPhone (W2-09; Android installed via the Chrome menu, 3 Dec)
- [ ] Read the Deezer developer terms (W1-03)
- [x] P-01a setup (3 Dec): Access app `houser.admin` (team restless-forest-60af, email code, only you), Worker secrets `GITHUB_TOKEN` + `ADMIN_EMAILS`; token expires in about a year
- [x] Local curation edits (`deep-house.yaml`) saved to main (PR #53, 3 Dec)
