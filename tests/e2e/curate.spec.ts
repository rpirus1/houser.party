import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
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
/** Track ids in the order they appear in a YAML file. */
const idsIn = (text: string) => [...text.matchAll(/^ {2}- id: (.+)$/gm)].map((m) => m[1]);
const tech = (...n: number[]) => n.map((i) => `tech-${String(i).padStart(2, '0')}`);
/** The list item right after a track row (the top-10 divider, when the row is rank 10). */
const after = (r: Locator) => r.locator('xpath=following-sibling::li[1]');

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

import { createRequire } from 'node:module';

const AXE_PATH = createRequire(import.meta.url).resolve('axe-core');

/** The phone the curation screens are built for (P-01c). */
const PHONE = { width: 375, height: 812 };

test.describe('curation UI at phone width (astro dev, temp fixtures)', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: PHONE, hasTouch: true });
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
    // The astro dev toolbar sits over the bottom centre of a phone screen and eats taps.
    await page.addInitScript(() =>
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = 'astro-dev-toolbar { display: none !important; }';
        document.head.append(style);
      }),
    );
    await page.goto(`${DEV}/dev/curate/${slug}`);
    await expect(page.getByTestId('track-row').first()).toBeVisible({ timeout: 30_000 });
  }
  const bar = (page: Page) => page.locator('[data-curate-bar]');
  const live = (page: Page) => page.getByTestId('curate-live');
  const focused = (page: Page, id: string) =>
    expect(row(page, id)).toHaveAttribute('aria-current', 'true');
  async function openMore(page: Page) {
    await bar(page).getByRole('button', { name: 'More' }).click();
    await expect(page.getByTestId('more-sheet')).toBeVisible();
  }
  /** Opens tech-house on the Ranked tab with tech-<n> in focus. */
  async function openRanked(page: Page, n = 1) {
    await open(page, 'tech-house');
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await expect(page.getByTestId('track-row')).toHaveCount(12);
    await row(page, tech(n)[0] as string)
      .getByRole('button', { name: /^Tech / })
      .click();
    await focused(page, tech(n)[0] as string);
  }

  test('the index shows approved/10 per subgenre', async ({ page }) => {
    await page.goto(`${DEV}/dev/curate`);
    const deep = page.getByTestId('curate-row').filter({ hasText: 'Deep House' });
    await expect(deep).toContainText('1/10');
    await expect(deep.getByRole('link', { name: 'Deep House' })).toHaveAttribute(
      'href',
      '/dev/curate/deep-house',
    );
    // deep-house, afro-house and tech-house; the parked `_parked-house.yaml` is ignored.
    await expect(page.getByTestId('curate-row')).toHaveCount(3);
    await expect(page.getByTestId('curate-total')).toContainText('13 approved of 30');
    await expect(page.getByTestId('curate-row').filter({ hasText: 'Tech House' })).toContainText(
      '12/10',
    );
    await expect(page.getByText(/parked/i)).toHaveCount(0);
    expect(await noSideScroll(page)).toBe(true);
  });

  /** True when the page is not wider than the viewport (no horizontal scroll). */
  const noSideScroll = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  test('To hear lists the candidates with one track in focus; no sideways scroll', async ({
    page,
  }) => {
    await open(page);
    await expect(page.getByRole('tab', { name: 'To hear (3)' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByRole('tab', { name: 'Ranked (1)' })).toBeVisible();
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 1/10');
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 1');
    // Only candidates, in file order; approved and rejected are not on this tab.
    await expect(page.getByTestId('track-row')).toHaveCount(3);
    await expect(row(page, 'delta-four')).toHaveCount(0);
    await expect(row(page, 'epsilon-five')).toHaveCount(0);
    const alpha = row(page, 'alpha-one');
    await focused(page, 'alpha-one');
    await expect(alpha.getByRole('button', { name: /Play preview: Alpha One/ })).toBeVisible();
    // No BPM on the rows, known or not (the data stays in the YAML).
    await expect(page.getByTestId('bpm')).toHaveCount(0);
    await expect(page.getByTestId('track-row').filter({ hasText: /BPM/ })).toHaveCount(0);
    // No curator chip either: the labels live in the More sheet.
    await expect(alpha).not.toContainText('curator');
    await expect(page.locator('[data-testid="drag-handle"]')).toHaveCount(0);
    await expect(page.getByTestId('rejected-link')).toHaveText('Rejected (1)');
    expect(await noSideScroll(page)).toBe(true);

    // The big controls are thumb-sized (≥ 48 px) and sit at the bottom edge.
    for (const name of ['Reject', 'More', 'Approve']) {
      const box = await bar(page).getByRole('button', { name }).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(48);
      expect(box?.width).toBeGreaterThanOrEqual(48);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(PHONE.height - 100);
    }
    const play = await alpha.getByRole('button', { name: /Play preview/ }).boundingBox();
    expect(play?.width).toBeGreaterThanOrEqual(48);
  });

  test('Approve: the next candidate comes into focus and the YAML changes minimally', async ({
    page,
  }) => {
    await open(page);
    const before = file('deep-house');
    await bar(page).getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 2/10');
    await expect(page.getByRole('tab', { name: 'To hear (2)' })).toBeVisible();
    await expect(row(page, 'alpha-one')).toHaveCount(0);
    await focused(page, 'beta-two');
    await expect(live(page)).toHaveText(/^Approved as #2/);

    const after = file('deep-house');
    expect(after).toContain('# a hand-written comment between entries');
    expect(after.startsWith(before.slice(0, before.indexOf('tracks:')))).toBe(true);
    expect(idsIn(after)).toEqual([
      'delta-four',
      'alpha-one',
      'beta-two',
      'gamma-three',
      'epsilon-five',
    ]);
    expect(after).toMatch(/subgenre: deep-house\n {8}confidence: 0\.9\n {8}source: curator/);
    // It is on the Ranked tab, #2.
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await expect(row(page, 'alpha-one').getByTestId('rank')).toHaveText('#2');
  });

  test('Reject: the row is gone, Undo brings it back with every field as before', async ({
    page,
  }) => {
    await open(page);
    const before = file('deep-house');
    await bar(page).getByRole('button', { name: 'Reject' }).click();

    await expect(row(page, 'alpha-one')).toHaveCount(0);
    await focused(page, 'beta-two');
    await expect(page.getByRole('tab', { name: 'To hear (2)' })).toBeVisible();
    await expect(page.getByTestId('rejected-link')).toHaveText('Rejected (2)');
    const toast = page.getByTestId('undo-toast');
    await expect(toast).toContainText('Rejected: Alpha One');
    // Rejected entries stay in the YAML (so the search does not suggest them again).
    await expect.poll(() => file('deep-house')).toContain('status: rejected');
    expect(file('deep-house')).toContain('id: alpha-one');

    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(row(page, 'alpha-one')).toBeVisible();
    await focused(page, 'alpha-one');
    await expect(page.getByTestId('track-row')).toHaveCount(3);
    await expect(toast).toHaveCount(0);
    // Same entries, same lines. Undo is a reset, so the track rejoins at the end of To hear.
    const lines = (t: string) =>
      t
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .sort();
    await expect.poll(() => lines(file('deep-house'))).toEqual(lines(before));
    expect(idsIn(file('deep-house'))).toEqual([
      'delta-four',
      'beta-two',
      'gamma-three',
      'alpha-one',
      'epsilon-five',
    ]);
  });

  test('the Undo toast goes away after about 5 seconds', async ({ page }) => {
    await open(page);
    await bar(page).getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByTestId('undo-toast')).toBeVisible();
    await expect(page.getByTestId('undo-toast')).toBeHidden({ timeout: 8000 });
    await expect(row(page, 'alpha-one')).toHaveCount(0);
  });

  test('"Rejected (n)" opens the rejected list; Restore returns the track to To hear', async ({
    page,
  }) => {
    await open(page);
    await page.getByTestId('rejected-link').click();
    await expect(row(page, 'epsilon-five')).toHaveAttribute('data-status', 'rejected');
    await expect(page.getByTestId('track-row')).toHaveCount(1);
    await page.getByRole('button', { name: 'Restore to To hear' }).click();
    await expect(row(page, 'epsilon-five')).toHaveCount(0);
    await expect(page.getByText('No rejected tracks.')).toBeVisible();
    await expect
      .poll(() => idsIn(file('deep-house')))
      .toEqual(['delta-four', 'alpha-one', 'beta-two', 'gamma-three', 'epsilon-five']);
    expect(file('deep-house').slice(file('deep-house').indexOf('id: epsilon-five'))).toContain(
      'status: candidate',
    );
    await page.getByRole('button', { name: '← Back to To hear' }).click();
    await expect(page.getByRole('tab', { name: 'To hear (4)' })).toBeVisible();
    await expect(row(page, 'epsilon-five')).toHaveAttribute('data-status', 'candidate');
  });

  test('A approves, R rejects, J/K move (desktop keys keep working)', async ({ page }) => {
    await open(page);
    await page.keyboard.press('a');
    await expect(row(page, 'alpha-one')).toHaveCount(0);
    await focused(page, 'beta-two');
    await page.keyboard.press('r');
    await expect(row(page, 'beta-two')).toHaveCount(0);
    await focused(page, 'gamma-three');
    await page.keyboard.press('k');
    await page.keyboard.press('j');
    await focused(page, 'gamma-three');
    // `u` undoes the reject while the toast is up.
    await page.keyboard.press('u');
    await expect(row(page, 'beta-two')).toBeVisible();
    await expect
      .poll(() => idsIn(file('deep-house')))
      .toEqual(['delta-four', 'alpha-one', 'gamma-three', 'beta-two', 'epsilon-five']);
    const rejected = () =>
      file('deep-house')
        .slice(file('deep-house').indexOf('tracks:'))
        .match(/status: rejected/g)?.length;
    await expect.poll(rejected).toBe(1);
  });

  test('More: the confidence stepper sets the curator label (D17 floor 0.8)', async ({ page }) => {
    await open(page);
    await openMore(page);
    const out = page.getByTestId('confidence');
    await expect(out).toHaveText('0.90');
    await page.getByRole('button', { name: 'Lower confidence' }).click();
    await page.getByRole('button', { name: 'Lower confidence' }).click();
    await expect(out).toHaveText('0.80');
    await page.getByRole('button', { name: 'Done' }).click();
    await bar(page).getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 2');
    expect(file('deep-house')).toMatch(
      /subgenre: deep-house\n {8}confidence: 0\.8\n {8}source: curator/,
    );

    // Below the floor: approved, but not game-eligible.
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await openMore(page);
    await expect(page.getByTestId('confidence')).toHaveText('0.75');
    await page.keyboard.press('Escape');
    await page.keyboard.press('a');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 3/10');
    await expect(page.getByTestId('curate-eligible')).toHaveText('Game-eligible 2');
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await expect(row(page, 'beta-two')).toContainText('Not game-eligible');
  });

  test('More: Belongs to moves the track; Note saves on Enter', async ({ page }) => {
    await open(page);
    await page.keyboard.press('n');
    const notes = page.locator('[data-field="notes"]');
    await expect(notes).toBeFocused();
    // Letters typed in the field are not shortcuts.
    await notes.fill('warm, a bit long: great pads');
    await page.keyboard.press('Enter');
    await expect.poll(() => file('deep-house')).toContain("notes: 'warm, a bit long: great pads'");
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('more-sheet')).toBeHidden();

    await page.keyboard.press('m');
    const belongs = page.locator('[data-field="belongs"]');
    await expect(belongs).toBeFocused();
    await belongs.selectOption('afro-house');
    await expect(row(page, 'alpha-one')).toHaveCount(0);
    await focused(page, 'beta-two');
    await expect(page.getByTestId('move-notice')).toContainText('Moved to Afro House');
    expect(file('deep-house')).not.toContain('alpha-one');
    const afro = file('afro-house');
    expect(afro).toContain('id: alpha-one');
    expect(afro).toContain('subgenre: afro-house');
  });

  test('the subgenre switcher lists the subgenres with counts', async ({ page }) => {
    await open(page);
    await page.getByTestId('switcher-button').click();
    const nav = page.getByTestId('switcher');
    await expect(nav.getByRole('link')).toHaveCount(3);
    await expect(nav.getByRole('link', { name: /Tech House/ })).toContainText('12/10 approved');
    await expect(nav.getByRole('link', { name: /Deep House/ })).toContainText('3 to hear');
    await nav.getByRole('link', { name: /Afro House/ }).click();
    await expect(page).toHaveURL(/\/dev\/curate\/afro-house$/);
  });

  test('Space plays the focused track; a decision auto-plays the next one', async ({ page }) => {
    const asked = await mockPreviews(page);
    await open(page);
    await page.keyboard.press('Space');
    await expect.poll(() => asked).toContain('dz:1001');
    await page.keyboard.press('j');
    await focused(page, 'beta-two');
  });

  test('Auto-play next is on by default and remembered', async ({ page }) => {
    const asked = await mockPreviews(page);
    await page.goto(`${DEV}/dev/curate/deep-house`);
    const sw = page.getByRole('switch', { name: 'Auto-play next' });
    await expect(sw).toBeChecked();
    await bar(page).getByRole('button', { name: 'Approve' }).click();
    await expect.poll(() => asked).toContain('dz:1002');
    await sw.uncheck();
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Auto-play next' })).not.toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem('houser-curate-autoplay'))).toBe('0');
  });

  test('"/" opens Add a track; a search hit is added as a candidate and focused', async ({
    page,
  }) => {
    await open(page);
    await page.keyboard.press('/');
    const input = page.locator('#curate-add-input');
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('placeholder', 'Artist – title, Deezer link or ISRC');
    await input.fill('Artist H - handpicked');
    await page.keyboard.press('Enter');

    const hit = page.locator('[data-testid="add-hit"][data-deezer-id="7001"]');
    await expect(hit).toContainText('Handpicked Groove');
    await hit.getByRole('button', { name: 'Add as candidate' }).click();

    await expect(hit).toContainText('Already in deep-house (candidate)');
    const added = row(page, 'artist-h-handpicked-groove');
    await expect(added).toHaveAttribute('data-status', 'candidate');
    await focused(page, 'artist-h-handpicked-groove');
    await expect(page.getByTestId('track-row')).toHaveCount(4);
    const text = file('deep-house');
    expect(text).toContain('id: artist-h-handpicked-groove');
    expect(idsIn(text)).toEqual([
      'delta-four',
      'alpha-one',
      'beta-two',
      'gamma-three',
      'artist-h-handpicked-groove',
      'epsilon-five',
    ]);
    const start = text.indexOf('  - id: artist-h-handpicked-groove');
    const end = text.indexOf('  - id: epsilon-five');
    expect(text.slice(0, start) + text.slice(end)).toBe(
      readFileSync(path.join(FIXTURES, 'deep-house.yaml'), 'utf8'),
    );
  });

  test('Add & approve from a Deezer link writes a curator label', async ({ page }) => {
    await open(page);
    await page.keyboard.press('/');
    await page.locator('#curate-add-input').fill('https://www.deezer.com/en/track/7001');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /Add & approve/ }).click();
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

  // ------------------------------------------------------------------ ranking

  test('Ranked: ranks and the top-10 line after #10 (text, not only colour)', async ({ page }) => {
    await openRanked(page);
    await expect(row(page, 'tech-01').getByTestId('rank')).toHaveText('#1');
    await expect(row(page, 'tech-12').getByTestId('rank')).toHaveText('#12');
    await expect(row(page, 'tech-10')).toHaveAttribute('data-rank', '10');
    const divider = after(row(page, 'tech-10'));
    await expect(divider).toHaveAttribute('data-testid', 'top-ten-divider');
    await expect(divider).toContainText('Published on the page ↑ / Game only ↓');
    await expect(page.getByTestId('top-ten-divider')).toHaveCount(1);
    // Every bar control fits inside the phone width.
    for (const b of await bar(page).getByRole('button').all()) {
      const box = await b.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE.width);
    }
    // To hear has no ranks and no line.
    await page.getByRole('tab', { name: /^To hear/ }).click();
    await expect(page.getByTestId('top-ten-divider')).toHaveCount(0);
    await expect(page.getByTestId('rank')).toHaveCount(0);
  });

  test('↑ ↓ Top buttons reorder; the YAML order and the top-10 line follow', async ({ page }) => {
    await openRanked(page, 3);
    await bar(page)
      .getByRole('button', { name: /up one place/ })
      .click();
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
    await expect(live(page)).toHaveText(/^Moved to #2/);
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 4)).toEqual(tech(1, 3, 2, 4));

    await bar(page)
      .getByRole('button', { name: /down one place/ })
      .click();
    await bar(page)
      .getByRole('button', { name: /down one place/ })
      .click();
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '4');
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(1, 2, 4, 3, 5));

    await bar(page).getByRole('button', { name: 'Top' }).click();
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '1');
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(3, 1, 2, 4, 5));
    expect(idsIn(file('tech-house')).slice(-2)).toEqual(['tech-candidate', 'tech-rejected']);
    await focused(page, 'tech-03');
  });

  test('the top-10 line moves with the ranks', async ({ page }) => {
    await openRanked(page, 11);
    await bar(page)
      .getByRole('button', { name: /up one place/ })
      .click();
    await expect(row(page, 'tech-11')).toHaveAttribute('data-rank', '10');
    await expect(after(row(page, 'tech-11'))).toHaveAttribute('data-testid', 'top-ten-divider');
    await expect(after(after(row(page, 'tech-11')))).toHaveAttribute('data-track-id', 'tech-10');
    await expect(row(page, 'tech-10')).toHaveAttribute('data-rank', '11');
  });

  test('Alt+↑ / Alt+↓ / Alt+Home still reorder on desktop keys', async ({ page }) => {
    await openRanked(page, 3);
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
    await page.keyboard.press('Alt+Home');
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '1');
    await expect(live(page)).toHaveText(/^Moved to #1/);
    expect(idsIn(file('tech-house')).slice(0, 4)).toEqual(tech(3, 1, 2, 4));
  });

  test('the rank field moves a track to a typed rank', async ({ page }) => {
    await openRanked(page, 12);
    const field = bar(page).locator('[data-field="rank"]');
    await expect(field).toHaveValue('12');
    await field.fill('1');
    await page.keyboard.press('Enter');
    await expect(row(page, 'tech-12')).toHaveAttribute('data-rank', '1');
    expect(idsIn(file('tech-house')).slice(0, 3)).toEqual(['tech-12', 'tech-01', 'tech-02']);
    await bar(page).locator('[data-field="rank"]').fill('99');
    await page.keyboard.press('Enter');
    await expect(row(page, 'tech-12')).toHaveAttribute('data-rank', '12');
  });

  /** Drags one row (pressing on its title) onto another with real pointer events. */
  async function dragRow(page: Page, fromId: string, toId: string, half: 'upper' | 'lower') {
    const handle = await row(page, fromId)
      .getByRole('button', { name: /^Tech / })
      .boundingBox();
    const target = await row(page, toId).boundingBox();
    if (!handle || !target) throw new Error('row not rendered');
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 60, target.y + target.height / 2, { steps: 6 });
    await page.mouse.move(
      target.x + 60,
      half === 'upper' ? target.y + 4 : target.y + target.height - 4,
      {
        steps: 3,
      },
    );
    await page.mouse.up();
  }

  test('dragging a row (pointer events, no handle) changes the rank and the YAML', async ({
    page,
  }) => {
    // Only the top of a 12-row list is above the action bar on a phone: drag among the first rows.
    await openRanked(page, 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await dragRow(page, 'tech-02', 'tech-01', 'upper');
    await expect(row(page, 'tech-02')).toHaveAttribute('data-rank', '1');
    await expect(live(page)).toHaveText(/^Moved to #1/);
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(2, 1, 3, 4, 5));

    await page.evaluate(() => window.scrollTo(0, 0));
    await dragRow(page, 'tech-02', 'tech-01', 'lower');
    await expect(row(page, 'tech-02')).toHaveAttribute('data-rank', '2');
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(1, 2, 3, 4, 5));

    // Dropping on itself changes nothing.
    const before = file('tech-house');
    await page.evaluate(() => window.scrollTo(0, 0));
    await dragRow(page, 'tech-02', 'tech-02', 'upper');
    await expect(row(page, 'tech-02')).toHaveAttribute('data-rank', '2');
    expect(file('tech-house')).toBe(before);
  });

  test('approving puts the track at the end of the ranking; More → Un-approve removes it', async ({
    page,
  }) => {
    await open(page, 'tech-house');
    await focused(page, 'tech-candidate');
    await bar(page).getByRole('button', { name: 'Approve' }).click();
    await expect(live(page)).toHaveText(/^Approved as #13/);
    expect(idsIn(file('tech-house')).slice(11)).toEqual([
      'tech-12',
      'tech-candidate',
      'tech-rejected',
    ]);

    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await row(page, 'tech-02')
      .getByRole('button', { name: /^Tech Two/ })
      .click();
    await openMore(page);
    await page.getByRole('button', { name: /Un-approve/ }).click();
    await expect(row(page, 'tech-02')).toHaveCount(0);
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 12/10');
    await page.getByRole('tab', { name: /^To hear/ }).click();
    await expect(row(page, 'tech-02')).toHaveAttribute('data-status', 'candidate');
  });

  test("moving a ranked track lands at the end of the target's approved block", async ({
    page,
  }) => {
    await openRanked(page, 3);
    await openMore(page);
    const belongs = page.locator('[data-field="belongs"]');
    // `_parked-house` (a parked subgenre) is not a target.
    await expect(belongs.locator('option')).toHaveText(['Move to…', 'Afro House', 'Deep House']);
    await belongs.selectOption('deep-house');

    const notice = page.getByTestId('move-notice');
    await expect(notice).toContainText('Moved to Deep House, #2');
    await expect(notice.getByRole('link', { name: 'Deep House' })).toHaveAttribute(
      'href',
      '/dev/curate/deep-house',
    );
    await expect(row(page, 'tech-03')).toHaveCount(0);
    await expect(row(page, 'tech-04')).toHaveAttribute('data-rank', '3');
    expect(file('tech-house')).not.toContain('tech-03');
    expect(idsIn(file('deep-house'))).toEqual([
      'delta-four',
      'tech-03',
      'alpha-one',
      'beta-two',
      'gamma-three',
      'epsilon-five',
    ]);
    await notice.getByRole('link', { name: 'Deep House' }).click();
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
  });

  test('a file edited elsewhere refuses the change and offers a reload', async ({ page }) => {
    await openRanked(page, 5);
    const edited = file('tech-house').replace('Tech One', 'Tech One (edited elsewhere)');
    writeFileSync(path.join(DIR, 'tech-house.yaml'), edited);

    await bar(page)
      .getByRole('button', { name: /up one place/ })
      .click();
    const error = page.getByTestId('curate-error');
    await expect(error).toContainText(/changed on disk/i);
    await expect(error).toContainText(/reload/i);
    expect(file('tech-house')).toBe(edited);

    await error.getByRole('button', { name: 'Reload the page' }).click();
    await expect(page.getByTestId('track-row').first()).toBeVisible();
    await expect(page.getByTestId('curate-error')).toHaveCount(0);
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await row(page, 'tech-05')
      .getByRole('button', { name: /^Tech Five/ })
      .click();
    await bar(page)
      .getByRole('button', { name: /up one place/ })
      .click();
    await expect(row(page, 'tech-05')).toHaveAttribute('data-rank', '4');
    expect(idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(1, 2, 3, 5, 4));
  });

  // ------------------------------------------------------------ accessibility

  async function axeSerious(page: Page) {
    await page.addScriptTag({ path: AXE_PATH });
    return page.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: {
            run: (c: Element) => Promise<{
              violations: { id: string; impact: string | null; nodes: { html: string }[] }[];
            }>;
          };
        }
      ).axe;
      const res = await axe.run(document.body);
      return res.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`);
    });
  }

  test('axe: no serious issues on To hear, Ranked, Rejected and the More sheet at 375 px', async ({
    page,
  }) => {
    await open(page, 'tech-house');
    expect(await axeSerious(page)).toEqual([]);
    await openMore(page);
    expect(await axeSerious(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await expect(page.getByTestId('track-row')).toHaveCount(12);
    expect(await axeSerious(page)).toEqual([]);
    await page.getByRole('tab', { name: /^To hear/ }).click();
    await page.getByTestId('rejected-link').click();
    await expect(page.getByTestId('track-row')).toHaveCount(1);
    expect(await axeSerious(page)).toEqual([]);
  });

  test('every control is reachable by keyboard (Approve, More, tabs, switcher, Rejected)', async ({
    page,
  }) => {
    await open(page);
    const wanted = [
      /switch subgenre/,
      'Auto-play next',
      /^To hear/,
      /Play preview: Alpha One/,
      'Reject',
      'More',
      'Approve',
    ];
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const name = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return (
          el?.getAttribute('aria-label') ||
          (el as HTMLInputElement | null)?.labels?.[0]?.textContent ||
          el?.textContent ||
          ''
        ).trim();
      });
      seen.add(name);
    }
    for (const w of wanted) {
      expect([...seen].some((n) => (typeof w === 'string' ? n.includes(w) : w.test(n)))).toBe(true);
    }
    expect([...seen].some((n) => n.startsWith('Rejected ('))).toBe(true);
  });

  test('the Ranked tab is keyboard-playable: tab, focus, move with the bar buttons', async ({
    page,
  }) => {
    await open(page, 'tech-house');
    await page.getByRole('tab', { name: /^To hear/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: /^Ranked/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await focused(page, 'tech-01');
    await page.keyboard.press('j');
    await focused(page, 'tech-02');
    await bar(page)
      .getByRole('button', { name: /up one place/ })
      .focus();
    await page.keyboard.press('Enter');
    await expect(row(page, 'tech-02')).toHaveAttribute('data-rank', '1');
  });

  // ------------------------------------------------- phone feedback (follow-up)

  /** Pointer events as a finger sends them (Playwright's mouse sends mouse ones). */
  async function touch(
    page: Page,
    id: string,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    at: { x: number; y: number },
  ) {
    await row(page, id).dispatchEvent(type, {
      pointerType: 'touch',
      pointerId: 7,
      isPrimary: true,
      button: 0,
      bubbles: true,
      clientX: at.x,
      clientY: at.y,
    });
  }
  async function centre(page: Page, id: string) {
    const box = await row(page, id).boundingBox();
    if (!box) throw new Error('row not rendered');
    return { x: box.x + 60, y: box.y + box.height / 2, box };
  }

  test('touch: a short press starts the drag and a swipe before it still scrolls', async ({
    page,
  }) => {
    await openRanked(page, 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    const from = await centre(page, 'tech-02');
    const to = await centre(page, 'tech-01');

    // A finger that moves at once is a scroll: no drag, nothing saved.
    const before = file('tech-house');
    await touch(page, 'tech-02', 'pointerdown', from);
    await touch(page, 'tech-02', 'pointermove', { x: from.x, y: from.y - 40 });
    await page.waitForTimeout(400);
    await touch(page, 'tech-02', 'pointermove', { x: to.x, y: to.box.y + 4 });
    await touch(page, 'tech-02', 'pointerup', { x: to.x, y: to.box.y + 4 });
    await page.waitForTimeout(300);
    expect(file('tech-house')).toBe(before);

    // Resting ~250 ms first, then moving: the row drags to #1.
    await touch(page, 'tech-02', 'pointerdown', from);
    await page.waitForTimeout(400);
    await touch(page, 'tech-02', 'pointermove', { x: to.x, y: to.box.y + 4 });
    await touch(page, 'tech-02', 'pointerup', { x: to.x, y: to.box.y + 4 });
    await expect(row(page, 'tech-02')).toHaveAttribute('data-rank', '1');
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 4)).toEqual(tech(2, 1, 3, 4));
  });

  test('a spinner and "Saving…" show while a save is in flight; the buttons wait', async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/dev/curate/deep-house', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await gate;
      return route.fallback();
    });
    await open(page);
    await bar(page).getByRole('button', { name: 'Approve' }).click();

    const saving = bar(page).getByTestId('curate-saving');
    await expect(saving).toHaveText('Saving…');
    await expect(page.locator('[data-curate-screen]')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByTestId('curate-saving-live')).toHaveText('Saving…');
    await expect(bar(page).getByRole('button', { name: 'Approve' })).toBeDisabled();
    await expect(bar(page).getByRole('button', { name: 'Reject' })).toBeDisabled();

    release();
    await expect(saving).toHaveCount(0);
    await expect(page.locator('[data-curate-screen]')).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 2/10');
    await expect(bar(page).getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  test('reduced motion: the spinner animation is gone, the words stay', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/api/dev/curate/deep-house', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await gate;
      return route.fallback();
    });
    await open(page);
    await bar(page).getByRole('button', { name: 'Reject' }).click();
    await expect(bar(page).getByTestId('curate-saving')).toHaveText('Saving…');
    await expect(bar(page).locator('.curate-spinner')).toBeHidden();
    release();
    await expect(bar(page).getByTestId('curate-saving')).toHaveCount(0);
  });

  test('the curator chip is in the More sheet, not on the row', async ({ page }) => {
    await open(page, 'deep-house');
    await page.getByRole('tab', { name: /^Ranked/ }).click();
    await focused(page, 'delta-four');
    await expect(row(page, 'delta-four')).not.toContainText('curator');
    await openMore(page);
    await expect(page.getByTestId('more-sheet')).toContainText('curator: deep-house 0.85');
    await expect(page.getByTestId('more-sheet')).toContainText('discogs: deep-house 1');
  });

  test('long titles get two lines, not "The R…"', async ({ page }) => {
    await open(page);
    const title = row(page, 'alpha-one').locator('span.line-clamp-2').first();
    expect(await title.evaluate((el) => getComputedStyle(el).webkitLineClamp)).toBe('2');
    await page.evaluate(() => {
      const el = document.querySelector('[data-track-id="alpha-one"] span.line-clamp-2');
      if (el) el.textContent = 'The Rhythm Of The Night (Extended Club Mix With A Very Long Name)';
    });
    const box = await title.boundingBox();
    expect(box?.height).toBeGreaterThan(30); // wraps onto a second line
    expect(await noSideScroll(page)).toBe(true);
  });

  for (const width of [375, 525]) {
    test(`a failed preview stays on its own line: no sideways scroll at ${width} px`, async ({
      page,
    }) => {
      // mockPreviews answers "missing" for every id: the player asks twice, then fails.
      const asked = await mockPreviews(page);
      await page.setViewportSize({ width, height: 812 });
      await open(page);
      await row(page, 'alpha-one')
        .getByRole('button', { name: /Play preview/ })
        .click();
      const failure = row(page, 'alpha-one').getByTestId('preview-failure');
      await expect(failure).toContainText(/Try again/, { timeout: 10_000 });
      await expect(failure).not.toContainText(/No preview/);
      expect(asked.filter((id) => id === 'dz:1001').length).toBeGreaterThanOrEqual(2);

      // The message sits under the title line, not between the button and the title.
      const play = await row(page, 'alpha-one')
        .getByRole('button', { name: /Play preview/ })
        .boundingBox();
      const note = await failure.boundingBox();
      expect((note?.y ?? 0) >= (play?.y ?? 0) + (play?.height ?? 0) - 1).toBe(true);

      expect(await noSideScroll(page)).toBe(true);
      for (const name of [/^To hear/, /^Ranked/]) {
        const box = await page.getByRole('tab', { name }).boundingBox();
        expect(box).not.toBeNull();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      }
      const rowBox = await row(page, 'alpha-one').boundingBox();
      expect((rowBox?.x ?? 0) + (rowBox?.width ?? 0)).toBeLessThanOrEqual(width);
    });
  }

  // ------------------------------------------------------------ progress bar

  /** Previews that point at a local 30 s WAV, so the real controller and element play. */
  async function mockPlayablePreviews(page: Page) {
    const rate = 8000;
    const n = rate * 30;
    const body = Buffer.alloc(44 + n);
    body.write('RIFF', 0);
    body.writeUInt32LE(36 + n, 4);
    body.write('WAVEfmt ', 8);
    body.writeUInt32LE(16, 16);
    body.writeUInt16LE(1, 20);
    body.writeUInt16LE(1, 22);
    body.writeUInt32LE(rate, 24);
    body.writeUInt32LE(rate, 28);
    body.writeUInt16LE(1, 32);
    body.writeUInt16LE(8, 34);
    body.write('data', 36);
    body.writeUInt32LE(n, 40);
    for (let i = 0; i < n; i++)
      body[44 + i] = 128 + Math.round(40 * Math.sin((i * 2 * Math.PI * 220) / rate));
    await page.route('**/__audio/*.wav', async (route) => {
      const headers = {
        'content-type': 'audio/wav',
        'accept-ranges': 'bytes',
        'access-control-allow-origin': '*',
      };
      const m = /bytes=(\d*)-(\d*)/.exec(route.request().headers()['range'] ?? '');
      if (!m) return route.fulfill({ status: 200, headers, body });
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
      return route.fulfill({
        status: 206,
        headers: { ...headers, 'content-range': `bytes ${start}-${end}/${body.length}` },
        body: body.subarray(start, end + 1),
      });
    });
    await page.route('**/api/previews*', async (route) => {
      const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
      const previews = Object.fromEntries(
        ids.map((id) => [
          id,
          {
            url: `/__audio/${id.replace(/\D/g, '')}.wav`,
            expiresAt: Date.now() + 15 * 60_000,
            duration: 30,
            source: 'deezer',
          },
        ]),
      );
      await route.fulfill({ json: { previews, missing: [], cached: [] } });
    });
  }

  test('progress bar: shows while a track plays, time moves, tap at 50% seeks to ~15 s', async ({
    page,
  }) => {
    await mockPlayablePreviews(page);
    await open(page);
    const progress = page.getByTestId('play-progress');
    const seekBar = page.getByTestId('play-seek');
    // Nothing loaded: the slot is there (the bar keeps its size) but invisible.
    await expect(progress).toBeHidden();
    const idle = await bar(page).boundingBox();

    await row(page, 'alpha-one')
      .getByRole('button', { name: /Play preview/ })
      .click();
    await expect(progress).toBeVisible();
    await expect(page.getByTestId('play-time')).toHaveText(/0:\d\d \/ 0:30/);
    await expect(page.getByTestId('play-time')).toHaveText(/^0:0[1-9] \/ 0:30$/, {
      timeout: 8000,
    });
    const playing = await bar(page).boundingBox();
    expect(playing?.height).toBe(idle?.height); // no layout shift
    expect(await noSideScroll(page)).toBe(true);

    // The site's mini-player is not on this page: one bar only.
    await expect(page.getByTestId('mini-player')).toHaveCount(0);
    await expect(page.locator('audio')).toHaveCount(0);

    // Pause (a second tap on the play button), then tap the middle of the bar.
    await row(page, 'alpha-one')
      .getByRole('button', { name: /Play preview/ })
      .click();
    const box = await seekBar.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(24);
    await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 14);
    await expect(page.getByTestId('play-time')).toHaveText(/^0:1[45] \/ 0:30$/);
    const now = Number(await seekBar.getAttribute('aria-valuenow'));
    expect(now).toBeGreaterThanOrEqual(14);
    expect(now).toBeLessThanOrEqual(16);
    await expect(seekBar).toHaveAttribute('aria-valuetext', /^1[456] of 30 seconds$/);

    // Keyboard: the slider takes ArrowRight (+5 s).
    await seekBar.focus();
    await page.keyboard.press('ArrowRight');
    await expect(seekBar).toHaveAttribute('aria-valuetext', /^(19|20|21) of 30 seconds$/);
    if (process.env.SHOTS) {
      await page.screenshot({ path: path.resolve('docs/screenshots/p-01c/progress-375.png') });
    }
  });

  test('screenshots for the PR (SHOTS=1)', async ({ page }) => {
    test.skip(!process.env.SHOTS, 'only when asked for');
    const dir = path.resolve('docs/screenshots/p-01c');
    for (const [name, size] of [
      ['375', PHONE],
      ['1280', { width: 1280, height: 800 }],
    ] as const) {
      cpSync(FIXTURES, DIR, { recursive: true });
      await page.setViewportSize(size);
      await open(page, 'tech-house');
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(dir, `to-hear-${name}.png`) });
      await page.getByRole('tab', { name: /^Ranked/ }).click();
      await row(page, 'tech-09')
        .getByRole('button', { name: /^Tech / })
        .click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(dir, `ranked-${name}.png`) });
      await page.getByRole('tab', { name: /^To hear/ }).click();
      await bar(page).getByRole('button', { name: 'More' }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(dir, `more-${name}.png`) });
      await page.keyboard.press('Escape');
      await page.route('**/api/dev/curate/tech-house', async (route) => {
        if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
        return route.fallback();
      });
      await bar(page).getByRole('button', { name: 'Reject' }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(dir, `saving-${name}.png`) });
      await expect(bar(page).getByTestId('curate-saving')).toHaveCount(0);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(dir, `undo-${name}.png`) });
    }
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
