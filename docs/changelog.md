# Changelog

Format: [Keep a Changelog](https://keepachangelog.com). One line per merged task, newest first, with the task ID.

## [Unreleased]

### Added

- W1-08: draft content for the 17 launch styles (`content/subgenres/*.md`, all `status: draft`), the relation graph and Ruslan's review checklist in `docs/content-review.md`.
- W1-05: content collections and zod schemas (`subgenres`, `comparisons`, `tracks`), `publishedOnly()`, and `scripts/validate-content.ts` (schema + graph checks, draft list) wired into `pnpm check`.
- W1-01: repo bootstrap. Astro 7 + React islands + Tailwind v4, TypeScript strict (6.0), ESLint, Prettier, Vitest, Playwright smoke test. Docs (brief, plan, decision log D1–D17, roadmap, task cards). D1 schema migration `0001_init.sql` (not applied yet). Claude Code project setup (CLAUDE.md, `/task` and `/draft-subgenre` skills, `qa` and `content-reviewer` agents).
