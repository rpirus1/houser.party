import { readdirSync } from 'node:fs';
import { expect, test, type Page, type Request } from '@playwright/test';
import {
  captureBeacons,
  fetchToday,
  mockAudio,
  utcToday,
  type Beacon,
  type DailyRound,
} from './progress-helpers';

/**
 * "Wrong subgenre?" on the reveal (G-01, D65). `/api/flag` is intercepted, so nothing is written
 * to D1 here; the endpoint's validation is unit-tested (`src/core/flag.test.ts`), and the D1 write
 * was tried by hand against the local database.
 */

test.skip(!!process.env.E2E_BASE_URL, 'needs the fixture games from the local e2e build');
test.use({ timezoneId: 'UTC' });

// Every subgenre with a page, minus the labelled one, plus "Not sure".
const SUBGENRES = readdirSync('content/subgenres').filter(
  (f) => f.endsWith('.md') && f[0] !== '_',
).length;

interface Sent {
  requests: Request[];
  bodies: Record<string, unknown>[];
}

async function setup(page: Page, status = 204): Promise<{ sent: Sent; beacons: Beacon[] }> {
  await mockAudio(page);
  const beacons = await captureBeacons(page);
  const sent: Sent = { requests: [], bodies: [] };
  await page.route('**/api/flag', (route) => {
    sent.requests.push(route.request());
    sent.bodies.push(JSON.parse(route.request().postData() ?? 'null') as Record<string, unknown>);
    return route.fulfill({ status });
  });
  return { sent, beacons };
}

/** Plays round 1 (wrong, so the reveal shows the most) and lands on its reveal. */
async function toReveal(page: Page): Promise<DailyRound> {
  const [round] = await fetchToday(page);
  const first = round as DailyRound;
  await page.goto('/daily');
  await page.getByRole('button', { name: /^Play today/ }).click();
  await page
    .getByTestId(`option-${first.options.find((o) => o !== first.answer) as string}`)
    .click();
  await expect(page.getByTestId('reveal')).toBeVisible();
  return first;
}

const flagButton = (page: Page) => page.getByTestId('flag');

test.describe('flagging a track at the reveal', () => {
  test('a pick lists every other subgenre, sends one flag and says thanks', async ({ page }) => {
    const { sent, beacons } = await setup(page);
    const first = await toReveal(page);

    await expect(flagButton(page)).toHaveText('Wrong subgenre?');
    await flagButton(page).click();
    const dialog = page.getByRole('dialog', { name: 'What would you call it?' });
    await expect(dialog).toBeVisible();
    // Labelled by its title, described by the line under it.
    await expect(dialog).toContainText('Your pick helps fix the label.');
    const chips = dialog.getByTestId('flag-choices').getByRole('button');
    await expect(chips).toHaveCount(SUBGENRES);
    await expect(dialog.locator(`[data-slug="${first.answer}"]`)).toHaveCount(0);
    await expect(dialog.locator('[data-slug="other"]')).toContainText('Not sure, just not');
    // "Not sure" comes first, so it never hides below the fold on a small screen.
    await expect(chips.first()).toHaveAttribute('data-slug', 'other');
    // Focus starts on the first chip.
    await expect(chips.first()).toBeFocused();

    const pick = first.options.find((o) => o !== first.answer) as string;
    await dialog.locator(`[data-slug="${pick}"]`).click();
    await expect(dialog).toBeHidden();
    await expect(flagButton(page)).toHaveText('Flagged, thanks');
    await expect(flagButton(page)).toBeDisabled();

    expect(sent.bodies).toHaveLength(1);
    expect(sent.bodies[0]).toEqual({
      track: expect.stringMatching(/^[a-z0-9-]+$/) as unknown as string,
      labelled: first.answer,
      suggested: pick,
      source: 'daily',
      date: utcToday(),
    });
    await expect
      .poll(() => beacons.filter((b) => b.body['e'] === 'track_flag').map((b) => b.body))
      .toEqual([
        expect.objectContaining({ labelled: first.answer, suggested: pick, source: 'daily' }),
      ]);
    // No answer is shown for the player's own id: nothing but the track, label, pick, source, date.
    expect(Object.keys(sent.bodies[0] as object).sort()).toEqual([
      'date',
      'labelled',
      'source',
      'suggested',
      'track',
    ]);
  });

  test('"Not sure, just not <label>" sends `other`', async ({ page }) => {
    const { sent } = await setup(page);
    await toReveal(page);
    await flagButton(page).click();
    await page.getByRole('button', { name: /^Not sure, just not / }).click();
    await expect(flagButton(page)).toHaveText('Flagged, thanks');
    expect(sent.bodies.map((b) => b['suggested'])).toEqual(['other']);
  });

  test('the device remembers it: the same track is not flagged twice', async ({ page }) => {
    const { sent } = await setup(page);
    await toReveal(page);
    await flagButton(page).click();
    await page.getByRole('button', { name: /^Not sure, just not / }).click();
    await expect(flagButton(page)).toHaveText('Flagged, thanks');
    const stored = await page.evaluate(() => localStorage.getItem('houser:flags'));
    expect(JSON.parse(stored ?? '[]')).toHaveLength(1);

    // Back to the same reveal after a pause: the button already says thanks.
    await page.goto('/learn');
    await page.goto('/daily');
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(flagButton(page)).toHaveText('Flagged, thanks');
    await flagButton(page).click({ force: true });
    await expect(page.getByTestId('flag-dialog')).toHaveCount(0);
    expect(sent.requests).toHaveLength(1);
  });

  test('closing without a choice sends nothing: ×, Esc and the backdrop', async ({ page }) => {
    const { sent, beacons } = await setup(page);
    await toReveal(page);
    const dialog = page.getByTestId('flag-dialog');

    await flagButton(page).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close without flagging' }).click();
    await expect(dialog).toHaveCount(0);

    await flagButton(page).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await flagButton(page).click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);

    // Still unflagged, no request, no event, and the game behind it was not touched.
    await expect(flagButton(page)).toHaveText('Wrong subgenre?');
    await page.waitForTimeout(300);
    expect(sent.requests).toHaveLength(0);
    expect(beacons.filter((b) => b.body['e'] === 'track_flag')).toHaveLength(0);
    await expect(page.getByTestId('reveal')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('houser:flags'))).toBeNull();
  });

  test('keys inside the dialog stay inside it (L does not like the track)', async ({ page }) => {
    await setup(page);
    await toReveal(page);
    await flagButton(page).click();
    await page.keyboard.press('l');
    await expect(page.getByTestId('like')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('flag-choices').getByRole('button').nth(1)).toBeFocused();
  });

  test('a failed send says so, offers another try and records nothing', async ({ page }) => {
    const { sent, beacons } = await setup(page, 503);
    await toReveal(page);
    await flagButton(page).click();
    await page.getByRole('button', { name: /^Not sure, just not / }).click();
    await expect(flagButton(page)).toHaveText('Couldn’t send, try again');
    await expect(flagButton(page)).toBeEnabled();
    expect(sent.requests).toHaveLength(1);
    expect(beacons.filter((b) => b.body['e'] === 'track_flag')).toHaveLength(0);
    expect(await page.evaluate(() => localStorage.getItem('houser:flags'))).toBeNull();
    // It opens again.
    await flagButton(page).click();
    await expect(page.getByTestId('flag-dialog')).toBeVisible();
  });
});

test('practice flags too, as source "practice"', async ({ page }) => {
  const { sent } = await setup(page);
  await page.goto('/practice');
  await page.getByTestId('practice-start').click();
  await expect(page.getByTestId('round')).toBeVisible();
  await page.locator('[data-testid^="option-"]').first().click();
  await expect(page.getByTestId('reveal')).toBeVisible();
  await flagButton(page).click();
  await page.getByRole('button', { name: /^Not sure, just not / }).click();
  await expect(flagButton(page)).toHaveText('Flagged, thanks');
  expect(sent.bodies).toHaveLength(1);
  expect(sent.bodies[0]).toMatchObject({ source: 'practice', suggested: 'other' });
});
