import { cpSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * W1-12 dev-only curation UI.
 *
 * - The UI tests run against `astro dev` on a temp copy of `tests/fixtures/curate` (started by
 *   `curate-dev-server.mjs`); the real `content/tracks` is never read or written.
 * - The "no curation routes in the build" tests run against the production build and `dist/`.
 */

const CURATE_PORT = process.env.E2E_CURATE_PORT ?? '4333';
const DEV = `http://localhost:${CURATE_PORT}`;
const DIR = path.join(os.tmpdir(), `houser-curate-e2e-${CURATE_PORT}`);
const FIXTURES = path.resolve('tests/fixtures/curate');

const file = (slug: string) => readFileSync(path.join(DIR, `${slug}.yaml`), 'utf8');
const row = (page: Page, id: string): Locator =>
  page.locator(`[data-testid="track-row"][data-track-id="${id}"]`);

/** Previews are mocked (no Deezer in tests); returns the ids the page asked for. */
async function mockPreviews(page: Page) {
  const asked: string[] = [];
  await page.route('**/api/previews*', async (route) => {
    const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
    asked.push(...ids);
    await route.fulfill({ json: { previews: {}, missing: ids, cached: [] } });
  });
  return asked;
}

test.describe('curation UI (astro dev, temp fixtures)', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'chromium' || !!process.env.E2E_BASE_URL,
      'needs the local dev server, chromium only',
    );
    cpSync(FIXTURES, DIR, { recursive: true });
    await mockPreviews(page);
  });

  async function open(page: Page, slug = 'deep-house', autoplay = false) {
    await page.addInitScript(
      (on) => localStorage.setItem('houser-curate-autoplay', on),
      autoplay ? '1' : '0',
    );
    await page.goto(`${DEV}/dev/curate/${slug}`);
    await expect(page.getByTestId('track-row').first()).toBeVisible({ timeout: 30_000 });
  }

  test('the index shows approved/10 per subgenre', async ({ page }) => {
    await page.goto(`${DEV}/dev/curate`);
    const deep = page.getByTestId('curate-row').filter({ hasText: 'Deep House' });
    await expect(deep).toContainText('1/10');
    await expect(deep.getByRole('link', { name: 'Deep House' })).toHaveAttribute(
      'href',
      '/dev/curate/deep-house',
    );
    await expect(page.getByTestId('curate-row')).toHaveCount(2);
    await expect(page.getByTestId('curate-total')).toContainText('1 approved of 20');
  });

  test('a row shows play button, BPM and labels; the header shows the counts', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 1/10');
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 1');
    const alpha = row(page, 'alpha-one');
    await expect(alpha.getByRole('button', { name: /Play preview: Alpha One/ })).toBeVisible();
    await expect(alpha.getByTestId('bpm')).toHaveText('119.5 BPM');
    await expect(row(page, 'gamma-three').getByTestId('bpm')).toHaveText('BPM unknown');
    await expect(row(page, 'delta-four')).toContainText('curator: deep-house 0.85');
    await expect(row(page, 'delta-four')).toContainText('discogs: deep-house 1');
    await expect(alpha).toHaveAttribute('aria-current', 'true');
  });

  test('A approves, R rejects, J/K move; the YAML changes minimally', async ({ page }) => {
    await open(page);
    const before = file('deep-house');

    await page.keyboard.press('a');
    await expect(row(page, 'alpha-one')).toHaveAttribute('data-status', 'approved');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 2/10');
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 2');
    // Moved on to the next candidate.
    await expect(row(page, 'beta-two')).toHaveAttribute('aria-current', 'true');

    await page.keyboard.press('r');
    await expect(row(page, 'beta-two')).toHaveAttribute('data-status', 'rejected');
    await expect(row(page, 'gamma-three')).toHaveAttribute('aria-current', 'true');

    await page.keyboard.press('k');
    await expect(row(page, 'beta-two')).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('j');
    await expect(row(page, 'gamma-three')).toHaveAttribute('aria-current', 'true');

    const after = file('deep-house');
    expect(after).toContain('# a hand-written comment between entries');
    expect(after.startsWith(before.slice(0, before.indexOf('tracks:')))).toBe(true);
    // Three lines more (`labels: []` became a one-item list); the unit tests pin the exact lines.
    expect(after.split('\n').length - before.split('\n').length).toBe(3);
    const ids = (t: string) => [...t.matchAll(/^ {2}- id: (.+)$/gm)].map((m) => m[1]);
    expect(ids(after)).toEqual(ids(before));
    expect(after).toContain('status: approved');
    expect(after.slice(after.indexOf('tracks:')).match(/status: rejected/g)).toHaveLength(2);
  });

  test('dragging the confidence slider keeps the page and sets the label', async ({ page }) => {
    await open(page);
    const slider = row(page, 'alpha-one').locator('[data-field="confidence"]');
    await slider.fill('0.8');
    // Regression: the page used to disappear (unhandled error in the change handler).
    await expect(row(page, 'alpha-one').locator('output')).toHaveText('0.80');
    await expect(page.getByTestId('track-row')).toHaveCount(5);
    await slider.press('ArrowRight');
    await expect(row(page, 'alpha-one').locator('output')).toHaveText('0.85');
    await row(page, 'alpha-one')
      .getByRole('button', { name: /Approve/ })
      .click();
    await expect(row(page, 'alpha-one')).toHaveAttribute('data-status', 'approved');
    expect(file('deep-house')).toMatch(/confidence: 0\.85\n {8}source: curator/);
  });

  test('the confidence slider (and [ ] keys) set the curator label', async ({ page }) => {
    await open(page);
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await expect(row(page, 'alpha-one').locator('output')).toHaveText('0.80');
    await page.keyboard.press('a');
    await expect(row(page, 'alpha-one')).toHaveAttribute('data-status', 'approved');
    expect(file('deep-house')).toMatch(
      /subgenre: deep-house\n {8}confidence: 0\.8\n {8}source: curator/,
    );
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 2');

    // Below the D17 floor: approved, but not game-eligible.
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await expect(row(page, 'beta-two').locator('output')).toHaveText('0.80');
    await page.keyboard.press('[');
    await expect(row(page, 'beta-two').locator('output')).toHaveText('0.75');
    await page.keyboard.press('a');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 3/10');
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 2');
    await expect(row(page, 'beta-two')).toContainText('not game-eligible');
  });

  test('"Belongs to" moves the track to the other subgenre', async ({ page }) => {
    await open(page);
    await page.keyboard.press('m');
    await expect(row(page, 'alpha-one').locator('[data-field="belongs"]')).toBeFocused();
    await row(page, 'alpha-one').locator('[data-field="belongs"]').selectOption('afro-house');

    await expect(row(page, 'alpha-one')).toHaveCount(0);
    await expect(row(page, 'beta-two')).toHaveAttribute('aria-current', 'true');
    expect(file('deep-house')).not.toContain('alpha-one');
    const afro = file('afro-house');
    expect(afro).toContain('id: alpha-one');
    expect(afro).toContain('subgenre: afro-house');
    expect(afro.indexOf('zeta-six')).toBeLessThan(afro.indexOf('alpha-one'));

    await page.goto(`${DEV}/dev/curate/afro-house`);
    await expect(row(page, 'alpha-one')).toHaveAttribute('data-status', 'candidate');
    await expect(row(page, 'alpha-one')).toContainText('curator: afro-house 0.9');
  });

  test('N edits notes (Enter saves), U undoes, filters hide decided rows', async ({ page }) => {
    await open(page);
    await page.keyboard.press('n');
    const notes = row(page, 'alpha-one').locator('[data-field="notes"]');
    await expect(notes).toBeFocused();
    // Letters typed in the field are not shortcuts.
    await notes.fill('warm, a bit long: great pads');
    await page.keyboard.press('Enter');
    await expect.poll(() => file('deep-house')).toContain("notes: 'warm, a bit long: great pads'");
    await expect(page.getByTestId('track-row')).toHaveCount(5);

    await page.keyboard.press('a');
    await expect(row(page, 'alpha-one')).toHaveAttribute('data-status', 'approved');
    await page.keyboard.press('k');
    await page.keyboard.press('u');
    await expect(row(page, 'alpha-one')).toHaveAttribute('data-status', 'candidate');
    expect(file('deep-house')).not.toContain('confidence: 0.9');

    await page.getByLabel('Show').selectOption('todo');
    await expect(page.getByTestId('track-row')).toHaveCount(3);
    await page.getByLabel('Show').selectOption('rejected');
    await expect(page.getByTestId('track-row')).toHaveCount(1);
    await expect(row(page, 'epsilon-five')).toBeVisible();
  });

  test('Space plays the selected track', async ({ page }) => {
    const asked = await mockPreviews(page);
    await open(page);
    await page.keyboard.press('Space');
    await expect.poll(() => asked).toContain('dz:1001');
  });

  test('moving auto-plays the new selection when enabled', async ({ page }) => {
    const asked = await mockPreviews(page);
    await open(page, 'deep-house', true);
    await page.keyboard.press('j');
    await expect.poll(() => asked).toContain('dz:1002');
  });

  test('"/" opens Add a track; a search hit is added as a candidate and selected', async ({
    page,
  }) => {
    await open(page);
    await page.keyboard.press('/');
    const input = page.locator('#curate-add-input');
    await expect(input).toBeFocused();
    await input.fill('Artist H - handpicked');
    await page.keyboard.press('Enter');

    const hit = page.locator('[data-testid="add-hit"][data-deezer-id="7001"]');
    await expect(hit).toContainText('Handpicked Groove');
    await expect(hit).toContainText('Fixture LP');
    await expect(hit.getByRole('button', { name: /Play preview/ })).toBeVisible();
    await hit.getByRole('button', { name: 'Add as candidate' }).click();

    await expect(hit).toContainText('Already in deep-house (candidate)');
    const added = row(page, 'artist-h-handpicked-groove');
    await expect(added).toHaveAttribute('data-status', 'candidate');
    await expect(added).toHaveAttribute('aria-current', 'true');
    await expect(added.getByTestId('bpm')).toHaveText('120.5 BPM');
    await expect(page.getByTestId('track-row')).toHaveCount(6);
    const text = file('deep-house');
    expect(text).toContain('id: artist-h-handpicked-groove');
    expect(text).toContain('notes: Added by hand');
    // Appended after the existing entries, which are untouched.
    expect(text.startsWith(readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8'))).toBe(
      true,
    );
  });

  test('Add & approve from a Deezer link writes a curator label', async ({ page }) => {
    await open(page);
    await page.keyboard.press('/');
    await page.locator('#curate-add-input').fill('https://www.deezer.com/en/track/7001');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /Add & approve/ }).click();

    await expect(row(page, 'artist-h-handpicked-groove')).toHaveAttribute(
      'data-status',
      'approved',
    );
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 2/10');
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 2');
    expect(file('deep-house')).toMatch(
      /subgenre: deep-house\n {8}confidence: 0\.9\n {8}source: curator/,
    );
  });

  test('Add a track refuses duplicates, previewless tracks and Spotify links', async ({ page }) => {
    await open(page);
    await page.keyboard.press('/');
    const input = page.locator('#curate-add-input');

    await input.fill('alpha one');
    await page.keyboard.press('Enter');
    const dup = page.locator('[data-testid="add-hit"][data-deezer-id="1001"]');
    await expect(dup).toContainText('Already in deep-house (candidate)');
    await expect(dup.getByRole('button', { name: /Add/ })).toHaveCount(0);

    await input.fill('GBKQU2380702');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('add-hit')).toContainText('No preview: cannot be added');

    await input.fill('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('status').filter({ hasText: 'Spotify links cannot be read' }),
    ).toBeVisible();
    expect(file('deep-house')).toBe(readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8'));
  });

  test('dev API: rejects other origins and non-JSON without writing', async ({ request }) => {
    const before = file('deep-house');
    const body = { id: 'alpha-one', action: { type: 'reject' } };
    const evil = await request.post(`${DEV}/api/dev/curate/deep-house`, {
      data: body,
      headers: { Origin: 'https://evil.example' },
    });
    expect(evil.status()).toBe(403);
    const evilAdd = await request.post(`${DEV}/api/dev/curate/deep-house/tracks`, {
      data: { deezer_id: 7001 },
      headers: { Origin: 'https://evil.example' },
    });
    expect(evilAdd.status()).toBe(403);
    const text = await request.post(`${DEV}/api/dev/curate/deep-house`, {
      data: JSON.stringify(body),
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(text.status()).toBe(415);
    expect(file('deep-house')).toBe(before);
  });
});

// --------------------------------------------------------------- production build

test.describe('production build has no curation routes', () => {
  test.skip(!!process.env.E2E_BASE_URL, 'inspects the local dist/ folder');

  const MARKERS = [
    '/dev/curate',
    '/api/dev/curate',
    'HOUSER_CURATE_DIR',
    'houser-curate-dev',
    'CurateSubgenre',
    'CurateIndex',
  ];

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  }

  test('dist/ has no curate files and no curate code', () => {
    const dist = path.resolve('dist');
    expect(existsSync(dist), 'run `pnpm build` first').toBe(true);
    const files = walk(dist);
    expect(files.length).toBeGreaterThan(0);

    const named = files.filter((f) =>
      /(^|[\\/_.-])curate([\\/_.-]|$)/i.test(path.relative(dist, f)),
    );
    expect(named).toEqual([]);

    const textual = files.filter((f) => /\.(html|m?js|json|css|map|txt|xml)$/.test(f));
    const hits = textual.flatMap((f) => {
      const text = readFileSync(f, 'utf8');
      return MARKERS.filter((m) => text.includes(m)).map((m) => `${path.relative(dist, f)}: ${m}`);
    });
    expect(hits).toEqual([]);
  });

  test('the built site answers 404 for the pages and the API', async ({ request, baseURL }) => {
    for (const p of [
      '/dev/curate',
      '/dev/curate/',
      '/dev/curate/deep-house',
      '/api/dev/curate',
      '/api/dev/curate/deep-house',
    ]) {
      const res = await request.get(`${baseURL}${p}`);
      expect(res.status(), p).toBe(404);
    }
    const post = await request.post(`${baseURL}/api/dev/curate/deep-house`, {
      data: { id: 'x', action: { type: 'reject' } },
    });
    expect([404, 405]).toContain(post.status());
  });
});
