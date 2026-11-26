import { expect, test, type Page } from '@playwright/test';

/**
 * Global audio controller on /dev/audio. The network is mocked: `/api/previews` returns local WAV
 * URLs, so the tests exercise the real element, Web Audio graph and keyboard handling without
 * depending on Deezer.
 */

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
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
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

const KERRI = 'dz:63413893';
const BLACK_COFFEE = 'dz:126419475';
const FISHER = 'dz:574823082';

interface MockOptions {
  /** The first answer for Rain points at a URL that 404s (an expired link). */
  expireFirst?: boolean;
}

async function mockPreviews(page: Page, opts: MockOptions = {}) {
  const files = new Map<string, Buffer>();
  const apiCalls: string[] = [];
  let served404 = false;
  let expiredGiven = false;

  await page.route('**/__audio/*.wav', async (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split('/').pop() ?? '';
    if (name.startsWith('expired')) {
      served404 = true;
      return route.fulfill({ status: 404, body: 'gone' });
    }
    const hz = 220 + 110 * (Number(name.replace(/\D/g, '')) % 5);
    const body = files.get(name) ?? wav(hz);
    files.set(name, body);
    const range = route.request().headers()['range'];
    const headers = {
      'content-type': 'audio/wav',
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
    };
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

  await page.route('**/api/previews*', async (route) => {
    const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
    apiCalls.push(ids.join(','));
    const previews = Object.fromEntries(
      ids.map((id, i) => {
        const expired = opts.expireFirst && id === KERRI && !expiredGiven;
        if (expired) expiredGiven = true;
        return [
          id,
          {
            url: expired
              ? '/__audio/expired.wav'
              : `/__audio/${id.replace(/\D/g, '').slice(-3)}-${i}.wav`,
            expiresAt: Date.now() + 15 * 60_000,
            duration: SECONDS,
            source: id.startsWith('it:') ? 'itunes' : 'deezer',
            ...(id.startsWith('it:') ? { link: 'https://music.apple.com/x' } : {}),
          },
        ];
      }),
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({ previews, missing: [], cached: [] }),
    });
  });
  return { apiCalls, served404: () => served404 };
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
const playingTimes = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __audios: HTMLAudioElement[] }).__audios
      .filter((a) => !a.paused)
      .map((a) => a.currentTime),
  );

const buttonFor = (page: Page, id: string) => page.locator(`button[data-track-id="${id}"]`);

async function open(page: Page, opts?: MockOptions & { query?: string }) {
  await trackAudioElements(page);
  const mock = await mockPreviews(page, opts);
  await page.goto(`/dev/audio?spike=1${opts?.query ?? ''}`);
  await expect(buttonFor(page, KERRI)).toBeVisible();
  // Islands are hydrated once the click handlers exist.
  await expect(page.getByTestId('state-line')).toContainText('nothing');
  return mock;
}

test.describe('global audio controller', () => {
  test('a second track stops the first, across islands', async ({ page }) => {
    const { apiCalls } = await open(page);
    // The visible buttons were prefetched together in one batched request.
    await expect.poll(() => apiCalls.length).toBeGreaterThan(0);
    expect(apiCalls[0]?.split(',').length).toBeGreaterThan(1);

    const a = buttonFor(page, KERRI); // group A island
    const b = buttonFor(page, FISHER); // group B: a different island
    await a.click();
    await expect(a).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => audibleCount(page)).toBe(1);
    await expect(page.getByTestId('mini-title')).toHaveText('Rain');

    await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    await expect(a).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('mini-title')).toHaveText('Losing It');
    // After the 200 ms fade-out, exactly one element is still playing.
    await expect.poll(() => audibleCount(page)).toBe(1);

    // And the same from the other side, with a third track.
    await buttonFor(page, BLACK_COFFEE).click();
    await expect(b).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => audibleCount(page)).toBe(1);
    await expect(page.getByTestId('mini-title')).toHaveText('Superman');
  });

  test('pausing from the button stops the sound; the mini player follows', async ({ page }) => {
    await open(page);
    const a = buttonFor(page, KERRI);
    await a.click();
    await expect.poll(() => audibleCount(page)).toBe(1);
    await a.click();
    await expect(a).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => audibleCount(page)).toBe(0);
    await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('mini-toggle').click();
    await expect(a).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => audibleCount(page)).toBe(1);
  });

  test('keyboard only: Tab to a button, Space plays, arrows seek, Space pauses', async ({
    page,
  }) => {
    await open(page);
    const target = buttonFor(page, KERRI);

    for (let i = 0; i < 40; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(target).toBeFocused();

    await page.keyboard.press('Space');
    await expect(target).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => audibleCount(page)).toBe(1);

    // Seek forward: the playhead jumps ~5 s (playback itself has only run for a moment).
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await playingTimes(page))[0] ?? 0).toBeGreaterThan(4.5);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await playingTimes(page))[0] ?? 99).toBeLessThan(4);

    // Space on the focused button pauses (native button activation) ...
    await page.keyboard.press('Space');
    await expect(target).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => audibleCount(page)).toBe(0);

    // ... and Space with nothing focused resumes (the global shortcut).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Space');
    await expect(target).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => audibleCount(page)).toBe(1);
    await page.keyboard.press('Space');
    await expect(target).toHaveAttribute('aria-pressed', 'false');
  });

  test('the seek slider keeps the arrow keys', async ({ page }) => {
    await open(page);
    await buttonFor(page, KERRI).click();
    const slider = page.getByRole('slider', { name: 'Seek' });
    await expect(slider).toBeVisible();
    await slider.focus();
    const before = (await playingTimes(page))[0] ?? 0;
    // The slider moves by its own step (0.5 s); the global ±5 s seek must not also fire.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    const after = (await playingTimes(page))[0] ?? 0;
    expect(after).toBeGreaterThan(before + 0.5);
    expect(after).toBeLessThan(before + 4);
  });

  test('switchTo with keepOffset starts the other track at the same second', async ({ page }) => {
    await open(page);
    await buttonFor(page, KERRI).click();
    await expect.poll(() => audibleCount(page)).toBe(1);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight'); // ~10 s
    await expect.poll(async () => (await playingTimes(page))[0] ?? 0).toBeGreaterThan(9.5);

    await page.locator('#ab-b').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Superman');
    await expect.poll(() => audibleCount(page)).toBe(1);
    const [t] = await playingTimes(page);
    expect(t).toBeGreaterThan(9.5);
    expect(t).toBeLessThan(14);

    await page.locator('#ab-b0').click(); // same track: no-op while playing
    await page.locator('#ab-a').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Rain');
    await expect.poll(() => audibleCount(page)).toBe(1);
  });

  test('re-resolves the URL when playback fails (expired link)', async ({ page }) => {
    const mock = await open(page, { expireFirst: true });
    const asks = () => mock.apiCalls.filter((c) => c.split(',').includes(KERRI)).length;
    // The prefetch for the visible buttons hands out the bad URL first.
    await expect.poll(asks).toBe(1);
    await buttonFor(page, KERRI).click();
    await expect.poll(() => audibleCount(page)).toBe(1);
    expect(mock.served404()).toBe(true);
    expect(asks()).toBe(2);
    await expect(buttonFor(page, KERRI)).toHaveAttribute('aria-pressed', 'true');
  });

  test('shows the Apple Music link for an iTunes-sourced preview', async ({ page }) => {
    await open(page);
    await buttonFor(page, 'it:1408454985').scrollIntoViewIfNeeded();
    await buttonFor(page, 'it:1408454985').click();
    await expect(page.getByRole('link', { name: /Listen on Apple Music/ })).toHaveAttribute(
      'href',
      'https://music.apple.com/x',
    );
  });

  test('?fade=cut switches the strategy', async ({ page }) => {
    await open(page, { query: '&fade=cut' });
    await expect(page.getByTestId('fade-now')).toHaveText('cut');
    await buttonFor(page, KERRI).click();
    await expect.poll(() => audibleCount(page)).toBe(1);
  });
});
