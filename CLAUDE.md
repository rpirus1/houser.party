# Houser

A PWA that teaches house-music subgenres by ear (subgenre pages, "sound DNA" visual, A/B compare pages, daily "Name this subgenre" game). Phase 2 adds a Lineup Decoder. Owner and Product Owner: Ruslan.

## Where things are (read on demand, not up front)

- `docs/roadmap.md`: task status, the overview. `docs/tasks/<ID>.md`: **your task card, the scope of your session.**
- `docs/decisions.md`: ADR log (D1…). Wins over the brief and the plan.
- `docs/PLAN.md`: approved architecture (risks C1–C15, schema §2c, scripts §2d). `docs/BRIEF.md`: original product brief. Read only the § your card cites.
- `content/`: Markdown/YAML content (source of truth for text, cues, tracks). `content/CLAUDE.md` holds the writing rules.
- `src/core/`: pure TS logic (DNA math, matching, game). No I/O, no framework imports. Shared by the app and `scripts/`.
- `src/components/` static `.astro` · `src/islands/` React islands · `src/lib/` I/O helpers · `src/pages/api/` Worker routes.
- `migrations/`: D1 (SQLite) schema. `scripts/`: data pipeline, run with `pnpm tsx scripts/<name>.ts`.

## Stack

Astro 7 (static-first) + React 19 islands · Tailwind v4 (tokens in `src/styles/tokens.css`) · TypeScript strict (**6.0, not 7**: tooling support) · Cloudflare Workers + static assets · D1 (Phase 2) · Vitest · Playwright · pnpm 12 · Node ≥ 22.12.

## Commands

- `pnpm dev`: dev server (run it in the background; stop it when done)
- `pnpm check`: typecheck + lint + format check (must pass before any PR)
- `pnpm test` / `pnpm test:coverage`: Vitest (`src/core` needs ≥ 90% lines)
- `pnpm test:e2e`: Playwright (builds + previews automatically). Use `--project=chromium` for speed.
- `pnpm build`, `pnpm format`

## Rules

- **Stay inside your task card's "Files you may touch".** Need more? Say so in the PR or ask. Don't widen scope silently.
- Static by default. A page becomes SSR (`export const prerender = false`) only for `/api/*`.
- Content pages ship **0 KB JS** unless they render an island. JS budget < 200 KB per page.
- **Ask Ruslan before adding any client dependency > 50 KB gzipped**, or anything that sends data to a third party not listed in decisions D12 or BRIEF §7/§11.
- Write tests for `src/core` first. Keep functions pure and deterministic (seeded randomness only).
- Rate limits: Deezer ≤ 50 req / 5 s; MusicBrainz 1 req/s with User-Agent; cache aggressively (`.cache/`). User-Agent from `HOUSER_USER_AGENT`.
- Audio: only 30 s previews resolved at play time; never download, proxy or rehost audio.
- Never commit secrets. Use `.env.local` / `.dev.vars` (gitignored) and `.env.example`. Never ask for, print or handle token values.
- Only `reviewed` content is published. Never set `status: reviewed`; Ruslan does.
- Accessibility: WCAG 2.1 AA, keyboard-playable, colour never the only signal.

## Workflow (the `/task <ID>` skill automates this)

1. Read your card. Branch `task/<id>-<slug>` from `main`.
2. Implement in small commits (conventional commits: `feat:`, `fix:`, `chore:`, `docs:`, `test:`).
3. `pnpm check && pnpm test` (+ e2e if UI changed). Hand verbose runs to the `qa` subagent.
4. Add one line to `docs/changelog.md` under Unreleased. If you made a real choice, add a `docs/decisions.md` entry.
5. Push and open a PR titled `<ID>: <title>`, with the AC checklist ticked and anything not verified stated plainly. Actions minutes are limited (D68): open the PR only when the work is ready (a branch push runs nothing), bundle small fixes, and push fixes to an open PR in one go rather than commit by commit.
6. Don't edit `docs/roadmap.md`; the coordinator session does that.
