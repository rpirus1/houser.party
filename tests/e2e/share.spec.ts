import { expect, test, type Page } from '@playwright/test';

/**
 * The result screen, the share actions and the static share pages (W2-06, D10). The game tests need
 * the fixture daily games from the local e2e build (`pnpm build:e2e`), whose tracks have no provider
 * ids, so no audio is involved. `/api/e` is intercepted: nothing here writes a data point.
 */

// Same default as `SITE_URL` in src/lib/site-config.ts.
const SITE = (process.env.HOUSER_SITE_URL ?? 'https://houser.ruslan-pirus.workers.dev').replace(
  /\/+$/,
  '',
);
const EPOCH = '2026-11-01'; // GAME_EPOCH; day #1

interface Round {
  answer: string;
  options: string[];
  hint: string | null;
}

const utcToday = () => new Date().toISOString().slice(0, 10);
const dayNumber = (date: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${EPOCH}T00:00:00Z`)) / 86_400_000) + 1;

async function captureBeacons(page: Page): Promise<Record<string, unknown>[]> {
  const beacons: Record<string, unknown>[] = [];
  await page.route('**/api/e', (route) => {
    beacons.push(JSON.parse(route.request().postData() ?? 'null') as Record<string, unknown>);
    return route.fulfill({ status: 204 });
  });
  return beacons;
}

/**
 * Plays today's game by pointer: right (with the hint when there is one), wrong, right, wrong,
 * right. Returns the row and the label the result screen must show.
 */
async function playGame(page: Page) {
  const res = await page.request.get(`/daily/${utcToday()}.json`);
  const rounds = ((await res.json()) as { rounds: Round[] }).rounds;
  await page.goto('/daily');
  await page.getByRole('button', { name: /^Play today/ }).click();
  const markers: string[] = [];
  const labels: string[] = [];
  for (const [i, round] of rounds.entries()) {
    await expect(page.getByTestId('round')).toBeVisible();
    const right = i % 2 === 0;
    let hinted = false;
    if (i === 0 && round.hint) {
      await page.getByRole('button', { name: /^Hint/ }).click();
      hinted = true;
    }
    const wrong = round.options.find((o) => o !== round.answer) as string;
    await page.getByTestId(`option-${right ? round.answer : wrong}`).click();
    await page.getByTestId('next').click();
    markers.push(!right ? '🟥' : hinted ? '🟨' : '🟩');
    labels.push(
      `${i === 0 ? 'Round' : 'round'} ${i + 1} ${!right ? 'wrong' : hinted ? 'correct with hint' : 'correct'}`,
    );
  }
  await expect(page.getByTestId('score')).toBeVisible();
  return {
    row: markers.join(''),
    label: labels.join(', '),
    score: markers.filter((m) => m !== '🟥').length,
  };
}

test.describe('result screen', () => {
  test.skip(!!process.env.E2E_BASE_URL, 'needs the fixture games from the local e2e build');
  test.use({ timezoneId: 'UTC' });

  test('shows the score, the emoji row with a text equivalent, and the share text', async ({
    page,
  }) => {
    await captureBeacons(page);
    const { row, label, score } = await playGame(page);

    await expect(page.getByTestId('score-value')).toHaveText(String(score));
    const emoji = page.getByTestId('emoji-row');
    await expect(emoji).toContainText(row);
    // Screen readers get words: the squares are aria-hidden, the label is in the text.
    await expect(emoji.locator('[aria-hidden="true"]')).toHaveText(row);
    await expect(emoji.locator('.sr-only')).toHaveText(label);

    // Every round lists its answer; a missed one also links to the subgenre.
    for (let i = 1; i <= 5; i++) {
      const row = page.getByTestId(`result-${i}`);
      const more = row.getByRole('link', { name: /^More on / });
      if ((await row.textContent())?.includes('Wrong')) {
        await expect(more).toHaveAttribute('href', /^\/subgenres\/[a-z0-9-]+$/);
      } else {
        await expect(more).toHaveCount(0);
      }
    }

    await expect(page.getByTestId('share-preview')).toHaveText(
      `Houser Daily #${dayNumber(utcToday())} · ${score}/5\n${row}\n${SITE}/daily/share/${score}`,
    );
    await expect(page.getByTestId('countdown')).toHaveText(/^(\d+ h )?\d+ min$/);
  });

  test('Share falls back to the clipboard, says "Copied" and sends share_tap', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    // No share sheet: the clipboard is the only way.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    const beacons = await captureBeacons(page);
    const { row, score } = await playGame(page);

    await page.getByRole('button', { name: 'Share result' }).click();
    await expect(page.getByTestId('share-status')).toHaveText('Copied to clipboard.');
    // Windows clipboards turn LF into CRLF.
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    const copied = clip.split('\r\n').join('\n');
    expect(copied).toBe(
      `Houser Daily #${dayNumber(utcToday())} · ${score}/5\n${row}\n${SITE}/daily/share/${score}`,
    );
    await expect
      .poll(() => beacons.filter((b) => b['e'] === 'share_tap'))
      .toEqual([
        {
          e: 'share_tap',
          path: expect.stringMatching(/^\/daily\/?$/) as unknown as string,
          method: 'clipboard',
          score,
        },
      ]);
  });

  test('Share uses the share sheet when there is one, with text and url', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __shared: unknown[] };
      w.__shared = [];
      navigator.share = (data) => {
        w.__shared.push(data);
        return Promise.resolve();
      };
    });
    const beacons = await captureBeacons(page);
    const { row, score } = await playGame(page);

    await page.getByRole('button', { name: 'Share result' }).click();
    await expect(page.getByTestId('share-status')).toHaveText('Shared.');
    expect(
      await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared),
    ).toEqual([
      {
        text: `Houser Daily #${dayNumber(utcToday())} · ${score}/5\n${row}`,
        url: `${SITE}/daily/share/${score}`,
      },
    ]);
    await expect
      .poll(() => beacons.filter((b) => b['e'] === 'share_tap').map((b) => b['method']))
      .toEqual(['web_share']);
  });

  test('a dismissed share sheet copies nothing and sends nothing', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.share = () => Promise.reject(new DOMException('dismissed', 'AbortError'));
    });
    const beacons = await captureBeacons(page);
    await playGame(page);
    await page.getByRole('button', { name: 'Share result' }).click();
    await page.waitForTimeout(300);
    await expect(page.getByTestId('share-status')).toHaveText('');
    expect(beacons.filter((b) => b['e'] === 'share_tap')).toEqual([]);
  });

  test('Save story image downloads the 9:16 PNG when files cannot be shared', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    });
    const beacons = await captureBeacons(page);
    const { score } = await playGame(page);

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save story image' }).click();
    expect((await download).suggestedFilename()).toBe(`houser-daily-${score}.png`);
    await expect(page.getByTestId('share-status')).toHaveText('Story image saved.');
    await expect
      .poll(() => beacons.filter((b) => b['e'] === 'share_tap').map((b) => b['method']))
      .toEqual(['story']);
  });

  test('Save story image shares the file when the browser can', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __files: { name: string; type: string }[] };
      w.__files = [];
      navigator.canShare = () => true;
      navigator.share = (data) => {
        for (const f of data?.files ?? []) w.__files.push({ name: f.name, type: f.type });
        return Promise.resolve();
      };
    });
    await captureBeacons(page);
    const { score } = await playGame(page);
    await page.getByRole('button', { name: 'Save story image' }).click();
    await expect(page.getByTestId('share-status')).toHaveText('Shared.');
    expect(
      await page.evaluate(() => (window as unknown as { __files: unknown[] }).__files),
    ).toEqual([{ name: `houser-daily-${score}.png`, type: 'image/png' }]);
  });

  test('keyboard only: both share buttons are reachable by Tab and announced', async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await captureBeacons(page);
    await playGame(page);
    await expect(page.locator('#score-h')).toBeFocused();

    const reach = async (name: string) => {
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => {
          const el = document.activeElement;
          return el?.tagName === 'BUTTON' ? (el.textContent ?? '').trim() : '';
        });
        if (focused === name) return;
      }
      throw new Error(`Tab never reached "${name}"`);
    };

    await reach('Share result');
    await page.keyboard.press('Enter');
    // The status sits in a polite live region that exists before the text appears.
    const status = page.getByTestId('share-status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveText('Copied to clipboard.');

    await reach('Save story image');
    await expect(page.getByRole('button', { name: 'Save story image' })).toBeFocused();
  });
});

test.describe('share pages', () => {
  for (const score of [0, 1, 2, 3, 4, 5]) {
    test(`/daily/share/${score}: copy, play link, noindex, absolute og:image`, async ({
      page,
      request,
    }) => {
      await page.goto(`/daily/share/${score}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        `I scored ${score}/5 on today’s Houser Daily.`,
      );
      await expect(page.getByText('Can you name the subgenre?')).toBeVisible();
      const play = page.getByRole('link', { name: 'Play today’s game' });
      await expect(play).toHaveAttribute('href', '/daily');

      const meta = (sel: string) => page.locator(sel).getAttribute('content');
      expect(await meta('meta[property="og:image"]')).toBe(`${SITE}/og/daily-score-${score}.png`);
      expect(await meta('meta[property="og:image:width"]')).toBe('1200');
      expect(await meta('meta[property="og:image:height"]')).toBe('630');
      expect(await meta('meta[property="og:image:alt"]')).toContain(`${score} out of 5`);
      expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
      expect(await meta('meta[name="twitter:image"]')).toBe(`${SITE}/og/daily-score-${score}.png`);
      expect(await meta('meta[name="robots"]')).toBe('noindex');

      // The card and the story exist as static files, as PNGs.
      for (const file of [`daily-score-${score}.png`, `daily-score-${score}-story.png`]) {
        const res = await request.get(`/og/${file}`);
        expect(res.status()).toBe(200);
        expect(res.headers()['content-type']).toContain('image/png');
      }
    });
  }

  test('there is no page for a score outside 0–5, and no redirect on the page', async ({
    page,
  }) => {
    expect((await page.request.get('/daily/share/6')).status()).toBe(404);
    await page.goto('/daily/share/3');
    await page.waitForTimeout(300);
    expect(new URL(page.url()).pathname).toMatch(/^\/daily\/share\/3\/?$/);
  });

  test('the share page ships no JavaScript of its own', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto('/daily/share/2');
    await page.waitForLoadState('networkidle');
    expect(scripts).toEqual([]);
  });
});
