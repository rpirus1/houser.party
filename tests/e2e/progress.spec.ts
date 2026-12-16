import { expect, test } from '@playwright/test';
import {
  STORAGE_KEY,
  addDays,
  blockStorage,
  captureBeacons,
  dayRecord,
  mockAudio,
  playDaily,
  progressDoc,
  seedProgress,
  utcToday,
} from './progress-helpers';

/**
 * Guest progress (W2-07): the daily result and streak survive a reload, `/me` shows them, a like
 * builds taste DNA, a reset clears everything, and nothing breaks when storage is blocked. Needs
 * the fixture daily games from the local e2e build.
 */

test.skip(!!process.env.E2E_BASE_URL, 'needs the fixture games from the local e2e build');
test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await mockAudio(page);
});

test.describe('daily result persists', () => {
  test('finish, reload: the result screen and streak are still there, with no replay', async ({
    page,
  }) => {
    const beacons = await captureBeacons(page);
    await playDaily(page, { wrong: [2, 4] });
    await expect(page.getByTestId('score-value')).toHaveText('3');
    await expect(page.getByTestId('streak')).toHaveText('Streak: 1 day in a row');

    const before = beacons.filter((b) => b.body['e'] === 'game_start').length;
    await page.reload();
    // Straight on the result screen: no intro, no Start button.
    await expect(page.getByTestId('score')).toBeVisible();
    await expect(page.getByTestId('score-value')).toHaveText('3');
    await expect(page.getByTestId('streak')).toHaveText('Streak: 1 day in a row');
    await expect(page.getByTestId('daily-intro')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Play today/ })).toHaveCount(0);
    // The two wrong rounds are listed with their answers.
    await expect(page.getByTestId('result-2')).toContainText('Wrong');
    await expect(page.getByTestId('result-1')).toContainText('Correct');
    // A restored game sends no game events.
    await page.waitForTimeout(300);
    expect(beacons.filter((b) => b.body['e'] === 'game_start')).toHaveLength(before);
    expect(beacons.filter((b) => b.body['e'] === 'game_complete')).toHaveLength(1);
    // Focus lands on the score heading.
    await expect(page.locator('#score-h')).toBeFocused();
  });

  test('the stored record holds only the game, ear, taste and likes: no identifier', async ({
    page,
  }) => {
    await playDaily(page);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    expect(keys).toEqual([STORAGE_KEY]);
    const doc = await page.evaluate(
      (k) => JSON.parse(localStorage.getItem(k) ?? '{}') as object,
      STORAGE_KEY,
    );
    expect(Object.keys(doc).sort()).toEqual([
      'days',
      'ear',
      'firstPlayed',
      'likes',
      'taste',
      'version',
    ]);
  });
});

test.describe('streak across local dates', () => {
  test('two earlier days in a row plus today make 3', async ({ page }) => {
    const today = utcToday();
    await seedProgress(
      page,
      progressDoc(
        { [addDays(today, -2)]: dayRecord(3), [addDays(today, -1)]: dayRecord(4) },
        addDays(today, -2),
      ),
    );
    await playDaily(page);
    await expect(page.getByTestId('streak')).toHaveText('Streak: 3 days in a row');
  });

  test('a missed day resets it: yesterday skipped, so today starts again at 1', async ({
    page,
  }) => {
    const today = utcToday();
    await seedProgress(
      page,
      progressDoc(
        { [addDays(today, -3)]: dayRecord(3), [addDays(today, -2)]: dayRecord(4) },
        addDays(today, -3),
      ),
    );
    await playDaily(page);
    await expect(page.getByTestId('streak')).toContainText('Streak: 1 day in a row');
    await expect(page.getByTestId('streak')).toContainText('best 2');
  });
});

test.describe('/me', () => {
  test('a new visitor sees an empty state, with links to play', async ({ page }) => {
    await page.goto('/me');
    await expect(page.getByTestId('me-empty')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Play the daily game' })).toBeVisible();
    await expect(page.getByTestId('not-saved')).toHaveCount(0);
  });

  test('shows the day played, the streak and the ear profile after a game', async ({ page }) => {
    const rounds = await playDaily(page, { wrong: [3] });
    await page.goto('/me');
    await expect(page.getByTestId('stat-days')).toHaveText('1');
    await expect(page.getByTestId('stat-streak')).toHaveText('1');
    await expect(page.getByTestId('stat-answered')).toHaveText('5');

    // One table row per answered subgenre, with the numbers as text (the bar is decoration).
    const table = page.getByTestId('ear-table');
    await expect(table).toBeVisible();
    const answers = rounds.map((r) => r.answer);
    for (const slug of new Set(answers)) {
      const asked = answers.filter((a) => a === slug).length;
      const correct = answers.filter((a, i) => a === slug && i !== 2).length;
      const row = page.getByTestId(`ear-${slug}`);
      await expect(row).toContainText(`${correct}`);
      await expect(row).toContainText(`${Math.round((correct / asked) * 100)}%`);
    }
    await expect(table.getByRole('columnheader', { name: 'Accuracy' })).toBeVisible();
    // No taste yet: only a prompt.
    await expect(page.getByTestId('me-taste')).toContainText('I like this');
    await expect(page.getByTestId('me-taste').getByTestId('taste-star')).toHaveCount(0);
  });

  test('a like at the reveal builds taste DNA and a liked subgenre on /me', async ({ page }) => {
    const rounds = await playDaily(page, { like: [1] });
    const liked = rounds[0]?.answer as string;
    await page.goto('/me');
    const taste = page.getByTestId('me-taste');
    await expect(taste.getByTestId('taste-star')).toBeVisible();
    await expect(taste.getByTestId('taste-star').getByTestId('sound-dna')).toHaveAttribute(
      'aria-label',
      /^Your taste sound DNA, out of 10: Tempo /,
    );
    await expect(page.getByTestId(`liked-${liked}`)).toBeVisible();
    await expect(page.getByTestId(`liked-${liked}`).getByRole('link')).toHaveAttribute(
      'href',
      `/subgenres/${liked}/`,
    );
    // A like is not an answer: accuracy stays at what was played, and likes add no days.
    await expect(page.getByTestId('stat-days')).toHaveText('1');
  });

  test('the keyboard key L toggles a like during a game', async ({ page }) => {
    await page.goto('/daily');
    await expect(page.getByRole('button', { name: /^Play today/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#round-h')).toBeFocused();
    await page.keyboard.press('1');
    await expect(page.getByTestId('reveal')).toBeVisible();
    const like = page.getByTestId('like');
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('l');
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await expect(like).toContainText('Liked');
    await page.keyboard.press('l');
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await expect(like).toContainText('I like this');
    await page.keyboard.press('l');
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/me');
    await expect(page.getByTestId('me-taste').getByTestId('taste-star')).toBeVisible();
  });

  test('upgrades an older (v1) record: days and ear stats survive', async ({ page }) => {
    const today = utcToday();
    await seedProgress(page, {
      version: 1,
      firstPlayed: today,
      days: {
        [today]: {
          score: 1,
          rounds: [
            { answer: 'deep-house', picked: 'deep-house', correct: true },
            { answer: 'tech-house', picked: 'deep-house', correct: false },
          ],
        },
      },
      ear: { 'deep-house': { correct: 1, total: 1 }, 'tech-house': { correct: 0, total: 1 } },
    });
    await page.goto('/me');
    await expect(page.getByTestId('stat-days')).toHaveText('1');
    await expect(page.getByTestId('stat-answered')).toHaveText('2');
    await expect(page.getByTestId('ear-deep-house')).toContainText('100%');
    await expect(page.getByTestId('ear-tech-house')).toContainText('0%');
    const stored = await page.evaluate(
      (k) => JSON.parse(localStorage.getItem(k) ?? '{}') as { version: number },
      STORAGE_KEY,
    );
    expect(stored.version).toBe(2);
  });

  test('corrupt stored data resets safely with a note', async ({ page }) => {
    await seedProgress(page, 'nonsense');
    await page.addInitScript((k) => localStorage.setItem(k, '{not json'), STORAGE_KEY);
    await page.goto('/me');
    await expect(page.getByTestId('me-empty')).toBeVisible();
    await expect(page.getByTestId('notice-reset')).toBeVisible();
  });

  test('Reset my progress asks first, then clears everything', async ({ page }) => {
    await playDaily(page, { like: [1, 2] });
    await page.goto('/me');
    await expect(page.getByTestId('stat-days')).toHaveText('1');

    // Declining changes nothing.
    await page.getByTestId('reset').click();
    await expect(page.getByTestId('reset-confirm')).toBeVisible();
    await expect(page.getByTestId('reset-yes')).toBeFocused();
    await page.getByTestId('reset-no').click();
    await expect(page.getByTestId('stat-days')).toHaveText('1');

    await page.getByTestId('reset').click();
    await page.getByTestId('reset-yes').click();
    await expect(page.getByTestId('reset-done')).toBeVisible();
    await expect(page.getByTestId('me-empty')).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();

    // Stays cleared after a reload, and today's daily can be played again.
    await page.reload();
    await expect(page.getByTestId('me-empty')).toBeVisible();
    await page.goto('/daily');
    await expect(page.getByTestId('daily-intro')).toBeVisible();
  });
});

test.describe('storage blocked (private mode)', () => {
  test('the daily plays to the end with a "won\'t be saved" note and no errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await blockStorage(page);
    await playDaily(page);
    await expect(page.getByTestId('score')).toBeVisible();
    await expect(page.getByTestId('not-saved')).toContainText(/won.t be saved/);
    // This visit still counts in memory.
    await expect(page.getByTestId('streak')).toHaveText('Streak: 1 day in a row');
    expect(errors).toEqual([]);
  });

  test('/me shows the note and an empty state', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await blockStorage(page);
    await page.goto('/me');
    await expect(page.getByTestId('not-saved')).toBeVisible();
    await expect(page.getByTestId('me-empty')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('analytics cohort (D35)', () => {
  test('game_start carries only a coarse bucket, never an id or a date', async ({ page }) => {
    const beacons = await captureBeacons(page);
    const today = utcToday();
    await seedProgress(
      page,
      progressDoc({ [addDays(today, -10)]: dayRecord(3) }, addDays(today, -10)),
    );
    await playDaily(page);
    const start = beacons.map((b) => b.body).find((b) => b['e'] === 'game_start');
    expect(start).toEqual({
      e: 'game_start',
      path: expect.stringMatching(/^\/daily\/?$/) as unknown as string,
      days_since_first_play: '7-29',
      wd: true,
    });
    expect(JSON.stringify(start)).not.toContain(addDays(today, -10));
  });

  test('a first-ever game is bucket 0', async ({ page }) => {
    const beacons = await captureBeacons(page);
    await playDaily(page);
    const start = beacons.map((b) => b.body).find((b) => b['e'] === 'game_start');
    expect(start?.['days_since_first_play']).toBe('0');
  });
});
