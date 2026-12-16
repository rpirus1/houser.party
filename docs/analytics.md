# Analytics (W2-10, decisions D9 and D35)

Cookieless, identifier-free product analytics at $0. The browser sends one small event per action to
`POST /api/e`; the Worker validates it and writes **one data point to Workers Analytics Engine**
(dataset `houser_events`, binding `EVENTS`). No KV or D1 write per event. Nothing is stored on the
visitor's device, and nothing in a data point can identify a visitor: no IP, no user agent string, no id.

> **Status: not verified against live data.** The endpoint, validation and the browser side are
> tested locally (Vitest and Playwright), and `wrangler deploy --dry-run` accepts the binding. Nobody
> has yet seen a row in Analytics Engine: run query 1 below after the first deploy and check.

## What is sent

| Event            | Sent by                                        | Props (all strict, anything else is a 400)                                                                                                                              |
| ---------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page_view`      | inline script in `BaseLayout`, once per load   | `path`, optional `ref` (the referrer's host only), optional `utm` (the landing URL's `utm_source`)                                                                      |
| `game_start`     | `DailyGame` when the player presses Start      | `path`, optional `days_since_first_play` (`0`, `1`, `2-6`, `7-29`, `30+`)                                                                                               |
| `game_round`     | `DailyGame` after each answer                  | `path`, `round` 1–20, `difficulty`, `correct`, `hint_used`, `subgenre` (the right answer's slug), optional `picked` (the chosen slug), optional `days_since_first_play` |
| `game_complete`  | `DailyGame` when the score screen appears      | `path`, `score` 0–20, `hints` 0–20, optional `days_since_first_play`, optional `streak` (`1`, `2`, `3-6`, `7-13`, `14-29`, `30+`)                                       |
| `compare_play`   | **not wired yet** (W2-03)                      | `path`, `subgenre` (comparison slug)                                                                                                                                    |
| `share_tap`      | the result screen (W2-06): Share or Save story | `path`, optional `score`, optional `method` (`web_share` / `clipboard` / `story`)                                                                                       |
| `practice_round` | `Practice` after each answer (W2-07)           | `path`, `correct`, `hint_used`, `subgenre` (the right answer's slug), optional `picked`, optional `days_since_first_play`. No round number, no difficulty               |
| `home_sound_on`  | home listening strip (H-01): sound toggled on  | `path`                                                                                                                                                                  |
| `home_listen`    | home listening strip (H-01): a #1 track starts | `path`, `subgenre` (the card's slug)                                                                                                                                    |
| `track_flag`     | reveal's "Wrong subgenre?" (G-01), after a 204 | `path`, `labelled` (the track's label), `suggested` (a slug, or `other`), `source` (`daily` / `practice`)                                                               |

**Every event** may also carry three flags, each sent only when true (MET-01, D71): `wd`
(`navigator.webdriver`: an automated browser), `app` (the installed app, display-mode standalone)
and `int` (Ruslan's own device: opening any `/admin` page sets `houser:internal` in its storage).
These and `ref` / `utm` are lenient: a wrong type is ignored, never a reason to drop the event.

`path` is the page path with no query string or fragment and no trailing slash (`/daily`, not
`/daily/?date=…`). The server cuts a query or fragment off if a client ever sends one.

The body is JSON sent as `text/plain` by `navigator.sendBeacon` (a `fetch` with `keepalive` is the
fallback), at most 1 KB. The answer is `204` with no body. Errors: `400` bad event or props, `403`
Origin/Referer is not our host, `405` not POST, `413` over 1 KB, `415` another content type. The
client ignores every answer.

## Data point layout

One data point per event. Columns in SQL are `index1`, `blob1…blob6`, `double1…double4`, plus
Cloudflare's own `timestamp` and `_sample_interval`.

| Column    | Field       | Meaning                                                                                                                                                                                                                             |
| --------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index1`  | event name  | `page_view`, `game_start`, `game_round`, `game_complete`, `compare_play`, `share_tap`, `practice_round`, `home_sound_on`, `home_listen`, `track_flag`                                                                               |
| `blob1`   | path        | page path (see above)                                                                                                                                                                                                               |
| `blob2`   | subgenre    | `game_round`: the round's right answer. `compare_play`: comparison slug. `home_listen`: the card's slug. `track_flag`: the label. Else `''`                                                                                         |
| `blob3`   | difficulty  | `easy` / `medium` / `hard` for `game_round`; the share method for `share_tap`; `daily` / `practice` for `track_flag`; else `''`                                                                                                     |
| `blob4`   | country     | two-character code from `request.cf.country` (`NL`, `T1` for Tor…), `''` if unknown                                                                                                                                                 |
| `blob5`   | device      | `mobile` or `desktop`, from the user agent, which is then dropped                                                                                                                                                                   |
| `blob6`   | cohort      | `game_start`, `game_round`, `practice_round`, `game_complete`: the coarse days-since-first-play bucket (`0`, `1`, `2-6`, `7-29`, `30+`, W2-07; on the last three since MET-01); `track_flag`: the pick (slug or `other`); else `''` |
| `blob7`   | agent       | `human` or `bot` (MET-01). Rows written before MET-01 have `''`: count them as unlabelled                                                                                                                                           |
| `blob8`   | bot reason  | `ua` (the user agent says bot, crawler, headless or an HTTP library), `webdriver`, `datacenter` (a cloud provider's network), else `''`. First match in that order                                                                  |
| `blob9`   | source      | `page_view` only: `site` (a click inside Houser), `direct`, `search`, `social`, `ai`, `referral`; else `''`                                                                                                                         |
| `blob10`  | source site | `page_view` only: a known site's short name (`google`, `instagram`, `chatgpt`…), else `''`. Never a raw host                                                                                                                        |
| `blob11`  | campaign    | `page_view` only: `utm_source` in lower case, `other` if it is not a short URL-safe tag, else `''`                                                                                                                                  |
| `blob12`  | display     | `app` (installed) or `browser`                                                                                                                                                                                                      |
| `blob13`  | picked      | `game_round`, `practice_round`: the subgenre the player chose (equal to `blob2` when right)                                                                                                                                         |
| `blob14`  | streak      | `game_complete`: the current streak bucket with this game counted (`1`, `2`, `3-6`, `7-13`, `14-29`, `30+`)                                                                                                                         |
| `blob15`  | internal    | `1` on Ruslan's own devices, else `''`                                                                                                                                                                                              |
| `double1` | round       | 1–5 in `game_round`, else 0                                                                                                                                                                                                         |
| `double2` | correct     | 1 / 0 in `game_round`, else 0                                                                                                                                                                                                       |
| `double3` | score       | `game_complete` and `share_tap`: 0–5, else 0                                                                                                                                                                                        |
| `double4` | hint_used   | `game_round`: 1 / 0. `game_complete`: the number of rounds that used a hint                                                                                                                                                         |

**People only:** add `AND blob7 != 'bot' AND blob15 = ''` to any query (unlabelled rows from before
MET-01 then count as people). Bot labelling is best effort: it catches bots that say so, default
automation (Playwright, Puppeteer, Selenium) and most scrapers on cloud servers; it misses bots that
pose as a real browser on a home connection, and labels a few VPN users `datacenter`. Nothing is
blocked: the labels only change what is counted.

Always use `SUM(_sample_interval)` instead of `COUNT()`, and weight averages by it: Analytics Engine
may sample at high volume. The layout is fixed in `src/core/analytics-event.ts`; changing it means
old and new rows differ, so add new columns at the end only.

Cloudflare keeps Analytics Engine rows for 3 months.

## Setup (Ruslan)

1. **Enable Analytics Engine once, before any deploy with this binding.** Cloudflare dashboard →
   Workers & Pages → Analytics Engine (`https://dash.cloudflare.com/<account id>/workers/analytics-engine`)
   → enable. Without it, `wrangler deploy` and `wrangler versions upload` fail with
   `You need to enable Analytics Engine [code: 10089]` (this is what the PR preview job showed on
   the W2-10 PR). Then deploy: the dataset is created on the first write, there is nothing else to
   create by hand. It is available on the Workers Free plan.
2. **API token** (to query it yourself): Cloudflare dashboard → My Profile → API Tokens → Create
   Token → Custom token → permission **Account · Account Analytics · Read**, restricted to your
   account. The Worker itself needs no token: the binding is the write path.
3. **Account ID:** shown in the dashboard under Workers & Pages → Overview (or the sidebar of any zone).
4. **Keep the values out of the repo.** Set them in your own shell, never in a file in this project:

   ```powershell
   $env:CF_ACCOUNT_ID = '<your account id>'
   $env:CF_API_TOKEN  = '<your token>'
   ```

   (bash: `export CF_ACCOUNT_ID=… CF_API_TOKEN=…`.)

5. **Run a query** (PowerShell; use `curl.exe`, not the `curl` alias):

   ```powershell
   $q = @"
   SELECT toDate(timestamp) AS day, blob1 AS path, SUM(_sample_interval) AS views
   FROM houser_events
   WHERE index1 = 'page_view' AND timestamp > NOW() - INTERVAL '7' DAY
   GROUP BY day, path ORDER BY day DESC, views DESC LIMIT 50
   "@
   curl.exe -s "https://api.cloudflare.com/client/v4/accounts/$env:CF_ACCOUNT_ID/analytics_engine/sql" `
     -H "Authorization: Bearer $env:CF_API_TOKEN" --data-binary $q
   ```

   bash:

   ```bash
   curl -s "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql" \
     -H "Authorization: Bearer $CF_API_TOKEN" --data-binary @query.sql
   ```

   Add `FORMAT JSONEachRow` (or `FORMAT TSV`) at the end of a query for flatter output. No rows
   right after a deploy usually means nothing has been sent yet: open a page of the deployed site and
   retry after a minute.

6. **Optional, later:** once there is a custom domain (W2-12), Cloudflare Web Analytics can be
   switched on in the dashboard with no code. Until then the inline `page_view` is the only
   page-view counter.

## Dashboard

`/admin/metrics/` (MET-01, D72) shows all of this as charts, behind the admin sign-in. It reads the
dataset through the Analytics SQL binding, whose dialect differs from the queries below: the
dataset is `events.analyticsEngine."houser_events"`, the sample column is `sampleInterval`, and a
time bound is an ISO string (`timestamp >= '2026-12-01T00:00:00Z'`). Its queries are in
`src/lib/admin/metrics-sql.ts`. Ranges: the last 24 hours (by the hour, D73), 7, 30 or 90 days.

## Saved queries

For the SQL HTTP API with a token. Written from the Analytics Engine SQL documentation and **not yet
run against live data**; the dashboard's binding queries are. Change
`'30'` to the window you want. Table name: `houser_events`.

### 1. Daily page views by path

```sql
SELECT toDate(timestamp) AS day, blob1 AS path, SUM(_sample_interval) AS views
FROM houser_events
WHERE index1 = 'page_view' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day, path
ORDER BY day DESC, views DESC
LIMIT 200
```

### 2. Game funnel: start → round 1 answered → complete

```sql
SELECT
  toDate(timestamp) AS day,
  SUM(IF(index1 = 'game_start', _sample_interval, 0)) AS started,
  SUM(IF(index1 = 'game_round' AND double1 = 1, _sample_interval, 0)) AS answered_round_1,
  SUM(IF(index1 = 'game_complete', _sample_interval, 0)) AS completed
FROM houser_events
WHERE index1 IN ('game_start', 'game_round', 'game_complete')
  AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day
ORDER BY day DESC
```

Activation is also visible as `started` against the page views of `/daily` (query 1).

### 3. Completion rate

```sql
SELECT
  toDate(timestamp) AS day,
  SUM(IF(index1 = 'game_start', _sample_interval, 0)) AS started,
  SUM(IF(index1 = 'game_complete', _sample_interval, 0)) AS completed,
  SUM(IF(index1 = 'game_complete', _sample_interval, 0))
    / SUM(IF(index1 = 'game_start', _sample_interval, 0)) AS completion_rate
FROM houser_events
WHERE index1 IN ('game_start', 'game_complete') AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day
HAVING started > 0
ORDER BY day DESC
```

A game started on one day and finished after midnight counts on two days; ignore single-day spikes.

### 4. Average score by day

```sql
SELECT
  toDate(timestamp) AS day,
  SUM(_sample_interval) AS games,
  SUM(double3 * _sample_interval) / SUM(_sample_interval) AS avg_score
FROM houser_events
WHERE index1 = 'game_complete' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day
ORDER BY day DESC
```

### 5. Hint usage

Rounds with and without a hint, and how often each was answered correctly:

```sql
SELECT
  double4 AS hint_used,
  SUM(_sample_interval) AS rounds,
  SUM(double2 * _sample_interval) / SUM(_sample_interval) AS correct_rate
FROM houser_events
WHERE index1 = 'game_round' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY hint_used
ORDER BY hint_used
```

Average number of hinted rounds per finished game:

```sql
SELECT SUM(double4 * _sample_interval) / SUM(_sample_interval) AS avg_hinted_rounds
FROM houser_events
WHERE index1 = 'game_complete' AND timestamp > NOW() - INTERVAL '30' DAY
```

### 6. Top subgenres missed

```sql
SELECT
  blob2 AS subgenre,
  SUM(_sample_interval) AS rounds,
  SUM(IF(double2 = 0, _sample_interval, 0)) AS missed,
  SUM(IF(double2 = 0, _sample_interval, 0)) / SUM(_sample_interval) AS miss_rate
FROM houser_events
WHERE index1 = 'game_round' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY subgenre
HAVING rounds >= 20
ORDER BY miss_rate DESC
LIMIT 10
```

`subgenre` is the round's right answer, so this lists the styles people fail to recognise most.
Lower `HAVING rounds >= 20` while traffic is small.

### 7. Retention: game starts by days since first play (D7)

How many games started per day came from a device that first played 0, 1, 2–6, 7–29 or 30+ days
earlier. Cohorts are coarse on purpose, so "D7" here means the `7-29` bucket: players who came back
after a week or more.

```sql
SELECT
  toDate(timestamp) AS day,
  blob6 AS first_play_bucket,
  SUM(_sample_interval) AS games_started
FROM houser_events
WHERE index1 = 'game_start' AND blob6 != '' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day, first_play_bucket
ORDER BY day DESC, first_play_bucket
```

Share of games that came from a returning device (bucket other than `0`), per day:

```sql
SELECT
  toDate(timestamp) AS day,
  SUM(IF(blob6 != '0', _sample_interval, 0)) AS returning,
  SUM(_sample_interval) AS started,
  SUM(IF(blob6 != '0', _sample_interval, 0)) / SUM(_sample_interval) AS returning_share
FROM houser_events
WHERE index1 = 'game_start' AND blob6 != '' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day
ORDER BY day DESC
```

Caveats: rows before W2-07 shipped have `blob6 = ''` and are excluded. A device whose storage is
blocked or was cleared looks new every time (bucket `0`), so the returning share is a lower bound.
It counts games, not people: the same person playing on three days appears three times, once per day.

### 8. Practice use

```sql
SELECT
  toDate(timestamp) AS day,
  SUM(_sample_interval) AS answers,
  SUM(double2 * _sample_interval) / SUM(_sample_interval) AS correct_rate
FROM houser_events
WHERE index1 = 'practice_round' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day
ORDER BY day DESC
```

Which subgenres people practise most: group by `blob2` the same way as query 6.

### 9. Where visits come from (MET-01)

Landing page views only (not clicks inside Houser), people only:

```sql
SELECT blob9 AS source, blob10 AS site, blob11 AS campaign, SUM(_sample_interval) AS visits
FROM houser_events
WHERE index1 = 'page_view' AND blob9 NOT IN ('site', '') AND blob7 != 'bot' AND blob15 = ''
  AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY source, site, campaign
ORDER BY visits DESC
LIMIT 50
```

### 10. Confusion pairs: what people mistake for what (MET-01)

```sql
SELECT blob2 AS answer, blob13 AS picked, SUM(_sample_interval) AS times
FROM houser_events
WHERE index1 IN ('game_round', 'practice_round') AND double2 = 0 AND blob13 != ''
  AND blob7 != 'bot' AND blob15 = '' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY answer, picked
ORDER BY times DESC
LIMIT 20
```

### 11. Streaks of finished games (MET-01)

```sql
SELECT toDate(timestamp) AS day, blob14 AS streak, SUM(_sample_interval) AS games
FROM houser_events
WHERE index1 = 'game_complete' AND blob14 != '' AND blob7 != 'bot' AND blob15 = ''
  AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day, streak
ORDER BY day DESC, streak
```

## Free-tier budget

Everything runs on the Workers Free plan: 100,000 dynamic (Worker) requests per day; static assets
are free and do not count.

- **Every page view costs one Worker request** (the `page_view` beacon to `/api/e`). A game adds 7
  (start, 5 rounds, complete) on top of its single `/api/previews` batch call. Each practice answer is
  one `practice_round` request plus its preview lookups, so a heavy practice session of 50 answers costs
  about 100 Worker requests: the main reason to keep an eye on the daily total.
- Planning figure: a day with 10,000 page views and 2,000 finished games is about
  10,000 + 14,000 + 2,000 = 26,000 requests, a quarter of the quota. Past about 40,000 page views a
  day this needs a decision: move page views to Cloudflare Web Analytics (no Worker request) and keep
  only game events here.
- Analytics Engine writes: one data point per event, within the free allowance D9 recorded (100k a
  day); the same arithmetic applies.
- `/api/e` has no rate limit of its own. The same-origin check stops casual spam from other sites but
  not a script that sets the `Origin` header, so a junk flood could burn the daily quota. If it ever
  happens, add a Cloudflare rate-limiting rule on `/api/e` (dashboard, no code).

## Privacy

- No cookie, no fingerprint, no visitor id, nothing written to the device for analytics.
  `src/lib/analytics.ts` writes nothing and reads only the internal flag (a unit test asserts it).
- Stored: event name, page path, a few game fields, a two-letter country, `mobile` or `desktop`, and
  coarse labels (MET-01): bot or human and why, where a page view came from (a class and a known
  site's name, never the referrer host or URL), a campaign tag, installed app or browser, and the
  internal flag. The request's IP address, user agent and network number are used within the request
  (country, device class, bot label) and not stored.
- **Streak and pick (MET-01, D71).** `game_complete` adds the current streak as a bucket, worked out
  on the device like the first-play bucket; the dates stay there. `game_round` and `practice_round`
  add the subgenre the player chose, which is a game answer, not a fact about the person.
- **One storage read for analytics:** `houser:internal`, set only by the admin pages (behind
  Cloudflare Access) on Ruslan's own devices, so his visits can be hidden. Visitors never have it,
  and nothing is written to a visitor's device for analytics. Cloudflare's edge sees IPs as it does for any request to the site.
- **Retention (D7) from a coarse bucket, not an id (W2-07).** The game's progress store (the guest's
  own `localStorage`, functional storage for the product) keeps the date of the first play. When a
  game starts, the page works out "days since first play" on the device and sends only a bucket
  (`0`, `1`, `2-6`, `7-29`, `30+`) with `game_start`. `src/lib/analytics.ts` still reads no
  storage (a unit test asserts it); the date, the progress document and any id never leave the
  device, and the server refuses any other value (`src/core/analytics-event.ts`). The bucket is a
  cohort, not an identifier: it cannot tell two visitors apart or follow one across days. This is our
  reading of ePrivacy art. 5(3), not legal advice; Ruslan owns the call (D35, D41).
