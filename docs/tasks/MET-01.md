# MET-01: Metrics dashboard in the admin panel

**Goal:** product metrics Ruslan can follow from the admin panel: page views by day and page,
country and device, the daily-game funnel (started → answered round 1 → finished → shared),
returning players and streaks, and what people learn, with a switch to show or hide bot traffic.

**Approach (approved 16 Dec, "Go with the plan"):** Workers Analytics Engine is the source (the
Cloudflare Web Analytics beacon is not on the site). Two PRs: tracking first, so data builds up
while the dashboard is made; then the dashboard.

## PR 1: tracking (D71)

Files: `src/core/analytics-event.ts`, `src/core/traffic.ts`, `src/core/progress.ts` (+ tests),
`src/lib/analytics.ts` (+ test), `src/pages/api/e.ts`, `src/layouts/BaseLayout.astro`,
`src/islands/DailyGame.tsx`, `src/islands/Practice.tsx`, `src/pages/admin/_AdminShell.astro`,
`tests/e2e/analytics.spec.ts`, docs.

- [x] Bot label and reason on every event (user agent, `navigator.webdriver`, cloud network).
- [x] Visit source (class + known site), campaign tag, installed app, internal flag.
- [x] Picked subgenre, first-play bucket on answers and results, streak bucket on results.
- [x] No visitor id, no cookie, nothing written for analytics; UA, network and referrer host dropped.
- [x] Unit tests; e2e checks the wire bodies.

## PR 2: dashboard

Files: `src/pages/admin/metrics/`, `src/islands/admin/MetricsDashboard.tsx`,
`src/islands/admin/metrics/`, `src/lib/admin/metrics*.ts`, `src/lib/admin/handler.ts`,
`src/pages/api/admin/[...path].ts`, `wrangler.jsonc` (Analytics SQL binding), `astro.config.mjs`
(`remoteBindings` switch), `src/env.d.ts`, the admin shell link, docs (D72).

- [x] `/admin/metrics/` behind Cloudflare Access; range 7 / 30 / 90 days; bots and own-visits switches.
- [x] Headline numbers with trend lines; traffic by page, country, device or source; game funnel;
      returning players and streaks; learning (misses, confusion pairs); engagement; bots.
- [x] Fixed queries only, run by the Worker, kept 5 minutes; every chart has a table view.
- [x] Works on a phone (375 px: no sideways scroll).
- [x] Queries checked against the live dataset through a remote dev binding (16 Dec).
- [ ] Bot, source, streak and pick panels fill up only after PR 1 is deployed.

## Follow-up: 24-hour range (D73)

- [x] "24 hours" next to 7 / 30 / 90 days: rolling, hourly, local time, previous 24 hours as the comparison.
- [x] Hourly query checked on the live dataset; unit tests for the window, the queries and the model.
