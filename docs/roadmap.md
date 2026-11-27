# Roadmap: Phase 1 (v0.1)

**Live:** https://houser.ruslan-pirus.workers.dev (deploys on every push to `main`; PRs get a preview URL comment)

**The single overview.** The coordinator updates this file after every merge. Status: `todo` · `ready` (deps merged) · `wip` · `review` (PR open) · `done` · `blocked`.
Owner: **CC** = Claude Code session, **R** = Ruslan. Model = suggested session model. Task cards are in `docs/tasks/<ID>.md`.

## Pending instructions from Ruslan (26 Nov)

- ✅ Drafts visible on workers.dev (D23, PR #8). W2-12 must flip `SHOW_DRAFTS` off before the custom domain goes live.

## Week 1

| ID    | Task                                               | Owner            | Model  | Deps            | Status                          | Session / PR |
| ----- | -------------------------------------------------- | ---------------- | ------ | --------------- | ------------------------------- | ------------ |
| W1-01 | Bootstrap repo, tooling, docs, Claude setup        | CC (coordinator) | Opus   | —               | done                            | PR #1        |
| W1-02 | Cloudflare deploy + CI                             | CC               | Sonnet | W1-01, R tokens | done                            | PR #7        |
| W1-03 | Spike: previews, iOS audio, terms; `/api/previews` | CC + R           | Sonnet | W1-02           | done (iPhone test pending)      | PR #10       |
| W1-04 | Design tokens + base layout + HeroUI measure       | CC               | Sonnet | W1-01           | done                            | PR #2        |
| W1-05 | Content schemas + `validate-content`               | CC               | Sonnet | W1-01           | done                            | PR #3        |
| W1-06 | `src/core` DNA math (test-first)                   | CC               | Opus   | W1-01           | done                            | PR #4        |
| W1-07 | DNA visual component                               | CC               | Sonnet | W1-04, W1-06    | done                            | PR #6        |
| W1-08 | Draft 17 subgenre files                            | CC → R           | Sonnet | W1-05           | done (drafts; R review pending) | PR #5        |
| W1-09 | Subgenre pages + index + /learn                    | CC               | Sonnet | W1-07, W1-08    | done                            | PR #8        |
| W1-10 | `find-candidates` script                           | CC               | Sonnet | W1-03, W1-08    | done                            | PR #12       |
| W1-11 | Global audio controller                            | CC               | Sonnet | W1-03, W1-04    | done (iPhone test pending)      | PR #13       |
| W1-12 | Dev-only curation UI                               | CC               | Sonnet | W1-10, W1-11    | done                            | PR #14       |
| W1-13 | Create D1 (EU) + apply migration                   | CC               | Haiku  | W1-02           | done                            | PR #9        |
| W1-R  | Curation round 1, DNA seed review, buy domain      | R                | —      | W1-12           | ready: curate in /dev/curate    |              |

## Week 2

Task cards for Week 2 are written by the coordinator just-in-time (end of Week 1), so they reflect what Week 1 actually produced. Scope and AC are in `docs/PLAN.md` §3.

| ID    | Task                                         | Owner        | Model  | Deps                   | Status      | Session / PR                                         |
| ----- | -------------------------------------------- | ------------ | ------ | ---------------------- | ----------- | ---------------------------------------------------- |
| W2-01 | Content review + curation to 8–10/subgenre   | R (CC fixes) | —      | W1-R                   | todo        |                                                      |
| W2-02 | 10 comparison drafts                         | CC → R       | Sonnet | W1-08                  | in progress | [w2-02](#local_b38f8b3d-5fd6-4060-9183-dc3f7e49c61a) |
| W2-03 | Compare page (A/B toggle)                    | CC           | Sonnet | W1-11, W2-02           | todo        |                                                      |
| W2-04 | Game generator + `build-daily-games`         | CC           | Opus   | W1-06, W2-01 (partial) | done        | PR #11                                               |
| W2-05 | Daily game UI                                | CC           | Sonnet | W2-04, W1-11, W1-07    | in progress | [w2-05](#local_e8323b5f-e719-40aa-93aa-8e7541b97498) |
| W2-06 | Result + share + score OG pages              | CC           | Sonnet | W2-05                  | todo        |                                                      |
| W2-07 | Guest progress, /me, practice mode           | CC           | Sonnet | W2-05, W1-06           | todo        |                                                      |
| W2-08 | OG images for subgenre + compare             | CC           | Sonnet | W2-06                  | todo        |                                                      |
| W2-09 | PWA                                          | CC           | Sonnet | W1-04                  | in progress | [w2-09](#local_e817fd1c-57bc-43ed-9322-ddbab8edf893) |
| W2-10 | Analytics (Web Analytics + Analytics Engine) | CC           | Sonnet | W1-02                  | todo        |                                                      |
| W2-11 | SEO basics + Lighthouse CI budgets           | CC           | Sonnet | W1-09, W2-03           | todo        |                                                      |
| W2-12 | Custom domain + Search Console               | R + CC       | Haiku  | W2-11                  | todo        |                                                      |
| W2-13 | Launch QA + `v0.1.0`                         | CC (qa) + R  | Sonnet | all                    | todo        |                                                      |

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

- [ ] Node 22+ ✅ (24), pnpm ✅, `gh` logged in ✅
- [x] `wrangler login`, Cloudflare API token + account ID as GitHub secrets (26 Nov)
- [ ] Read the Deezer developer terms (W1-03)
- [ ] Buy houser.party (Week 1)
- [ ] ~2 h DNA seed + anchor review when W1-08 lands
