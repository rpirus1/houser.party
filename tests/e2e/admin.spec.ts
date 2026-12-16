import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { fixtureRows } from '../../src/lib/admin/metrics-fixture';
import { buildModel } from '../../src/lib/admin/metrics-model';

/**
 * Admin panel (P-01a read side, P-01b writes and Publish). The Worker's `/api/admin/*` needs a Cloudflare Access token and
 * GitHub, so these tests stub it with `page.route`: no Access, no GitHub. What they check is the
 * static shell, the islands, the unpublished-changes bar, the Publish screen, the token banner and (against the built Worker) that the
 * API answers 401 without a token.
 */

const track = (id: string, title: string, status: 'approved' | 'candidate', extra = {}) => ({
  id,
  title,
  artist_display: 'Artist',
  providers: { deezer_id: 1000 + id.length },
  labels: [],
  status,
  ...extra,
});

const summary = { approved: 2, candidate: 1, rejected: 0, eligible: 1, target: 10 };
const SNAPSHOT = {
  slug: 'deep-house',
  name: 'Deep House',
  summary,
  version: 'a'.repeat(40),
  subgenres: [
    { slug: 'deep-house', name: 'Deep House' },
    { slug: 'tech-house', name: 'Tech House' },
  ],
  tracks: [
    track('one', 'First Track', 'approved', { notes: 'Opens the list' }),
    track('two', 'Second Track', 'approved'),
    track('three', 'Third Track', 'candidate'),
  ],
};

async function stubAdminApi(page: Page, status: object = { email: 'x@example.com' }) {
  const seen: string[] = [];
  let unpublished = 0;
  await page.route('**/api/admin/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    seen.push(`${route.request().method()} ${p}`);
    if (p === '/api/admin/publish/count') return route.fulfill({ json: { unpublished } });
    if (route.request().method() === 'POST' && p === '/api/admin/curate/deep-house') {
      unpublished += 1;
      return route.fulfill({
        json: {
          ...SNAPSHOT,
          version: 'b'.repeat(40),
          rank: 3,
          tracks: SNAPSHOT.tracks.map((t) => (t.id === 'three' ? { ...t, status: 'approved' } : t)),
        },
      });
    }
    if (p === '/api/admin/curate') {
      return route.fulfill({
        json: {
          target: 10,
          subgenres: [
            { slug: 'deep-house', name: 'Deep House', summary },
            { slug: 'tech-house', name: 'Tech House', summary: { ...summary, approved: 10 } },
          ],
        },
      });
    }
    if (p === '/api/admin/curate/deep-house') return route.fulfill({ json: SNAPSHOT });
    if (p === '/api/admin/status') return route.fulfill({ json: status });
    return route.fulfill({ status: 404, json: { error: 'Not found' } });
  });
  await page.route('**/api/previews*', (route) =>
    route.fulfill({ json: { previews: {}, missing: [], cached: [] } }),
  );
  return seen;
}

// The site registers a service worker that takes over the page a moment after it loads. Requests
// that go through it bypass `page.route`, so a stubbed API would suddenly answer 401 from the real
// Worker partway through a test (and only on a slow or a second run). Not needed by any test here.
test.use({ serviceWorkers: 'block' });

test.describe('admin shells', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'chromium only');
  });

  test('/admin/metrics/ draws the dashboard, swaps a chart for its table, and refetches on a switch', async ({
    page,
  }) => {
    await stubAdminApi(page);
    const asked: string[] = [];
    const now = new Date();
    await page.route('**/api/admin/metrics**', (route) => {
      const u = new URL(route.request().url());
      asked.push(u.search);
      const filters = {
        days: Number(u.searchParams.get('days')) as 7 | 30 | 90,
        bots: u.searchParams.get('bots') === '1',
        mine: u.searchParams.get('mine') === '1',
      };
      return route.fulfill({
        json: {
          ...buildModel(fixtureRows(filters, now), filters, now),
          cached: false,
          via: 'fixture',
        },
      });
    });
    await page.goto('/admin/metrics/');
    await expect(page.locator('.viz-tile')).toHaveCount(6);
    await expect(page.getByRole('heading', { name: 'Daily game funnel' })).toBeVisible();
    await expect(page.locator('.viz-plot svg').first()).toBeVisible();
    expect(asked[0]).toBe('?days=30&bots=0&mine=0');

    // Table view of the funnel: the same four steps as text.
    const funnel = page.locator('.viz-card', { hasText: 'Started → shared' });
    await funnel.getByRole('button', { name: 'Table' }).click();
    await expect(funnel.getByRole('table')).toContainText('Answered round 1');

    await page.getByLabel('Show bot traffic').check();
    await expect.poll(() => asked.at(-1)).toBe('?days=30&bots=1&mine=0');
    await page.getByRole('radio', { name: '7 days' }).click();
    await expect.poll(() => asked.at(-1)).toBe('?days=7&bots=1&mine=0');
    await expect(page.getByRole('heading', { name: 'Last 7 days' })).toBeVisible();

    // The admin pages mark this browser as Ruslan's (MET-01).
    expect(await page.evaluate(() => localStorage.getItem('houser:internal'))).toBe('1');
  });

  test('/admin/metrics/ says so when analytics cannot be read', async ({ page }) => {
    await stubAdminApi(page);
    await page.route('**/api/admin/metrics**', (route) =>
      route.fulfill({ status: 503, json: { error: 'Analytics access is not configured.' } }),
    );
    await page.goto('/admin/metrics/');
    await expect(page.getByRole('alert')).toContainText('Analytics access is not configured.');
    await expect(page.getByRole('button', { name: 'Try again' }).last()).toBeVisible();
  });

  test('/admin/ lists the subgenres from the API, with links to their pages', async ({ page }) => {
    const seen = await stubAdminApi(page);
    await page.goto('/admin/');
    await expect(page.getByTestId('curate-row')).toHaveCount(2);
    await expect(page.getByTestId('curate-total')).toContainText('12 approved of 20');
    await expect(page.getByRole('link', { name: 'Deep House' })).toHaveAttribute(
      'href',
      '/admin/deep-house',
    );
    expect(seen).toContain('GET /api/admin/curate');
    expect(seen).not.toContain('GET /api/dev/curate');
  });

  test('/admin/<slug>/ shows the tracks with the curation controls', async ({ page }) => {
    await stubAdminApi(page);
    await page.goto('/admin/deep-house/');
    // To hear has the one candidate; Ranked the two approved tracks.
    await expect(page.getByTestId('track-row')).toHaveCount(1);
    await page.getByRole('tab', { name: 'Ranked (2)' }).click();
    await expect(page.getByTestId('track-row')).toHaveCount(2);
    await expect(page.getByTestId('rank').first()).toHaveText('#1');
    await expect(page.getByText('Notes: Opens the list')).toBeVisible();
    await expect(page.getByRole('link', { name: '← All subgenres' })).toHaveAttribute(
      'href',
      '/admin',
    );
    await page.getByRole('tab', { name: /^To hear/ }).click();
    await expect(page.getByRole('button', { name: /Approve/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /play/i }).first()).toBeVisible();
  });

  test('a failed read of the unpublished count offers Try again, and it works', async ({
    page,
  }) => {
    await stubAdminApi(page);
    let failures = 0;
    await page.route('**/api/admin/publish/count', (route) => {
      if (failures++ === 0) {
        return route.fulfill({
          status: 502,
          json: {
            error:
              'GitHub is not answering right now (504). Your changes are safe on the curation branch. Try again in a minute.',
          },
        });
      }
      return route.fallback();
    });
    await page.goto('/admin/deep-house/');
    await expect(page.getByTestId('unpublished-count')).toHaveText(
      'Could not read the unpublished changes.',
    );
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('unpublished-count')).toHaveText('No unpublished changes');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('approve saves through the API and the bar then counts one unpublished change', async ({
    page,
  }) => {
    const seen = await stubAdminApi(page);
    await page.goto('/admin/deep-house/');
    await expect(page.getByTestId('unpublished-count')).toHaveText('No unpublished changes');

    await page.getByRole('button', { name: 'Third Track Artist' }).click();
    const sent = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith('/api/admin/curate/deep-house'),
    );
    await page.getByRole('button', { name: /Approve/ }).click();
    const body = (await sent).postDataJSON() as {
      id: string;
      action: { type: string };
      version: string;
    };
    expect(body).toMatchObject({
      id: 'three',
      action: { type: 'approve' },
      version: 'a'.repeat(40),
    });

    await expect(page.getByTestId('unpublished-count')).toHaveText('1 unpublished change');
    await expect(page.getByRole('link', { name: 'Publish', exact: true })).toHaveAttribute(
      'href',
      '/admin/publish/',
    );
    expect(seen).not.toContain('POST /api/dev/curate/deep-house');
  });

  test('the Publish screen shows the summary, then waits for checks', async ({ page }) => {
    const pr = { number: 7, url: 'https://github.com/o/r/pull/7', headSha: 'c'.repeat(40) };
    const base = {
      unpublished: 2,
      diffUrl: 'https://github.com/o/r/compare/main...curation',
      truncated: false,
      changes: [
        {
          slug: 'deep-house',
          name: 'Deep House',
          approved: [{ id: 'three', title: 'Third Track', artist: 'Artist' }],
          removed: [],
          rankChanges: [{ id: 'one', title: 'First Track', artist: 'Artist', from: 1, to: 2 }],
          movedIn: [],
          movedOut: [{ id: 'x', title: 'Gone Track', artist: 'A', to: 'tech-house' }],
          rejects: 1,
          added: 0,
        },
      ],
    };
    let published = false;
    await page.route('**/api/admin/**', async (route) => {
      const req = route.request();
      const p = new URL(req.url()).pathname;
      if (p === '/api/admin/publish/count') {
        return route.fulfill({ json: { unpublished: published ? 2 : 2 } });
      }
      if (p === '/api/admin/publish' && req.method() === 'POST') {
        published = true;
        return route.fulfill({ json: { ...base, pr } });
      }
      if (p === '/api/admin/publish')
        return route.fulfill({ json: published ? { ...base, pr } : base });
      if (p === '/api/admin/publish/checks') {
        return route.fulfill({
          json: {
            checks: {
              state: 'waiting',
              pr,
              checks: [
                { name: 'ci', state: 'success' },
                { name: 'lighthouse', state: 'pending' },
              ],
            },
          },
        });
      }
      if (p === '/api/admin/publish/merge') {
        throw new Error('merge must not be called while a check is pending');
      }
      return route.fulfill({ status: 404, json: { error: 'Not found' } });
    });

    await page.goto('/admin/publish/');
    await expect(page.getByTestId('publish-count')).toHaveText('2 unpublished changes');
    const summary = page.getByTestId('publish-summary');
    await expect(summary).toContainText('Deep House');
    await expect(summary).toContainText('Approved: Third Track');
    await expect(summary).toContainText('Rank: First Track 1 → 2');
    await expect(summary).toContainText('Moved out to tech-house: Gone Track');
    await expect(summary).toContainText('New rejects: 1');
    await expect(page.getByRole('link', { name: /full diff/ })).toHaveAttribute(
      'href',
      'https://github.com/o/r/compare/main...curation',
    );

    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Waiting for checks' })).toBeVisible();
    await expect(page.getByTestId('check-ci')).toContainText('passed');
    await expect(page.getByTestId('check-lighthouse')).toContainText('running');
    await expect(page.getByRole('link', { name: 'pull request #7' })).toBeVisible();
  });

  test('the admin index links to the compare pages, and picking a track counts as a change', async ({
    page,
  }) => {
    const opt = (id: string, rank: number, title: string) => ({
      id,
      rank,
      title,
      artist: 'Artist',
      previewKey: `dz:${rank}`,
    });
    const side = (name: string, chosen?: string) => ({
      subgenre: name.toLowerCase().replace(' ', '-'),
      name,
      options: [opt('s1', 1, 'First'), opt('s2', 2, 'Second')],
      current: {
        ...opt(chosen ?? 's1', chosen ? 2 : 1, chosen ? 'Second' : 'First'),
        followed: !chosen,
      },
      ...(chosen ? { chosen } : {}),
    });
    let row = {
      slug: 'afro-house-vs-organic-house',
      title: 'Afro house vs organic house',
      version: 'v1',
      a: side('Afro house'),
      b: side('Organic house'),
    };
    let unpublished = 0;
    let posted: unknown;
    await page.route('**/api/previews*', (r) =>
      r.fulfill({ json: { previews: {}, missing: [], cached: [] } }),
    );
    await page.route('**/api/admin/**', async (route) => {
      const req = route.request();
      const p = new URL(req.url()).pathname;
      if (p === '/api/admin/publish/count') return route.fulfill({ json: { unpublished } });
      if (p === '/api/admin/curate') return route.fulfill({ json: { target: 10, subgenres: [] } });
      if (p === '/api/admin/compare' && req.method() === 'GET')
        return route.fulfill({ json: { rows: [row] } });
      if (p === '/api/admin/compare/afro-house-vs-organic-house') {
        posted = req.postDataJSON();
        unpublished = 1;
        row = { ...row, version: 'v2', a: side('Afro house', 's2') };
        return route.fulfill({ json: row });
      }
      return route.fulfill({ status: 404, json: {} });
    });

    await page.goto('/admin/');
    await page.getByTestId('compare-card').click();
    await expect(page).toHaveURL(/\/admin\/compare\/$/);
    await expect(page.getByTestId('compare-row')).toHaveCount(1);
    await expect(page.getByTestId('compare-current-a')).toHaveText('First');
    await expect(page.getByTestId('compare-side-a')).toContainText('follows #1');

    await page.getByTestId('compare-side-a').getByRole('button', { name: 'Change track' }).click();
    await expect(page.getByTestId('compare-side-a').getByTestId('compare-option')).toHaveCount(2);
    await page
      .getByTestId('compare-side-a')
      .getByRole('radio', { name: /Second/ })
      .click();
    await expect(page.getByTestId('compare-current-a')).toHaveText('Second');
    expect(posted).toEqual({ side: 'a', track: 's2', version: 'v1' });
    await expect(page.getByTestId('unpublished-count')).toHaveText('1 unpublished change');
    await expect(page.getByRole('link', { name: 'Compare pages' }).first()).toBeVisible();
  });

  test('Discard names how many changes will be lost and asks first', async ({ page }) => {
    let discarded: unknown;
    await page.route('**/api/admin/**', async (route) => {
      const req = route.request();
      const p = new URL(req.url()).pathname;
      if (p === '/api/admin/publish/count') return route.fulfill({ json: { unpublished: 3 } });
      if (p === '/api/admin/publish/discard') {
        discarded = req.postDataJSON();
        return route.fulfill({ json: { discarded: 3 } });
      }
      if (p === '/api/admin/publish') {
        return route.fulfill({
          json: {
            unpublished: discarded ? 0 : 3,
            diffUrl: 'https://x',
            changes: [],
            truncated: false,
          },
        });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/admin/publish/');
    await page.getByRole('button', { name: 'Discard unpublished changes' }).click();
    await expect(
      page.getByText('Discard 3 unpublished changes? This cannot be undone.'),
    ).toBeVisible();
    expect(discarded).toBeUndefined();
    await page.getByRole('button', { name: 'Yes, discard 3' }).click();
    await expect(page.getByTestId('publish-empty')).toBeVisible();
    expect(discarded).toEqual({ expected: 3 });
  });

  test('the shell is noindex and holds no data', async ({ page, request, baseURL }) => {
    await stubAdminApi(page);
    for (const p of ['/admin/', '/admin/deep-house/', '/admin/publish/']) {
      const html = await (await request.get(`${baseURL}${p}`)).text();
      expect(html).toMatch(/<meta[^>]+name="robots"[^>]+noindex/i);
      expect(html).not.toContain('First Track');
      expect(html).not.toContain('api/dev/curate');
    }
  });

  test('warns when the GitHub token expires in fewer than 14 days', async ({ page }) => {
    const soon = new Date(Date.now() + 5 * 86_400_000 + 3_600_000).toISOString();
    await stubAdminApi(page, { email: 'x@example.com', tokenExpires: soon });
    await page.goto('/admin/');
    const banner = page.locator('#admin-token-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('expires in 5 days');
  });

  test('shows no warning when the token is good for a while', async ({ page }) => {
    const later = new Date(Date.now() + 90 * 86_400_000).toISOString();
    await stubAdminApi(page, { email: 'x@example.com', tokenExpires: later });
    await page.goto('/admin/');
    await expect(page.getByTestId('curate-row').first()).toBeVisible();
    await expect(page.locator('#admin-token-banner')).toBeHidden();
  });

  test('an HTML error page from the server reads as a sentence, not a parse error', async ({
    page,
  }) => {
    await page.route('**/api/admin/curate', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'text/html',
        body: '<!DOCTYPE html><html></html>',
      }),
    );
    await page.goto('/admin/');
    await expect(page.getByRole('alert')).toContainText(
      'The server could not finish (HTTP 503). Try again.',
    );
    await expect(page.getByRole('alert')).not.toContainText('Unexpected token');
  });

  test('a failed API call is shown, not a blank page', async ({ page }) => {
    await page.route('**/api/admin/**', (route) => route.fulfill({ status: 401, body: '' }));
    await page.goto('/admin/');
    await expect(page.getByRole('alert')).toBeVisible();
  });
});

/** What the Find-candidates endpoints answer in the tests below (P-01d). */
interface FindStub {
  started: { slug: string; mode: string; text?: string }[];
  /** Answers of GET candidates, one per poll; the last one repeats. */
  states: object[];
  playlists: { kind: 'playlist' | 'album'; id: number; title: string }[];
  sourcePosts: object[];
  addError?: string;
  snapshots: number;
  /** GET candidates answered so far: one per poll. */
  polls: number;
  /** While set, the last state is held back until it is released: a run that is still going. */
  hold?: Promise<void>;
}

async function stubFind(page: Page, states: object[]): Promise<FindStub> {
  const stub: FindStub = {
    started: [],
    states,
    playlists: [],
    sourcePosts: [],
    snapshots: 0,
    polls: 0,
  };
  await page.route('**/api/admin/candidates**', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      stub.started.push(req.postDataJSON() as FindStub['started'][number]);
      return route.fulfill({ status: 202, json: { requestId: 'abcd1234ef' } });
    }
    const n = stub.polls++;
    if (stub.hold && n >= stub.states.length - 1) await stub.hold;
    const state = stub.states[Math.min(n, stub.states.length - 1)];
    return route.fulfill({ json: state });
  });
  await page.route('**/api/admin/sources/deep-house', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { add?: string; remove?: number; kind?: string };
      stub.sourcePosts.push(body);
      if (body.add !== undefined) {
        if (stub.addError) return route.fulfill({ status: 404, json: { error: stub.addError } });
        // Albums and share links become albums, as the Worker would resolve them.
        const album =
          /\/album\/|link\.deezer\.com/.test(body.add) ||
          (/^\d+$/.test(body.add) && body.kind === 'album');
        stub.playlists = [
          ...stub.playlists,
          album
            ? { kind: 'album', id: 660780761, title: 'The Best of Jackin House' }
            : { kind: 'playlist', id: 1234567, title: 'Deep Cuts' },
        ];
      } else {
        stub.playlists = stub.playlists.filter(
          (p) => !(p.id === body.remove && p.kind === (body.kind ?? 'playlist')),
        );
      }
    }
    return route.fulfill({ json: { playlists: stub.playlists } });
  });
  return stub;
}

const RESULT = {
  slug: 'deep-house',
  mode: 'artists',
  added: 2,
  addedTitles: ['Artist – New One', 'Artist – New Two'],
  unmatched: [],
  duplicates: [],
  malformed: [],
  ignored: 0,
  unresolvedArtists: [],
  playlists: [],
  missingPlaylists: [],
  missingAlbums: [],
};

test.describe('Find candidates panel', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'chromium only');
  });

  /**
   * Real timers. The panel polls every 15 s in production (a unit test pins that); the page is told
   * to poll every 300 ms here, so nothing depends on a fake clock or on when the timer is armed.
   */
  const open = async (page: Page) => {
    await page.addInitScript(() => {
      (window as unknown as Record<string, number>).__HOUSER_FIND_POLL_MS__ = 300;
    });
    await page.goto('/admin/deep-house/');
    await page.getByTestId('find-candidates').locator('summary').click();
  };

  test('anchor artists: starts, shows the searching state, keeps polling, then refreshes the list', async ({
    page,
  }) => {
    await stubAdminApi(page);
    const stub = await stubFind(page, [
      { state: 'waiting' },
      { state: 'running', runUrl: 'https://github.com/o/r/actions/runs/7' },
      { state: 'running', runUrl: 'https://github.com/o/r/actions/runs/7' },
      { state: 'done', runUrl: 'https://github.com/o/r/actions/runs/7', result: RESULT },
    ]);
    let snapshotReads = 0;
    await page.route('**/api/admin/curate/deep-house', async (route) => {
      if (route.request().method() === 'GET') snapshotReads++;
      return route.fallback();
    });
    await open(page);
    await expect(page.getByTestId('track-row')).toHaveCount(1);
    const reads = snapshotReads;
    // The run keeps going until we say it is done.
    let release!: () => void;
    stub.hold = new Promise<void>((r) => (release = r));

    await page.getByRole('button', { name: 'Find candidates', exact: true }).click();
    await expect(page.getByTestId('find-status')).toContainText('Searching… usually 2–3 minutes');
    expect(stub.started).toEqual([{ slug: 'deep-house', mode: 'artists' }]);
    // Nothing can be started twice while it runs.
    await expect(page.getByRole('button', { name: 'Find candidates', exact: true })).toBeDisabled();

    // At least two more polls come on their own, and the state follows the answers.
    await expect.poll(() => stub.polls).toBeGreaterThanOrEqual(3);
    await expect(page.getByRole('link', { name: 'Watch the run' })).toBeVisible();
    await expect(page.getByTestId('find-status')).toContainText('Searching…');
    await expect(page.getByTestId('find-result')).toHaveCount(0);
    release();
    await expect(page.getByTestId('find-result')).toHaveText('2 new candidates');
    await expect(page.getByTestId('find-status')).toContainText('Artist – New One');
    await expect.poll(() => snapshotReads).toBeGreaterThan(reads);
  });

  test('playlists: validates and saves a link, lists it, removes it; the search needs one', async ({
    page,
  }) => {
    await stubAdminApi(page);
    const stub = await stubFind(page, [
      {
        state: 'done',
        runUrl: 'u',
        result: { ...RESULT, mode: 'playlists', added: 0, addedTitles: [] },
      },
    ]);
    await open(page);
    await page.getByRole('radio', { name: 'Playlists and albums' }).click();
    await expect(
      page.getByText('No playlists or albums saved for this subgenre yet.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Find candidates', exact: true })).toBeDisabled();

    stub.addError = 'Deezer has no playlist 1234567. Check the link.';
    await page
      .getByLabel('Deezer playlist or album link')
      .fill('https://www.deezer.com/en/playlist/1234567');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Deezer has no playlist');

    stub.addError = undefined;
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Playlist: Deep Cuts' })).toBeVisible();
    expect(stub.sourcePosts[1]).toEqual({ add: 'https://www.deezer.com/en/playlist/1234567' });

    await page.getByRole('button', { name: 'Find candidates', exact: true }).click();
    expect(stub.started).toEqual([{ slug: 'deep-house', mode: 'playlists' }]);
    await expect(page.getByTestId('find-result')).toHaveText('No new tracks found');

    await page.getByRole('button', { name: 'Remove Deep Cuts' }).click();
    await expect(
      page.getByText('No playlists or albums saved for this subgenre yet.'),
    ).toBeVisible();
  });

  test('albums: the Deezer app share link is saved as an album with its title; a bare id asks which kind', async ({
    page,
  }) => {
    await stubAdminApi(page);
    const stub = await stubFind(page, [
      {
        state: 'done',
        runUrl: 'u',
        result: { ...RESULT, mode: 'playlists', added: 0, addedTitles: [] },
      },
    ]);
    await open(page);
    await page.getByRole('radio', { name: 'Playlists and albums' }).click();
    const input = page.getByLabel('Deezer playlist or album link');
    await input.fill('https://link.deezer.com/s/35cj6C0AXNsZNXG24550e');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(
      page.getByRole('link', { name: 'Album: The Best of Jackin House' }),
    ).toHaveAttribute('href', 'https://www.deezer.com/album/660780761');
    expect(stub.sourcePosts[0]).toEqual({ add: 'https://link.deezer.com/s/35cj6C0AXNsZNXG24550e' });
    // The search is now possible, with an album as the only source.
    await expect(page.getByRole('button', { name: 'Find candidates', exact: true })).toBeEnabled();

    // A link says what it is; only a bare number needs the chooser.
    await expect(page.getByLabel('A bare id is a')).toHaveCount(0);
    await input.fill('660780761');
    await page.getByLabel('A bare id is a').selectOption('album');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    expect(stub.sourcePosts[1]).toEqual({ add: '660780761', kind: 'album' });

    await page.getByRole('button', { name: 'Remove The Best of Jackin House' }).first().click();
    expect(stub.sourcePosts.at(-1)).toEqual({ remove: 660780761, kind: 'album' });
  });

  test('paste a list: sends the text, reports the lines Deezer did not match', async ({ page }) => {
    await stubAdminApi(page);
    const stub = await stubFind(page, [
      {
        state: 'done',
        runUrl: 'u',
        result: {
          ...RESULT,
          mode: 'list',
          added: 1,
          addedTitles: ['Black Coffee – Superman'],
          unmatched: ['Nobody – Nothing Here'],
          malformed: ['just words'],
          duplicates: ['Dup – Song'],
        },
      },
    ]);
    await open(page);
    await page.getByRole('radio', { name: 'Paste a list' }).click();
    const start = page.getByRole('button', { name: 'Find candidates', exact: true });
    await expect(start).toBeDisabled();
    const text = '1. Black Coffee – Superman\nNobody – Nothing Here';
    await page.getByLabel('Tracks, one Artist – Title per line').fill(text);
    await start.click();
    expect(stub.started).toEqual([{ slug: 'deep-house', mode: 'list', text }]);
    await expect(page.getByTestId('find-result')).toHaveText('1 new candidate');
    await expect(page.getByTestId('find-lines').getByText('Nobody – Nothing Here')).toBeVisible();
    await expect(page.getByTestId('find-status')).toContainText('1 already in the list');
    await expect(page.getByTestId('find-status')).toContainText('1 not understood');
  });

  test('a failed run says so and links to it; a refused start shows the reason', async ({
    page,
  }) => {
    await stubAdminApi(page);
    await stubFind(page, [
      { state: 'failed', runUrl: 'https://github.com/o/r/actions/runs/9', conclusion: 'failure' },
    ]);
    await open(page);
    await page.getByRole('button', { name: 'Find candidates', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('The search did not finish.');
    await expect(page.getByRole('link', { name: 'Open the run on GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/o/r/actions/runs/9',
    );

    await page.route('**/api/admin/candidates', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 502,
            json: { error: 'GitHub could not start the workflow (404).' },
          })
        : route.fallback(),
    );
    await page.getByRole('button', { name: 'Find candidates', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('GitHub could not start the workflow');
  });
});

test.describe('the built Worker', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'chromium only');
  });

  test('/api/admin/* answers a bare 401 without an Access token (workers.dev, previews)', async ({
    request,
    baseURL,
  }) => {
    for (const p of [
      '/api/admin/curate',
      '/api/admin/curate/deep-house',
      '/api/admin/overview',
      '/api/admin/status',
      '/api/admin/publish',
      '/api/admin/publish/count',
    ]) {
      const res = await request.get(`${baseURL}${p}`);
      expect(res.status(), p).toBe(401);
      expect(await res.text(), p).toBe('');
    }
    const post = await request.post(`${baseURL}/api/admin/curate/deep-house`, {
      data: { id: 'x', action: { type: 'reject' } },
    });
    expect(post.status()).toBe(401);
    const merge = await request.post(`${baseURL}/api/admin/publish/merge`, { data: {} });
    expect(merge.status()).toBe(401);
    const forged = await request.get(`${baseURL}/api/admin/curate`, {
      headers: { 'Cf-Access-Jwt-Assertion': 'aaa.bbb.ccc' },
    });
    expect(forged.status()).toBe(401);
  });
});

test.describe('production build', () => {
  test.skip(!!process.env.E2E_BASE_URL, 'inspects the local dist/ folder');

  const dist = path.resolve('dist/client');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  test('admin pages are noindex and missing from the sitemap', () => {
    expect(existsSync(dist), 'run `pnpm build` first').toBe(true);
    const pages = ['admin/index.html', 'admin/deep-house/index.html', 'admin/publish/index.html'];
    for (const p of pages) {
      expect(readFileSync(path.join(dist, p), 'utf8'), p).toMatch(
        /<meta[^>]+name="robots"[^>]+noindex/i,
      );
    }
    const sitemaps = walk(dist).filter((f) => /sitemap[^/\\]*\.xml$/.test(f));
    expect(sitemaps.length).toBeGreaterThan(0);
    for (const f of sitemaps) expect(readFileSync(f, 'utf8'), f).not.toContain('/admin');
  });

  test('public pages ship no admin code', () => {
    const home = readFileSync(path.join(dist, 'index.html'), 'utf8');
    expect(home).not.toContain('/admin');
    const adminChunks = walk(dist).filter((f) =>
      /(Admin(Index|Subgenre)|PublishScreen|UnpublishedBar)\./.test(f),
    );
    expect(adminChunks.length).toBeGreaterThan(0);
    const publicHtml = walk(dist).filter(
      (f) => f.endsWith('.html') && !path.relative(dist, f).startsWith('admin'),
    );
    for (const f of publicHtml) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(
        /(Admin(Index|Subgenre)|PublishScreen|UnpublishedBar)\./,
      );
    }
  });

  test('_headers keeps /admin out of caches and indexes', () => {
    const headers = readFileSync(path.join(dist, '_headers'), 'utf8');
    expect(headers).toMatch(/\/admin\/\*\s+X-Robots-Tag: noindex\s+Cache-Control: no-store/);
  });
});
