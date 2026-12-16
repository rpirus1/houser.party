import { expect, test, type Page } from '@playwright/test';

/**
 * Product analytics (W2-10, D35). `/api/e` is intercepted in the browser tests, so nothing here
 * writes a data point. The game tests need the fixture daily games from the local e2e build.
 * Fixture tracks have no provider ids, so rounds have no preview and no audio is involved.
 */

interface Beacon {
  contentType: string;
  body: Record<string, unknown>;
}

/** Answer `/api/e` with `status` and record each body the page sends. */
async function captureBeacons(page: Page, status = 204): Promise<Beacon[]> {
  const beacons: Beacon[] = [];
  await page.route('**/api/e', (route) => {
    const req = route.request();
    beacons.push({
      contentType: req.headers()['content-type'] ?? '',
      body: JSON.parse(req.postData() ?? 'null') as Record<string, unknown>,
    });
    return route.fulfill({ status, body: status === 204 ? undefined : 'nope' });
  });
  return beacons;
}

interface Round {
  answer: string;
  options: string[];
  hint: string | null;
  difficulty: string;
}

// The preview (like Cloudflare) serves `/daily/`; the server drops the trailing slash when it stores it.
const DAILY = expect.stringMatching(/^\/daily\/?$/) as unknown as string;

const utcToday = () => new Date().toISOString().slice(0, 10);

/** Plays today's game by pointer: right, wrong, right, wrong, right, with a hint in round 1. */
async function playGame(page: Page): Promise<{ rounds: Round[]; hinted: number }> {
  const res = await page.request.get(`/daily/${utcToday()}.json`);
  const rounds = ((await res.json()) as { rounds: Round[] }).rounds;
  await page.goto('/daily');
  await page.getByRole('button', { name: /^Play today/ }).click();
  let hinted = 0;
  for (const [i, round] of rounds.entries()) {
    await expect(page.getByTestId('round')).toBeVisible();
    if (i === 0 && round.hint) {
      await page.getByRole('button', { name: /^Hint/ }).click();
      hinted++;
    }
    const wrong = round.options.find((o) => o !== round.answer) as string;
    await page.getByTestId(`option-${i % 2 === 0 ? round.answer : wrong}`).click();
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('score')).toBeVisible();
  return { rounds, hinted };
}

test.describe('page views', () => {
  test('one page_view beacon per page: path, campaign and context flags, as text/plain', async ({
    page,
  }) => {
    const beacons = await captureBeacons(page);
    await page.goto('/learn?utm_source=newsletter#top');
    await expect.poll(() => beacons.length).toBe(1);
    expect(beacons[0]).toEqual({
      contentType: expect.stringContaining('text/plain') as unknown as string,
      // No query or hash in the path; the utm_source rides along as a campaign tag, and Playwright's
      // browser reports navigator.webdriver, so the server will label it a bot (MET-01, D71).
      body: {
        e: 'page_view',
        path: expect.stringMatching(/^\/learn\/?$/) as unknown as string,
        utm: 'newsletter',
        wd: true,
      },
    });
    // Nothing else follows on an idle page.
    await page.waitForTimeout(300);
    expect(beacons).toHaveLength(1);
  });

  test('a page keeps working when /api/e fails', async ({ page }) => {
    await captureBeacons(page, 500);
    await page.goto('/learn');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test.describe('game events', () => {
  test.skip(!!process.env.E2E_BASE_URL, 'needs the fixture games from the local e2e build');
  test.use({ timezoneId: 'UTC' });

  test('a full game sends start, five rounds and complete', async ({ page }) => {
    const beacons = await captureBeacons(page);
    const { rounds, hinted } = await playGame(page);
    const events = () => beacons.map((b) => b.body).filter((b) => b['e'] !== 'page_view');
    await expect.poll(() => events().length).toBe(7);

    const sent = events();
    // A first game on this device: only the coarse first-play bucket rides along (W2-07, D35).
    expect(sent[0]).toEqual({ e: 'game_start', path: DAILY, days_since_first_play: '0', wd: true });
    for (const [i, round] of rounds.entries()) {
      expect(sent[i + 1]).toEqual({
        e: 'game_round',
        path: DAILY,
        round: i + 1,
        difficulty: round.difficulty,
        correct: i % 2 === 0,
        hint_used: i === 0 && hinted === 1,
        subgenre: round.answer,
        picked: expect.any(String) as unknown as string,
        days_since_first_play: '0',
        wd: true,
      });
      // The pick is the answer exactly when the round was right (MET-01: confusion pairs).
      expect(sent[i + 1]?.['picked'] === round.answer).toBe(i % 2 === 0);
    }
    // First game on this device: a streak of one, counted with today's game (MET-01).
    expect(sent[6]).toEqual({
      e: 'game_complete',
      path: DAILY,
      score: 3,
      hints: hinted,
      days_since_first_play: '0',
      streak: '1',
      wd: true,
    });
    // The page view for /daily came first, and every body is small.
    expect(beacons[0]?.body).toEqual({ e: 'page_view', path: DAILY, wd: true });
    for (const b of beacons) expect(JSON.stringify(b.body).length).toBeLessThan(300);
  });

  test('the game never waits for an endpoint that hangs', async ({ page }) => {
    // An endpoint that never answers must not hold anything up.
    await page.route('**/api/e', () => new Promise(() => undefined));
    await playGame(page);
    await expect(page.getByTestId('score-value')).toHaveText('3');
  });

  for (const mode of ['500', 'abort'] as const) {
    test(`the game still works when /api/e ${mode === '500' ? 'returns 500' : 'is unreachable'}`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      if (mode === '500') await captureBeacons(page, 500);
      else await page.route('**/api/e', (route) => route.abort('failed'));
      await playGame(page);
      await expect(page.getByTestId('score-value')).toHaveText('3');
      expect(errors).toEqual([]);
    });
  }
});

test.describe('the real endpoint (no binding locally: validated, then dropped)', () => {
  test.skip(!!process.env.E2E_BASE_URL, 'would write data points on a deployed site');

  const post = (
    request: import('@playwright/test').APIRequestContext,
    baseURL: string | undefined,
    data: string,
    headers: Record<string, string> = {},
  ) =>
    request.post('/api/e', {
      data,
      headers: {
        'content-type': 'text/plain',
        origin: new URL(baseURL as string).origin,
        ...headers,
      },
    });

  test('204 for a valid event, no body', async ({ request, baseURL }) => {
    const res = await post(request, baseURL, '{"e":"page_view","path":"/learn"}');
    expect(res.status()).toBe(204);
    expect(await res.text()).toBe('');
  });

  test('400 for an unknown event or bad props', async ({ request, baseURL }) => {
    expect((await post(request, baseURL, '{"e":"purchase"}')).status()).toBe(400);
    expect((await post(request, baseURL, '{"e":"page_view","path":"x"}')).status()).toBe(400);
    expect((await post(request, baseURL, 'not json')).status()).toBe(400);
  });

  test('403 from another origin, 405 for GET, 413 over 1 KB', async ({ request, baseURL }) => {
    const ev = '{"e":"page_view","path":"/"}';
    expect((await post(request, baseURL, ev, { origin: 'https://evil.example' })).status()).toBe(
      403,
    );
    expect((await request.get('/api/e')).status()).toBe(405);
    expect(
      (
        await post(request, baseURL, `{"e":"page_view","path":"/","p":"${'x'.repeat(1100)}"}`)
      ).status(),
    ).toBe(413);
  });
});
