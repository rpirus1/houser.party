import { expect, test, type Page } from '@playwright/test';
import {
  captureBeacons,
  fetchToday,
  mockAudio,
  utcToday,
  type Beacon,
  type DailyRound,
} from './progress-helpers';

/**
 * Daily game, G-01 (D65): focus mode (no footer, no scrolling while a game is on), resuming a
 * game left half-way, and the round stickers next to "0X / 05". Needs the fixture games from the
 * local e2e build.
 */

test.skip(!!process.env.E2E_BASE_URL, 'needs the fixture games from the local e2e build');
test.use({ timezoneId: 'UTC' });

const SESSION_KEY = 'houser:daily:session';

const wrongPick = (r: DailyRound) => r.options.find((o) => o !== r.answer) as string;

async function setup(page: Page): Promise<{ rounds: DailyRound[]; beacons: Beacon[] }> {
  await mockAudio(page);
  const beacons = await captureBeacons(page);
  const rounds = await fetchToday(page);
  await page.goto('/daily');
  return { rounds, beacons };
}

const start = (page: Page) => page.getByRole('button', { name: /^Play today/ }).click();
const events = (beacons: Beacon[], name: string) => beacons.filter((b) => b.body['e'] === name);
const dots = (page: Page) =>
  page
    .getByTestId('round-dots')
    .locator('svg')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));

/** Document height against the window's: a scrolling page has `scrollHeight > innerHeight`. */
const overflow = (page: Page) =>
  page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));

// ------------------------------------------------------------------------------ focus mode

test.describe('focus mode', () => {
  for (const [width, height] of [
    [375, 667],
    [390, 844],
  ] as const) {
    test(`${width}x${height}: a round and a reveal fit without scrolling, above the tab bar`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const { rounds } = await setup(page);
      const first = rounds[0] as DailyRound;
      await start(page);

      await expect(page.getByTestId('round')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-game', 'on');
      await expect(page.locator('.site-footer')).toBeHidden();
      await expect(page.locator('.daily__head')).toBeHidden();
      let o = await overflow(page);
      expect(o.scrollHeight, 'round').toBeLessThanOrEqual(o.innerHeight);

      // Only the five circles on top: no "01 / 05" counter.
      await expect(page.locator('.game-count__n')).toHaveCount(0);
      await expect(page.getByTestId('round-dots')).toBeVisible();

      // Wrong has the most on screen (the key under the Star); right is checked on the next game.
      await page.getByTestId(`option-${wrongPick(first)}`).click();
      await expect(page.getByTestId('reveal')).toBeVisible();
      o = await overflow(page);
      expect(o.scrollHeight, 'reveal, wrong').toBeLessThanOrEqual(o.innerHeight);
      // The tab bar does not cover the buttons, and the "i" sits between them.
      const tabs = await page.locator('.site-nav').boundingBox();
      for (const id of ['next', 'like', 'reveal-info']) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box && tabs && box.y + box.height <= tabs.y, `${id} above the tab bar`).toBe(true);
      }
      const x = async (id: string) => (await page.getByTestId(id).boundingBox())?.x ?? 0;
      expect(await x('like')).toBeLessThan(await x('reveal-info'));
      expect(await x('reveal-info')).toBeLessThan(await x('next'));

      await page.getByTestId('next').click();
      await page.getByTestId(`option-${(rounds[1] as DailyRound).answer}`).click();
      await expect(page.getByTestId('reveal')).toHaveAttribute('data-correct', 'true');
      o = await overflow(page);
      expect(o.scrollHeight, 'reveal, right').toBeLessThanOrEqual(o.innerHeight);
    });
  }

  test('desktop: no footer during the game, and it is back on the score screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const { rounds } = await setup(page);
    await expect(page.locator('.site-footer')).toBeVisible();
    await start(page);
    for (const r of rounds) {
      await expect(page.getByTestId('round')).toBeVisible();
      await expect(page.locator('.site-footer')).toBeHidden();
      await expect(page.locator('.site-header')).toBeVisible();
      await page.getByTestId(`option-${r.answer}`).click();
      await expect(page.getByTestId('reveal')).toBeVisible();
      await expect(page.locator('.site-footer')).toBeHidden();
      await page.getByTestId('next').click();
    }
    await expect(page.getByTestId('score')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-game', 'on');
    await expect(page.locator('.site-footer')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------- round stickers

test('the round markers show correct, hint, wrong, current and not played', async ({ page }) => {
  const { rounds } = await setup(page);
  await start(page);
  await expect(page.getByTestId('round')).toBeVisible();
  expect(await dots(page)).toEqual(['now', 'todo', 'todo', 'todo', 'todo']);

  // Round 1: right, with a hint when the round has one.
  const r1 = rounds[0] as DailyRound;
  if (r1.hint) await page.getByRole('button', { name: /^Hint/ }).click();
  await page.getByTestId(`option-${r1.answer}`).click();
  await expect(page.getByTestId('reveal')).toBeVisible();
  // During the reveal the current round already shows its kind.
  expect((await dots(page))[0]).toBe(r1.hint ? 'hint' : 'correct');
  await page.getByTestId('next').click();

  // Round 2: wrong.
  const r2 = rounds[1] as DailyRound;
  expect(await dots(page)).toEqual([r1.hint ? 'hint' : 'correct', 'now', 'todo', 'todo', 'todo']);
  await page.getByTestId(`option-${wrongPick(r2)}`).click();
  await expect(page.getByTestId('reveal')).toBeVisible();
  expect((await dots(page)).slice(0, 3)).toEqual([r1.hint ? 'hint' : 'correct', 'wrong', 'todo']);
  // A text equivalent, and the dots themselves are hidden from assistive tech.
  await expect(page.getByTestId('progress')).toContainText('Round 2 of 5');
  await expect(page.getByTestId('progress')).toContainText(/round 2 wrong/);
  await expect(page.getByTestId('round-dots')).toHaveAttribute('aria-hidden', 'true');
});

// ------------------------------------------------------------------------------------ resume

test.describe('resume', () => {
  test('leave mid-round, come back: a Paused card, then the same round', async ({ page }) => {
    const { rounds, beacons } = await setup(page);
    await start(page);
    const r1 = rounds[0] as DailyRound;
    await page.getByTestId(`option-${wrongPick(r1)}`).click();
    await page.getByTestId('next').click();
    await expect(page.getByTestId('progress')).toContainText('Round 2 of 5');
    await expect.poll(() => events(beacons, 'game_round').length).toBe(1);

    await page.goto('/subgenres');
    await expect(page.locator('html')).not.toHaveAttribute('data-game', 'on');
    await page.goto('/daily');

    const card = page.getByTestId('daily-resume');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Track 2 of 5');
    await expect(page.getByTestId('daily-intro')).toHaveCount(0);
    await page.getByRole('button', { name: 'Resume' }).click();

    await expect(page.getByTestId('round')).toBeVisible();
    await expect(page.getByTestId('progress')).toContainText('Round 2 of 5');
    expect(await dots(page)).toEqual(['wrong', 'now', 'todo', 'todo', 'todo']);
    // The same round: its options are the same as before.
    const r2 = rounds[1] as DailyRound;
    for (const o of r2.options) await expect(page.getByTestId(`option-${o}`)).toBeVisible();

    // Finish the day: nothing was counted twice.
    await page.getByTestId(`option-${r2.answer}`).click();
    await page.getByTestId('next').click();
    for (const r of rounds.slice(2)) {
      await page.getByTestId(`option-${r.answer}`).click();
      await page.getByTestId('next').click();
    }
    await expect(page.getByTestId('score')).toBeVisible();
    await expect.poll(() => events(beacons, 'game_complete').length).toBe(1);
    expect(events(beacons, 'game_start')).toHaveLength(1);
    expect(events(beacons, 'game_round').map((b) => b.body['round'])).toEqual([1, 2, 3, 4, 5]);
    // The score screen clears the paused game.
    expect(await page.evaluate((k) => localStorage.getItem(k), SESSION_KEY)).toBeNull();
  });

  test('leave on a reveal: the same reveal comes back', async ({ page }) => {
    const { rounds, beacons } = await setup(page);
    await start(page);
    const r1 = rounds[0] as DailyRound;
    await page.getByTestId(`option-${wrongPick(r1)}`).click();
    await expect(page.getByTestId('reveal')).toHaveAttribute('data-correct', 'false');
    await expect.poll(() => events(beacons, 'game_round').length).toBe(1);

    await page.goto('/learn');
    await page.goto('/daily');
    await expect(page.getByTestId('daily-resume')).toContainText('Track 1 of 5');
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    await expect(page.getByTestId('reveal')).toHaveAttribute('data-correct', 'false');
    await expect(page.getByTestId('verdict-detail')).toContainText(`You said`);
    expect(await dots(page)).toEqual(['wrong', 'todo', 'todo', 'todo', 'todo']);

    await page.getByTestId('next').click();
    await expect(page.getByTestId('progress')).toContainText('Round 2 of 5');
    await page.waitForTimeout(300);
    expect(events(beacons, 'game_start')).toHaveLength(1);
    expect(events(beacons, 'game_round')).toHaveLength(1);
  });

  test('a game left more than an hour ago, or on another date, starts fresh', async ({ page }) => {
    const { rounds } = await setup(page);
    await start(page);
    await page.getByTestId(`option-${(rounds[0] as DailyRound).answer}`).click();
    await expect(page.getByTestId('reveal')).toBeVisible();

    const edit = (patch: Record<string, unknown>) =>
      page.evaluate(
        ([key, change]) => {
          const saved = JSON.parse(localStorage.getItem(key as string) as string) as object;
          localStorage.setItem(key as string, JSON.stringify({ ...saved, ...(change as object) }));
        },
        [SESSION_KEY, patch],
      );

    // 59 minutes: still resumable.
    await edit({ savedAt: Date.now() - 59 * 60_000 });
    await page.goto('/daily');
    await expect(page.getByTestId('daily-resume')).toBeVisible();

    // 61 minutes: fresh start, and the stale entry is gone.
    await edit({ savedAt: Date.now() - 61 * 60_000 });
    await page.goto('/daily');
    await expect(page.getByTestId('daily-intro')).toBeVisible();
    await expect(page.getByTestId('daily-resume')).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), SESSION_KEY)).toBeNull();

    // Another date: fresh too.
    await start(page);
    await page.getByTestId(`option-${(rounds[0] as DailyRound).answer}`).click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    await edit({ date: '2020-01-01' });
    await page.goto('/daily');
    await expect(page.getByTestId('daily-intro')).toBeVisible();
    expect(utcToday()).not.toBe('2020-01-01');
  });
});
