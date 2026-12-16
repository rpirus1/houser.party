import { expect, test, type Page } from '@playwright/test';
import {
  STORAGE_KEY,
  blockStorage,
  captureBeacons,
  mockAudio,
  playDaily,
} from './progress-helpers';

/**
 * Practice mode at /practice (W2-07): unlimited rounds, a running score, a pair filter via
 * `?pair=`, ear profile but no streak, keyboard only. Needs the practice catalogue from the local
 * e2e build (`pnpm build:e2e`).
 */

test.skip(!!process.env.E2E_BASE_URL, 'needs the practice catalogue from the local e2e build');
test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await mockAudio(page);
});

/** The first often-confused pair offered by the page, as `[id, a, b]`. */
async function firstPair(page: Page): Promise<[string, string, string]> {
  await page.goto('/practice');
  const value = await page
    .getByTestId('practice-filter')
    .locator('optgroup option')
    .first()
    .getAttribute('value');
  expect(value, 'the filter lists at least one often-confused pair').toBeTruthy();
  const [a, b] = (value as string).split('-vs-') as [string, string];
  return [value as string, a, b];
}

/** Answer the current round with its first option and go to the next one; returns the options. */
async function playRound(page: Page): Promise<string[]> {
  await expect(page.getByTestId('round')).toBeVisible();
  const ids = await page
    .locator('[data-testid^="option-"]')
    .evaluateAll((els) => els.map((e) => (e.getAttribute('data-testid') ?? '').slice(7)));
  await page.getByTestId(`option-${ids[0]}`).click();
  await expect(page.getByTestId('reveal')).toBeVisible();
  return ids;
}

test('start, answer, next: unlimited rounds with a running score', async ({ page }) => {
  await page.goto('/practice');
  await expect(page.getByTestId('practice-setup')).toBeVisible();
  await page.getByTestId('practice-start').click();

  await expect(page.getByTestId('running-score')).toHaveText('Score: 0 / 0');
  for (let n = 1; n <= 4; n++) {
    const ids = await playRound(page);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    await expect(page.getByTestId('running-score')).toContainText(`/ ${n}`);
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('round')).toBeVisible();
  await expect(page.getByTestId('progress')).toContainText('Round 5');
});

test('does not repeat a track in a dozen rounds', async ({ page }) => {
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  const seen: string[] = [];
  for (let n = 0; n < 12; n++) {
    await playRound(page);
    // The reveal names the track ("Title · Artist"), so it is the identity of the round.
    seen.push(await page.getByTestId('reveal-track').locator('span').first().innerText());
    await page.getByTestId('next').click();
  }
  expect(new Set(seen).size).toBe(12);
});

test('?pair= offers only the two subgenres of that pair', async ({ page }) => {
  const [id, a, b] = await firstPair(page);
  await page.goto(`/practice?pair=${id}`);
  await expect(page.getByTestId('practice-filter')).toHaveValue(id);
  await page.getByTestId('practice-start').click();

  const answers = new Set<string>();
  for (let n = 0; n < 10; n++) {
    const ids = await playRound(page);
    expect([...ids].sort()).toEqual([a, b].sort());
    const detail = await page.getByTestId('verdict-detail').innerText();
    answers.add(detail);
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('progress')).toContainText(' vs ');
  expect(answers.size).toBeGreaterThan(0);
});

test('either order of the pair works, and an unknown pair falls back to all subgenres', async ({
  page,
}) => {
  const [id, a, b] = await firstPair(page);
  await page.goto(`/practice?pair=${b}-vs-${a}`);
  await expect(page.getByTestId('practice-filter')).toHaveValue(id);

  await page.goto('/practice?pair=nope-vs-nothing');
  await expect(page.getByTestId('practice-filter')).toHaveValue('all');
  await expect(page.getByTestId('pair-note')).toContainText('not available');
});

test('practice counts for the ear profile, not for the streak or the days played', async ({
  page,
}) => {
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  await playRound(page);
  await page.getByTestId('next').click();
  await playRound(page);

  await page.goto('/me');
  await expect(page.getByTestId('me-empty')).toHaveCount(0);
  await expect(page.getByTestId('stat-answered')).toHaveText('2');
  await expect(page.getByTestId('stat-days')).toHaveText('0');
  await expect(page.getByTestId('stat-streak')).toHaveText('0');
  await expect(page.getByTestId('ear-table')).toBeVisible();
});

test('practice does not touch the daily game', async ({ page }) => {
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  await playRound(page);
  await page.goto('/daily');
  // Today's daily is still unplayed: the intro shows, not a result.
  await expect(page.getByTestId('daily-intro')).toBeVisible();
});

test('a wrong daily answer links to practice for that pair', async ({ page }) => {
  await playDaily(page, { wrong: [1] });
  await page.getByTestId('result-info-1').click();
  const link = page.getByTestId('practice-pair-1');
  await expect(link).toBeVisible();
  const href = (await link.getAttribute('href')) ?? '';
  expect(href).toMatch(/^\/practice\/\?pair=.+-vs-.+$/);
  await link.click();
  await expect(page.getByTestId('practice-setup')).toBeVisible();
  // The link names a pair; the select preselects it when that pair has tracks on both sides.
  const value = await page.getByTestId('practice-filter').inputValue();
  expect(value === 'all' || href.endsWith(value)).toBe(true);
});

test('keyboard only: Enter starts, 1 answers, L likes, Enter goes on, H gives a hint', async ({
  page,
}) => {
  await page.goto('/practice');
  await expect(page.getByTestId('practice-start')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.locator('#round-h')).toBeFocused();
  await expect(page.getByTestId('running-score')).toHaveText('Score: 0 / 0');
  await page.keyboard.press('1');
  await expect(page.getByTestId('reveal')).toBeVisible();
  await expect(page.locator('#reveal-h')).toBeFocused();
  await expect(page.getByTestId('running-score')).toContainText('/ 1');

  await page.keyboard.press('l');
  await expect(page.getByTestId('like')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');

  // Round 2: hint, then answer with the last option.
  await expect(page.locator('#round-h')).toBeFocused();
  const hintButton = page.getByRole('button', { name: /^Hint/ });
  if (await hintButton.count()) {
    await page.keyboard.press('h');
    await expect(page.getByTestId('hint')).toBeVisible();
  }
  await page.keyboard.press('4');
  await expect(page.getByTestId('reveal')).toBeVisible();
  await expect(page.getByTestId('running-score')).toContainText('/ 2');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('round')).toBeVisible();

  // The announcer follows, for screen readers.
  await page.keyboard.press('2');
  await expect(page.getByTestId('announcer')).toHaveText(/(Correct|Not quite)\./);

  // The like was stored.
  const doc = await page.evaluate(
    (k) => JSON.parse(localStorage.getItem(k) ?? '{}') as { likes: unknown[] },
    STORAGE_KEY,
  );
  expect(doc.likes).toHaveLength(1);
});

test('"Finish practising" returns to the setup card', async ({ page }) => {
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  await playRound(page);
  await page.getByTestId('change-filter').click();
  await expect(page.getByTestId('practice-setup')).toBeVisible();
  await expect(page.getByTestId('practice-start')).toBeFocused();
});

test('on a phone, "Finish practising" gets its own line under the reveal buttons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  await playRound(page);
  const next = await page.getByTestId('next').boundingBox();
  const like = await page.getByTestId('like').boundingBox();
  const finish = await page.getByTestId('change-filter').boundingBox();
  expect(next && like && finish).toBeTruthy();
  if (!next || !like || !finish) return;
  expect(Math.abs(next.y - like.y)).toBeLessThan(2);
  expect(finish.y).toBeGreaterThanOrEqual(next.y + next.height);
  expect(next.width).toBeGreaterThan(100);
  for (const id of ['next', 'like', 'change-filter']) {
    const clipped = await page.getByTestId(id).evaluate((b) => b.scrollWidth > b.clientWidth);
    expect(clipped, id).toBe(false);
  }
});

test('sends one practice_round per answer with no ids', async ({ page }) => {
  const beacons = await captureBeacons(page);
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  await playRound(page);
  await page.getByTestId('next').click();
  await playRound(page);
  await expect.poll(() => beacons.filter((b) => b.body['e'] === 'practice_round').length).toBe(2);
  const sent = beacons.map((b) => b.body).filter((b) => b['e'] === 'practice_round');
  for (const b of sent) {
    // No ids: the answer, the pick and the coarse first-play bucket (MET-01); `wd` because
    // Playwright's browser reports navigator.webdriver.
    expect(Object.keys(b).sort()).toEqual([
      'correct',
      'days_since_first_play',
      'e',
      'hint_used',
      'path',
      'picked',
      'subgenre',
      'wd',
    ]);
  }
  expect(beacons.some((b) => b.body['e'] === 'game_start')).toBe(false);
});

test('with storage blocked it still plays and says progress will not be saved', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await blockStorage(page);
  await page.goto('/practice');
  await expect(page.getByTestId('not-saved')).toContainText(/won.t be saved/);
  await page.getByTestId('practice-start').click();
  await playRound(page);
  await expect(page.getByTestId('running-score')).toContainText('/ 1');
  expect(errors).toEqual([]);
});
