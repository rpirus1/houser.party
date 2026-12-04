import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Admin panel, read side (P-01a). The Worker's `/api/admin/*` needs a Cloudflare Access token and
 * GitHub, so these tests stub it with `page.route`: no Access, no GitHub. What they check is the
 * static shell, the read-only islands, the token banner and (against the built Worker) that the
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
  await page.route('**/api/admin/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    seen.push(`${route.request().method()} ${p}`);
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

test.describe('admin shells', () => {
  test.beforeEach(({ browserName: _b }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'chromium only');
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

  test('/admin/<slug>/ shows the tracks and no controls that change anything', async ({ page }) => {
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

    await page.getByRole('button', { name: 'First Track Artist' }).click();
    for (const name of [
      /Approve/,
      /Reject/,
      /Undo/,
      /Move to/,
      /Add a track/i,
      /^Notes/,
      /^More/,
      /one place/,
      /^Top$/,
    ]) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    await expect(page.getByLabel(/Notes/)).toHaveCount(0);
    await expect(page.getByTestId('drag-handle')).toHaveCount(0);
    // Preview play buttons stay.
    await expect(page.getByRole('button', { name: /play/i }).first()).toBeVisible();

    // The write keys do nothing, and nothing is sent.
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET') sent.push(r.url());
    });
    await page.keyboard.press('a');
    await page.keyboard.press('r');
    await page.keyboard.press('Alt+ArrowDown');
    await page.waitForTimeout(300);
    expect(sent).toEqual([]);
    await expect(page.getByTestId('track-row')).toHaveCount(2);
    await expect(page.getByTestId('rank').first()).toHaveText('#1');
  });

  test('the shell is noindex and holds no data', async ({ page, request, baseURL }) => {
    await stubAdminApi(page);
    for (const p of ['/admin/', '/admin/deep-house/']) {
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

  test('a failed API call is shown, not a blank page', async ({ page }) => {
    await page.route('**/api/admin/**', (route) => route.fulfill({ status: 401, body: '' }));
    await page.goto('/admin/');
    await expect(page.getByRole('alert')).toBeVisible();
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
    ]) {
      const res = await request.get(`${baseURL}${p}`);
      expect(res.status(), p).toBe(401);
      expect(await res.text(), p).toBe('');
    }
    const post = await request.post(`${baseURL}/api/admin/curate/deep-house`, {
      data: { id: 'x', action: { type: 'reject' } },
    });
    expect(post.status()).toBe(401);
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
    const pages = ['admin/index.html', 'admin/deep-house/index.html'];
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
    const adminChunks = walk(dist).filter((f) => /Admin(Index|Subgenre)\./.test(f));
    expect(adminChunks.length).toBeGreaterThan(0);
    const publicHtml = walk(dist).filter(
      (f) => f.endsWith('.html') && !path.relative(dist, f).startsWith('admin'),
    );
    for (const f of publicHtml) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/Admin(Index|Subgenre)\./);
    }
  });

  test('_headers keeps /admin out of caches and indexes', () => {
    const headers = readFileSync(path.join(dist, '_headers'), 'utf8');
    expect(headers).toMatch(/\/admin\/\*\s+X-Robots-Tag: noindex\s+Cache-Control: no-store/);
  });
});
