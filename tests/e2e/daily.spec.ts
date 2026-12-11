import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * The daily game at /daily (W2-05). The e2e build writes **fixture** games (`pnpm build:e2e`, which
 * runs `build-daily-games --fixtures`), so there is a game for every day from yesterday (UTC) for
 * 60 days. The network is mocked: `/api/previews` returns local WAV URLs and fixture tracks, which
 * have no provider ids, get fake Deezer ids in the daily JSON, so nothing here touches Deezer.
 */

test.skip(!!process.env.E2E_BASE_URL, 'needs the fixture games from the local e2e build');

// ------------------------------------------------------------------------------- helpers

const RATE = 8000;
const SECONDS = 30;

/** A 30 s 8-bit mono sine WAV, small enough to build per run. */
function wav(freq: number): Buffer {
  const n = RATE * SECONDS;
  const buf = Buffer.alloc(44 + n);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) {
    buf[44 + i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * freq * i) / RATE));
  }
  return buf;
}

interface Round {
  answer: string;
  options: string[];
  hint: string | null;
  providers: { deezer_id?: number };
}
interface Game {
  date: string;
  rounds: Round[];
}

const DATE_FILE = /\/daily\/(\d{4}-\d{2}-\d{2})\.json$/;

/** `YYYY-MM-DD` + days, in UTC. */
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const utcToday = () => new Date().toISOString().slice(0, 10);

interface Mocks {
  previewCalls: string[];
  dailyRequests: string[];
  games: Map<string, Game>;
}

/**
 * Daily files come from the build but get fake Deezer ids, and the preview API and audio files are
 * served locally. `expiresAt` follows the page clock, so a frozen clock never sees "expired" URLs.
 */
async function mock(page: Page, opts: { pageNow?: () => number } = {}): Promise<Mocks> {
  const mocks: Mocks = { previewCalls: [], dailyRequests: [], games: new Map() };

  await page.route(DATE_FILE, async (route: Route) => {
    const date = DATE_FILE.exec(route.request().url())?.[1] ?? '';
    mocks.dailyRequests.push(date);
    const res = await route.fetch();
    if (!res.ok()) return route.fulfill({ response: res });
    const game = (await res.json()) as Game;
    game.rounds.forEach((r, i) => {
      r.providers = { ...r.providers, deezer_id: r.providers.deezer_id ?? 9000 + i };
    });
    mocks.games.set(date, game);
    return route.fulfill({ response: res, json: game });
  });

  await page.route('**/__audio/*.wav', (route) => {
    const hz = 220 + 110 * (Number(/(\d+)\.wav$/.exec(route.request().url())?.[1] ?? 0) % 5);
    const body = wav(hz);
    const m = /bytes=(\d*)-(\d*)/.exec(route.request().headers()['range'] ?? '');
    const headers = {
      'content-type': 'audio/wav',
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
    };
    if (!m) return route.fulfill({ status: 200, headers, body });
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
    return route.fulfill({
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${body.length}` },
      body: body.subarray(start, end + 1),
    });
  });

  await page.route('**/api/previews*', (route) => {
    const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
    mocks.previewCalls.push(ids.join(','));
    const now = opts.pageNow?.() ?? Date.now();
    const previews = Object.fromEntries(
      ids.map((id) => [
        id,
        {
          url: `/__audio/${id.replace(/\D/g, '')}.wav`,
          expiresAt: now + 15 * 60_000,
          duration: SECONDS,
          source: 'deezer',
        },
      ]),
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({ previews, missing: [], cached: [] }),
    });
  });

  return mocks;
}

/** Record every `new Audio()` so tests can ask which elements are actually playing. */
async function trackAudioElements(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __audios: HTMLAudioElement[]; Audio: typeof Audio };
    w.__audios = [];
    const Orig = w.Audio;
    w.Audio = function (this: unknown, ...args: ConstructorParameters<typeof Audio>) {
      const a = new Orig(...args);
      w.__audios.push(a);
      return a;
    } as unknown as typeof Audio;
    w.Audio.prototype = Orig.prototype;
  });
}

const audibleCount = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __audios: HTMLAudioElement[] }).__audios.filter((a) => !a.paused)
        .length,
  );

// ------------------------------------------------------------------------------ full flow

test.describe('full game, keyboard only', () => {
  test.use({ timezoneId: 'UTC' });

  test('5 rounds from Start to the score screen without a pointer', async ({ page }) => {
    await trackAudioElements(page);
    const mocks = await mock(page);
    await page.goto('/daily');

    // Intro: Start has focus, so Enter starts.
    const start = page.getByRole('button', { name: /^Play today/ });
    await expect(start).toBeFocused();
    await page.keyboard.press('Enter');

    const game = mocks.games.get(utcToday());
    expect(game, "today's fixture game was requested").toBeTruthy();
    const rounds = (game as Game).rounds;
    expect(rounds).toHaveLength(5);

    // Round 1 starts playing by itself; Space (heading has focus, not a button) pauses and resumes.
    await expect(page.locator('#round-h')).toBeFocused();
    await expect.poll(() => audibleCount(page)).toBe(1);
    await page.keyboard.press(' ');
    await expect.poll(() => audibleCount(page)).toBe(0);
    await page.keyboard.press(' ');
    await expect.poll(() => audibleCount(page)).toBe(1);

    const wanted = [true, false, true, false, true];
    for (const [i, round] of rounds.entries()) {
      await expect(page.getByTestId('progress')).toContainText(`Round ${i + 1} of 5`);
      await expect(page.locator('#round-h')).toBeFocused();

      // A hint in the first two rounds (when the round has one).
      if (i < 2 && round.hint) {
        await page.keyboard.press('h');
        await expect(page.getByTestId('hint')).toContainText(round.hint);
        await expect(page.getByTestId('announcer')).toContainText('Hint:');
      }

      const right = round.options.indexOf(round.answer);
      const choice = wanted[i] ? right : (right + 1) % 4;
      await page.keyboard.press(String(choice + 1));

      // Reveal: icon + text, focus on the verdict, live announcement, DNA overlay.
      const reveal = page.getByTestId('reveal');
      await expect(reveal).toBeVisible();
      await expect(reveal).toHaveAttribute('data-correct', String(wanted[i]));
      await expect(page.getByTestId('verdict')).toHaveText(wanted[i] ? 'Correct' : 'Not quite');
      // No chip or icon: the circles above show the outcome, the heading says it to screen readers.
      await expect(reveal.locator('h2 svg')).toHaveCount(0);
      await expect(page.locator('#reveal-h')).toBeFocused();
      await expect(page.getByTestId('announcer')).toHaveText(
        wanted[i] ? /^Correct\. It was / : /^Not quite\. It was .* You picked /,
      );
      await expect(page.getByTestId('dna-overlay')).toBeVisible();
      await expect(page.getByTestId('dna-overlay').locator('svg[role="img"]')).toHaveCount(1);
      // Right: the answer's Star alone. Wrong: the answer over your pick, with its key.
      await expect(page.getByTestId('dna-overlay').locator('svg.dna--pair')).toHaveCount(
        wanted[i] ? 0 : 1,
      );
      await expect(page.getByTestId('dna-overlay').locator('.dna-key')).toHaveCount(
        wanted[i] ? 0 : 1,
      );
      // The tertiary links sit behind the "i": More on the answer, and the compare or the pick.
      await page.getByTestId('reveal-info').click();
      const info = page.getByTestId('info-dialog');
      await expect(info.getByRole('link')).toHaveCount(wanted[i] ? 1 : 2);
      await expect(info.getByRole('link').first()).toHaveAttribute('target', '_blank');
      await page.keyboard.press('Escape');
      await expect(info).toHaveCount(0);
      await page.locator('#reveal-h').focus();

      await page.keyboard.press('Enter');
    }

    // Score screen.
    await expect(page.getByTestId('score')).toBeVisible();
    await expect(page.locator('#score-h')).toBeFocused();
    await expect(page.getByTestId('score-value')).toHaveText('3');
    await expect(page.getByTestId('score-hints')).toContainText(
      `Hints used in ${rounds.slice(0, 2).filter((r) => r.hint).length} of 5 rounds`,
    );
    for (const [i, ok] of wanted.entries()) {
      await expect(page.getByTestId(`result-${i + 1}`)).toContainText(ok ? 'Correct' : 'Wrong');
    }
    // Audio stops when the game ends.
    await expect.poll(() => audibleCount(page)).toBe(0);

    // One preview lookup for the whole game: all 5 rounds in a single batch.
    expect(mocks.previewCalls).toHaveLength(1);
    expect(mocks.previewCalls[0]?.split(',')).toHaveLength(5);
  });

  test('pointer users get the same flow, and starting a round stops the previous audio', async ({
    page,
  }) => {
    await trackAudioElements(page);
    const mocks = await mock(page);
    await page.goto('/daily');
    await page.getByRole('button', { name: /^Play today/ }).click();
    const game = mocks.games.get(utcToday()) as Game;

    await expect.poll(() => audibleCount(page)).toBe(1);
    const first = game.rounds[0] as Round;
    await page.getByTestId(`option-${first.answer}`).click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    // The reveal does not cut the music.
    expect(await audibleCount(page)).toBe(1);
    await page.getByTestId('next').click();
    await expect(page.getByTestId('round')).toBeVisible();
    // Next round: the old track faded out, the new one plays. Never two at once.
    await expect.poll(() => audibleCount(page)).toBe(1);
    expect(mocks.previewCalls).toHaveLength(1);
  });
});

// ----------------------------------------------------------------- local-date boundary

/**
 * The game for "today" is the one for the device's LOCAL date. Each instant below has the same
 * UTC date as another one with a different local date, so a UTC-based pick would fail.
 */
test.describe('local date boundary', () => {
  const day = addDays(utcToday(), 2);

  const cases: { name: string; tz: string; at: string; expected: string }[] = [
    // UTC+14: 23:59 local on `day` is 09:59Z (UTC date `day`); 00:01 local the next day is 10:01Z,
    // still UTC date `day`.
    { name: 'UTC+14 23:59', tz: 'Pacific/Kiritimati', at: `${day}T09:59:00Z`, expected: day },
    {
      name: 'UTC+14 00:01 next day',
      tz: 'Pacific/Kiritimati',
      at: `${day}T10:01:00Z`,
      expected: addDays(day, 1),
    },
    // UTC−11: 23:59 local on `day` is 10:59Z the next UTC day.
    {
      name: 'UTC-11 23:59 (UTC is already tomorrow)',
      tz: 'Pacific/Pago_Pago',
      at: `${addDays(day, 1)}T10:59:00Z`,
      expected: day,
    },
    {
      name: 'UTC-11 00:01 next day',
      tz: 'Pacific/Pago_Pago',
      at: `${addDays(day, 1)}T11:01:00Z`,
      expected: addDays(day, 1),
    },
  ];

  for (const c of cases) {
    test(`${c.name}: loads ${c.expected}`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ timezoneId: c.tz, baseURL: baseURL as string });
      const page = await context.newPage();
      const at = new Date(c.at);
      const mocks = await mock(page, { pageNow: () => at.getTime() });
      await page.clock.setFixedTime(at);
      await page.goto('/daily');
      await expect(page.getByTestId('daily-intro')).toBeVisible();
      expect(mocks.dailyRequests).toEqual([c.expected]);
      expect(mocks.games.get(c.expected)?.date).toBe(c.expected);
      await context.close();
    });
  }
});

// --------------------------------------------------------------- empty and error states

test.describe('states without a game', () => {
  test('zero daily files (no approved tracks yet) shows the empty state, not an error', async ({
    page,
  }) => {
    // What a production build with no approved tracks serves: no files under /daily.
    await page.route(/\/daily\/[^/]+\.json$/, (route) =>
      route.fulfill({ status: 404, body: 'Not found' }),
    );
    await page.goto('/daily');
    await expect(page.getByTestId('daily-empty')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No game today yet' })).toBeVisible();
    await expect(page.getByTestId('daily-error')).toHaveCount(0);
    await expect(page.getByTestId('daily-game')).toHaveAttribute('data-state', 'none');
    // The nearest-date shortcut is dev-only.
    await expect(page.getByTestId('dev-nearest')).toHaveCount(0);
  });

  test('a host that answers 200 with an HTML page is still "no game today"', async ({ page }) => {
    await page.route(/\/daily\/[^/]+\.json$/, (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html>fallback</html>' }),
    );
    await page.goto('/daily');
    await expect(page.getByTestId('daily-empty')).toBeVisible();
  });

  test('a network failure shows an error with a retry that recovers', async ({ page }) => {
    let fail = true;
    await page.route(DATE_FILE, (route) => (fail ? route.abort('failed') : route.continue()));
    await page.goto('/daily');
    await expect(page.getByTestId('daily-error')).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('daily-intro')).toBeVisible();
  });
});
