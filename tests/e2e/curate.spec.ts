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
    // deep-house, afro-house and tech-house; the parked `_parked-house.yaml` is ignored.
    await expect(page.getByTestId('curate-row')).toHaveCount(3);
    await expect(page.getByTestId('curate-total')).toContainText('13 approved of 30');
    await expect(page.getByTestId('curate-row').filter({ hasText: 'Tech House' })).toContainText(
      '12/10',
    );
    await expect(page.getByText(/parked/i)).toHaveCount(0);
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

    // Rejected rows sink below the to-hear ones, so the row above gamma is now alpha (approved).
    await page.keyboard.press('k');
    await expect(row(page, 'alpha-one')).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('j');
    await expect(row(page, 'gamma-three')).toHaveAttribute('aria-current', 'true');

    const after = file('deep-house');
    expect(after).toContain('# a hand-written comment between entries');
    expect(after.startsWith(before.slice(0, before.indexOf('tracks:')))).toBe(true);
    // Three lines more (`labels: []` became a one-item list); the unit tests pin the exact lines.
    expect(after.split('\n').length - before.split('\n').length).toBe(3);
    // The layout rule: approved first, then to hear, then rejected (here: alpha, gamma, beta).
    expect(idsIn(before)).toEqual([
      'delta-four',
      'alpha-one',
      'beta-two',
      'gamma-three',
      'epsilon-five',
    ]);
    expect(idsIn(after)).toEqual([
      'delta-four',
      'alpha-one',
      'gamma-three',
      'beta-two',
      'epsilon-five',
    ]);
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
    // It joins the to-hear tracks, before the rejected one; the existing entries are untouched.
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

  // ----------------------------------------------------------- ordering (W2-16)

  /** Opens tech-house in the "Approved (ranked)" view with tech-<n> selected. */
  async function openRanked(page: Page, selectTech = 1) {
    await open(page, 'tech-house');
    await page.getByLabel('Show').selectOption('ranked');
    await expect(page.getByTestId('track-row')).toHaveCount(12);
    await row(page, tech(selectTech)[0] as string)
      .getByRole('button', { name: new RegExp(`^Tech `) })
      .click();
    await expect(row(page, tech(selectTech)[0] as string)).toHaveAttribute('aria-current', 'true');
  }
  const live = (page: Page) => page.getByTestId('curate-live');

  test('ranks are shown, with the top-10 line after #10 (text, not only colour)', async ({
    page,
  }) => {
    await openRanked(page);
    await expect(row(page, 'tech-01').getByTestId('rank')).toHaveText('#1');
    await expect(row(page, 'tech-12').getByTestId('rank')).toHaveText('#12');
    await expect(row(page, 'tech-10')).toHaveAttribute('data-rank', '10');
    const divider = after(row(page, 'tech-10'));
    await expect(divider).toHaveAttribute('data-testid', 'top-ten-divider');
    await expect(divider).toContainText('Published on the page ↑ / Game only ↓');
    await expect(page.getByTestId('top-ten-divider')).toHaveCount(1);
    await expect(row(page, 'tech-12')).toHaveAttribute('data-rank', '12');
    // The "All" view is in the same order, with the same line.
    await page.getByLabel('Show').selectOption('all');
    await expect(after(row(page, 'tech-10'))).toHaveAttribute('data-testid', 'top-ten-divider');
    await expect(page.getByTestId('track-row')).toHaveCount(14);
  });

  test('Alt+↑ / Alt+↓ / Alt+Home reorder; the YAML order follows and the move is announced', async ({
    page,
  }) => {
    await openRanked(page, 3);
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
    await expect(live(page)).toHaveText(/^Moved to #2/);
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 4)).toEqual(tech(1, 3, 2, 4));

    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '4');
    await expect(live(page)).toHaveText(/^Moved to #4/);
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(1, 2, 4, 3, 5));

    await page.keyboard.press('Alt+Home');
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '1');
    await expect(live(page)).toHaveText(/^Moved to #1/);
    expect(idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(3, 1, 2, 4, 5));
    // The rest of the file is unchanged: still approved, to hear, rejected.
    expect(idsIn(file('tech-house')).slice(-2)).toEqual(['tech-candidate', 'tech-rejected']);
    // The row stayed selected.
    await expect(row(page, 'tech-03')).toHaveAttribute('aria-current', 'true');
  });

  test('the top-10 line moves with the ranks', async ({ page }) => {
    await openRanked(page, 11);
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'tech-11')).toHaveAttribute('data-rank', '10');
    // Now #10 is tech-11 and the line follows it; tech-10 is the first "game only" track.
    await expect(after(row(page, 'tech-11'))).toHaveAttribute('data-testid', 'top-ten-divider');
    await expect(after(after(row(page, 'tech-11')))).toHaveAttribute('data-track-id', 'tech-10');
    await expect(row(page, 'tech-10')).toHaveAttribute('data-rank', '11');
  });

  test('the rank field moves a track to a typed rank', async ({ page }) => {
    await openRanked(page, 12);
    const field = row(page, 'tech-12').locator('[data-field="rank"]');
    await expect(field).toHaveValue('12');
    await field.fill('1');
    await page.keyboard.press('Enter');
    await expect(row(page, 'tech-12')).toHaveAttribute('data-rank', '1');
    await expect(live(page)).toHaveText(/^Moved to #1/);
    expect(idsIn(file('tech-house')).slice(0, 3)).toEqual(['tech-12', 'tech-01', 'tech-02']);
    // A rank beyond the list is clamped to the last place.
    await row(page, 'tech-12').locator('[data-field="rank"]').fill('99');
    await page.keyboard.press('Enter');
    await expect(row(page, 'tech-12')).toHaveAttribute('data-rank', '12');
    expect(idsIn(file('tech-house')).slice(0, 12)).toEqual(
      tech(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12),
    );
  });

  /**
   * Drags one row's handle onto another row with the real drag events (dragstart, dragover, drop,
   * dragend) dispatched by hand: Playwright's pointer-driven drag does not start reliably in
   * headless Chromium on Linux CI, and the handlers only need the events and a DataTransfer.
   */
  async function dragRow(page: Page, fromId: string, toId: string, half: 'upper' | 'lower') {
    const data = await page.evaluateHandle(() => new DataTransfer());
    const handle = row(page, fromId).getByTestId('drag-handle');
    const target = row(page, toId);
    await handle.dispatchEvent('dragstart', { dataTransfer: data });
    const box = await target.boundingBox();
    if (!box) throw new Error('target row not rendered');
    const at = {
      dataTransfer: data,
      clientX: box.x + 40,
      clientY: half === 'upper' ? box.y + 4 : box.y + box.height - 6,
    };
    await target.dispatchEvent('dragover', at);
    await target.dispatchEvent('drop', at);
    await handle.dispatchEvent('dragend', { dataTransfer: data });
  }

  test('dragging a row by its handle changes the rank', async ({ page }) => {
    await openRanked(page);
    // Drop on the upper half of #1: before it.
    await dragRow(page, 'tech-04', 'tech-01', 'upper');
    await expect(row(page, 'tech-04')).toHaveAttribute('data-rank', '1');
    await expect(live(page)).toHaveText(/^Moved to #1/);
    await expect.poll(() => idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(4, 1, 2, 3, 5));

    // Drop on the lower half of #6: after it.
    await dragRow(page, 'tech-04', 'tech-06', 'lower');
    await expect(row(page, 'tech-04')).toHaveAttribute('data-rank', '6');
    await expect
      .poll(() => idsIn(file('tech-house')).slice(0, 7))
      .toEqual(tech(1, 2, 3, 5, 6, 4, 7));

    // Dropping on itself or on a to-hear row changes nothing.
    const before = file('tech-house');
    await dragRow(page, 'tech-04', 'tech-04', 'upper');
    await page.getByLabel('Show').selectOption('all');
    await dragRow(page, 'tech-04', 'tech-candidate', 'upper');
    await expect(row(page, 'tech-04')).toHaveAttribute('data-rank', '6');
    expect(file('tech-house')).toBe(before);
  });

  test('approving a to-hear track puts it at the end of the approved block; undo removes it', async ({
    page,
  }) => {
    await open(page, 'tech-house');
    // The first track to hear is selected.
    await expect(row(page, 'tech-candidate')).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('a');
    await expect(row(page, 'tech-candidate')).toHaveAttribute('data-rank', '13');
    await expect(live(page)).toHaveText(/^Approved as #13/);
    expect(idsIn(file('tech-house')).slice(11)).toEqual([
      'tech-12',
      'tech-candidate',
      'tech-rejected',
    ]);

    // Un-approve a ranked track: it leaves the ranking and the ones below move up.
    await row(page, 'tech-02')
      .getByRole('button', { name: /^Tech Two/ })
      .click();
    await page.keyboard.press('u');
    await expect(row(page, 'tech-02')).toHaveAttribute('data-status', 'candidate');
    await expect(row(page, 'tech-02')).not.toHaveAttribute('data-rank', /.+/);
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 12/10');
  });

  test("moving a ranked track lands at the end of the target's approved block", async ({
    page,
  }) => {
    await open(page, 'tech-house');
    await row(page, 'tech-03')
      .getByRole('button', { name: /^Tech Three/ })
      .click();
    const belongs = row(page, 'tech-03').locator('[data-field="belongs"]');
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
    // The ranks below shift up.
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
    const moved = file('deep-house').slice(file('deep-house').indexOf('id: tech-03'));
    expect(moved).toMatch(/deezer_id: 3003/);
    expect(moved).toMatch(/subgenre: deep-house\n {8}confidence: 0\.9\n {8}source: curator/);
    expect(moved).toMatch(/status: approved/);

    await notice.getByRole('link', { name: 'Deep House' }).click();
    await expect(row(page, 'tech-03')).toHaveAttribute('data-rank', '2');
    await expect(row(page, 'tech-03')).toHaveAttribute('data-status', 'approved');
    await expect(page.getByTestId('curate-approved')).toHaveText('Approved 2/10');
  });

  test('a file edited elsewhere refuses the change and offers a reload', async ({ page }) => {
    await openRanked(page, 5);
    const edited = file('tech-house').replace('Tech One', 'Tech One (edited elsewhere)');
    writeFileSync(path.join(DIR, 'tech-house.yaml'), edited);

    await page.keyboard.press('Alt+ArrowUp');
    const error = page.getByTestId('curate-error');
    await expect(error).toContainText(/changed on disk/i);
    await expect(error).toContainText(/reload/i);
    expect(file('tech-house')).toBe(edited);

    await error.getByRole('button', { name: 'Reload the page' }).click();
    await expect(page.getByTestId('track-row').first()).toBeVisible();
    await expect(page.getByTestId('curate-error')).toHaveCount(0);
    await row(page, 'tech-05')
      .getByRole('button', { name: /^Tech Five/ })
      .click();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'tech-05')).toHaveAttribute('data-rank', '4');
    expect(file('tech-house')).toContain('Tech One (edited elsewhere)');
    expect(idsIn(file('tech-house')).slice(0, 5)).toEqual(tech(1, 2, 3, 5, 4));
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
