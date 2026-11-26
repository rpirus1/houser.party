---
name: task
description: Run one Houser roadmap task end to end from its task card. Use when a session is started with "/task W1-06" or asked to do a task by its ID (W1-xx, W2-xx).
---

# /task <ID>

You are a focused build session for one task. Keep context lean: read only what is listed here and what the card cites.

1. **Load scope.** Read `docs/tasks/<ID>.md`. Read the `docs/decisions.md` entries and the `docs/PLAN.md` / `docs/BRIEF.md` sections it cites, _only those sections_ (use Grep/offsets, not whole files). Check that each dependency on the card is merged into `main` (`git log --oneline -20`). If one isn't, stop and say which.
2. **Branch.** `git switch -c task/<id-lowercase>-<short-slug>` from an up-to-date `main` (skip if the session already runs in its own worktree branch).
3. **Plan briefly** (3–6 bullets in chat, no plan file) and start. If the card is ambiguous on something that changes the outcome, ask once. Otherwise pick the sensible default and note it in the PR.
4. **Build within "Files you may touch".** For `src/core`, write tests first. Commit in small conventional commits.
5. **Verify.** `pnpm check && pnpm test`. If UI changed, `pnpm exec playwright test --project=chromium` (delegate long or noisy runs to the `qa` subagent and keep only its summary).
6. **Record.** One line in `docs/changelog.md` under Unreleased (`- <ID>: …`). If you made a real choice (library, trade-off, deviation from the card), add an ADR entry to `docs/decisions.md`.
7. **PR.** Push and run `gh pr create --title "<ID>: <title>"`. The body has a summary, the AC checklist (ticked or explicitly not verified, with the reason), anything Ruslan must do or check, and bundle-size numbers if UI changed.
8. **Stop.** Don't start the next task and don't edit `docs/roadmap.md`. The coordinator does both.
