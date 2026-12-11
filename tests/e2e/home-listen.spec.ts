import { devices, expect, test, type Page } from '@playwright/test';

/**
 * Home listening strip (H-01): on phones the subgenre strip plays each card's #1 track. The
 * network is mocked: `/api/previews` answers local WAV URLs, `/api/e` is recorded.
 */

const RATE = 8000;
const SECONDS = 8;

function wav(): Buffer {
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
  for (let i = 0; i < n; i++)
    buf[44 + i] = 128 + Math.round(50 * Math.sin((2 * Math.PI * 330 * i) / RATE));
  return buf;
}

interface Mocks {
  previewCalls: string[][];
  beacons: Record<string, unknown>[];
}

/** The URL the mock serves for a preview key: the key itself, so tests can tell tracks apart. */
const urlFor = (key: string) => `/__audio/${key.replace(/\W/g, '_')}.wav`;

async function mockNetwork(page: Page): Promise<Mocks> {
  const mocks: Mocks = { previewCalls: [], beacons: [] };
  const body = wav();
  await page.route('**/__audio/*.wav', (route) => {
    const headers = {
      'content-type': 'audio/wav',
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
    };
    const range = route.request().headers()['range'];
    const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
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
    mocks.previewCalls.push(ids);
    const previews = Object.fromEntries(
      ids.map((id) => [
        id,
        {
          url: urlFor(id),
          expiresAt: Date.now() + 15 * 60_000,
          duration: SECONDS,
          source: 'deezer',
        },
      ]),
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ previews, missing: [], cached: [] }),
    });
  });
  await page.route('**/api/e', (route) => {
    mocks.beacons.push(JSON.parse(route.request().postData() ?? 'null') as Record<string, unknown>);
    return route.fulfill({ status: 204 });
  });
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
  return mocks;
}

/** Sources of the elements that are playing right now. */
const playingSrcs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __audios: HTMLAudioElement[] }).__audios
      .filter((a) => !a.paused)
      .map((a) => new URL(a.src).pathname),
  );

const strip = (page: Page) => page.getByTestId('home-learn-strip');
const sound = (page: Page) => page.getByTestId('home-sound');
const cardKey = (page: Page, i: number) =>
  strip(page)
    .locator(':scope > li')
    .nth(i)
    .getAttribute('data-track-key')
    .then((k) => k ?? '');

async function swipeTo(page: Page, i: number) {
  await strip(page).evaluate((el, n) => {
    (el.children[n] as HTMLElement).scrollIntoView({ inline: 'start', block: 'nearest' });
  }, i);
}

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
const pixel = { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch };

test.describe('home listening strip (phone)', () => {
  // The service worker takes over the page a moment after load; requests through it bypass
  // `page.route`, so the real /api/previews would answer partway through (as in admin.spec.ts).
  test.use({ ...pixel, reducedMotion: 'reduce', serviceWorkers: 'block' });

  async function open(page: Page) {
    const mocks = await mockNetwork(page);
    await page.goto('/');
    await strip(page).scrollIntoViewIfNeeded();
    await expect(strip(page)).toHaveAttribute('data-enhanced', '');
    await expect(sound(page)).toBeVisible();
    return mocks;
  }

  test('sound on plays the focused card, a swipe switches, a clip end advances, off stops', async ({
    page,
  }) => {
    const mocks = await open(page);
    const k0 = await cardKey(page, 0);
    const k1 = await cardKey(page, 1);
    const k2 = await cardKey(page, 2);
    expect(k0 && k1 && k2).toBeTruthy();

    // Nothing is looked up before the first tap.
    await page.waitForTimeout(500);
    expect(mocks.previewCalls).toEqual([]);
    await expect(page.getByTestId('home-learn-strip').locator('[data-focused]')).toHaveCount(1);
    await expect(page.locator('[data-listen-count]')).toHaveText('1 / 15');

    // The tap: one queue with every card's track (the focused one first), and card 1 plays.
    await sound(page).click();
    await expect(sound(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => playingSrcs(page)).toEqual([urlFor(k0)]);
    const asked = mocks.previewCalls.flat();
    expect(mocks.previewCalls[0]?.[0]).toBe(k0);
    expect(asked).toEqual(expect.arrayContaining([k0, k1, k2]));
    expect(mocks.previewCalls.length).toBeLessThanOrEqual(2); // the API takes 10 ids per call
    await expect(page.getByTestId('home-now')).toContainText('♪');

    // Swipe to card 2: after the strip settles, its track takes over.
    await swipeTo(page, 1);
    await expect(page.locator('[data-listen-count]')).toHaveText('2 / 15');
    await expect.poll(() => playingSrcs(page)).toEqual([urlFor(k1)]);
    expect(mocks.previewCalls.flat().length).toBe(asked.length); // no new lookups

    // The clip ends: the strip moves on to card 3, which plays.
    await page.evaluate(() => {
      const a = (window as unknown as { __audios: HTMLAudioElement[] }).__audios.find(
        (x) => !x.paused,
      );
      if (a) a.currentTime = a.duration - 0.2;
    });
    await expect(page.locator('[data-listen-count]')).toHaveText('3 / 15');
    await expect.poll(() => playingSrcs(page)).toEqual([urlFor(k2)]);

    // Tap again: sound off, nothing plays.
    await sound(page).click();
    await expect(sound(page)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => playingSrcs(page)).toEqual([]);

    const events = mocks.beacons.map((b) => b['e']);
    expect(events).toContain('home_sound_on');
    expect(mocks.beacons.filter((b) => b['e'] === 'home_listen').map((b) => b['subgenre'])).toEqual(
      await Promise.all(
        [0, 1, 2].map((i) => strip(page).locator(':scope > li').nth(i).getAttribute('data-slug')),
      ),
    );
  });

  test('leaving the section pauses, coming back resumes', async ({ page }) => {
    await open(page);
    const k0 = await cardKey(page, 0);
    await sound(page).click();
    await expect.poll(() => playingSrcs(page)).toEqual([urlFor(k0)]);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => playingSrcs(page)).toEqual([]);
    await expect(sound(page)).toHaveAttribute('aria-pressed', 'true');
    await strip(page).scrollIntoViewIfNeeded();
    await expect.poll(() => playingSrcs(page)).toEqual([urlFor(k0)]);
  });

  test('the now-playing chip fills as the clip plays', async ({ page }) => {
    await open(page);
    await sound(page).click();
    const card = strip(page).locator(':scope > li[data-focused]');
    await expect(card).toHaveAttribute('data-listening', '');
    const fill = card.getByTestId('progress-fill');
    await expect(fill).toBeVisible();
    await expect(fill).toHaveAttribute('aria-hidden', 'true');
    // The inverted copy carries the same text as the chip's readable label.
    await expect(fill.locator('.listen-now__fill-text')).toHaveText(
      await card.locator('.listen-now__label').innerText(),
    );
    const share = () => card.evaluate((el) => Number(el.style.getPropertyValue('--p')));
    await expect.poll(share).toBeGreaterThan(0.1);
    const clip = await fill.evaluate((el) => getComputedStyle(el).clipPath);
    expect(clip).toMatch(/^inset\(/);
  });

  test('a card is still a plain link', async ({ page }) => {
    await open(page);
    const first = strip(page).locator(':scope > li').first();
    const slug = await first.getAttribute('data-slug');
    await first.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/subgenres/${slug}/?$`));
  });

  test('the phone heading, with the count from the data', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#learn-h')).toHaveText('Swipe through 15 kinds of house.', {
      useInnerText: true,
    });
  });

  test('without JavaScript: the plain strip and no sound button', async ({ browser }) => {
    const ctx = await browser.newContext({ ...pixel, javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(strip(page).locator('[data-testid="subgenre-card"]')).toHaveCount(15);
    await expect(sound(page)).toBeHidden();
    await ctx.close();
  });
});

test.describe('home listening strip (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

  test('no sound button, no counter, the old heading and no strip script', async ({ page }) => {
    const mocks = await mockNetwork(page);
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto('/');
    await strip(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await expect(page.locator('#learn-h')).toHaveText('15 kinds of house. Each has a shape.', {
      useInnerText: true,
    });
    await expect(sound(page)).toBeHidden();
    await expect(page.locator('[data-listen-ui]')).toBeHidden();
    await expect(strip(page)).not.toHaveAttribute('data-enhanced');
    expect(scripts.some((s) => s.includes('home-listen'))).toBe(false);
    expect(mocks.previewCalls).toEqual([]);
    // Several cards side by side, as before.
    const w = await strip(page)
      .locator(':scope > li')
      .first()
      .evaluate((el) => el.clientWidth);
    expect(w).toBeLessThanOrEqual(16 * 16);
  });
});
