import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * PWA (W2-09, D31): manifest, service worker control, offline fallback, and what must never be
 * cached. Service workers are tested in Chromium (the desktop and Pixel projects both are).
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'chromium only');

const AUDIO_HOSTS = /dzcdn\.net|mzstatic\.com|audio-ssl\.itunes\.apple\.com|deezer\.com/;

/** Visit `/` and wait until the service worker is active and controls the page. */
async function installServiceWorker(page: Page) {
  await page.goto('/');
  // `ready` resolves once a worker is active; precaching finishes before activation.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

/** Every request URL held by any Cache Storage cache. */
const cachedUrls = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });

test.describe('manifest and head tags', () => {
  test('the manifest is valid and its icons exist', async ({ page, request }) => {
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe('/manifest.webmanifest');

    const res = await request.get('/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({
      name: 'Houser',
      short_name: expect.any(String),
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#14110f',
      background_color: '#14110f',
    });
    expect(m.description).toBeTruthy();

    const icons = m.icons as { src: string; sizes: string; type: string; purpose?: string }[];
    const has = (sizes: string, purpose: string) =>
      icons.some((i) => i.sizes === sizes && (i.purpose ?? 'any') === purpose);
    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
    for (const icon of icons) {
      const r = await request.get(icon.src);
      expect(r.ok(), icon.src).toBe(true);
      expect(r.headers()['content-type']).toContain('image/png');
    }
    // The theme colour in the manifest matches the one in the head.
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      m.theme_color,
    );
  });

  test('iOS head tags and the apple-touch-icon are present', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
      'content',
      'yes',
    );
    await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute(
      'content',
      'yes',
    );
    await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveCount(1);
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      'content',
      'Houser',
    );
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect(touch).toBeTruthy();
    const r = await request.get(touch ?? '');
    expect(r.ok()).toBe(true);
    expect(r.headers()['content-type']).toContain('image/png');
  });

  test('sw.js and the manifest are served with no-cache', async ({ request }) => {
    for (const path of ['/sw.js', '/manifest.webmanifest']) {
      const r = await request.get(path);
      expect(r.ok(), path).toBe(true);
      expect(r.headers()['cache-control'], path).toBe('no-cache');
    }
  });

  test('the registration script is under 1 KB and is the only executable script on a content page', async ({
    request,
  }) => {
    // /learn has the slideshow's script since L-01 (D67); the subgenre index still ships none.
    const html = await (await request.get('/subgenres/')).text();
    const inline = [
      ...html.matchAll(/<script(?![^>]*\b(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/g),
    ].map((m) => m[1] ?? '');
    expect(inline).toHaveLength(1);
    expect(inline[0]).toContain("register('/sw.js')");
    expect(Buffer.byteLength(inline[0] ?? '')).toBeLessThan(1024);
    expect(html).not.toMatch(/<script[^>]*\bsrc=/); // content pages still ship no JS files
  });
});

test.describe('precache manifest', () => {
  test('holds the public pages, the offline page and the icons; never /dev or /api', async ({
    request,
  }) => {
    const sw = await (await request.get('/sw.js')).text();
    const urls = [...sw.matchAll(/url:[`'"]([^`'"]+)[`'"]/g)].map((m) => m[1] ?? '');
    expect(urls.length).toBeGreaterThan(10);
    expect(urls).toEqual(expect.arrayContaining(['/', 'learn/', 'offline/', 'subgenres/']));
    expect(urls.some((u) => u.startsWith('icons/'))).toBe(true);
    expect(urls.some((u) => u.startsWith('_astro/'))).toBe(true);
    expect(urls.filter((u) => /(^|\/)dev(\/|$)/.test(u) || u.includes('api/'))).toEqual([]);
    expect(urls.filter((u) => u.startsWith('daily/') || u.startsWith('og/'))).toEqual([]);
    expect(urls.filter((u) => /audio[^/]*\.astro_astro_type_script/.test(u))).toEqual([]);
  });
});

test.describe('service worker', () => {
  test('controls the page after the first visit and serves pages offline', async ({
    page,
    context,
  }) => {
    await installServiceWorker(page);
    const cached = await cachedUrls(page);
    expect(cached.some((u) => u.includes('/learn/'))).toBe(true);
    expect(cached.some((u) => u.includes('/offline/'))).toBe(true);

    await context.setOffline(true);
    try {
      // Cached pages load, from either URL form.
      await page.goto('/learn');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.goto('/subgenres/deep-house/');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      // An uncached route shows the offline page.
      await page.goto('/this-page-is-not-cached');
      await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    } finally {
      await context.setOffline(false);
    }
  });

  test('online, an unknown route is the real 404 and not the offline page', async ({ page }) => {
    await installServiceWorker(page);
    const res = await page.goto('/this-page-does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: "You're offline" })).toHaveCount(0);
  });
});

/** Mock a preview (API + CDN) for the audio page; the CDN host is a real Deezer preview host. */
async function mockPreview(context: BrowserContext) {
  const CDN = 'https://cdnt-preview.dzcdn.net/mock/a.wav';
  const n = 8000 * 30;
  const wav = Buffer.alloc(44 + n, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + n, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(n, 40);
  const seen = { api: 0, cdn: 0 };

  await context.route('https://cdnt-preview.dzcdn.net/**', async (route) => {
    seen.cdn++;
    const range = route.request().headers()['range'];
    const headers = {
      'content-type': 'audio/wav',
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
    };
    const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
    if (!m) return route.fulfill({ status: 200, headers, body: wav });
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), wav.length - 1) : wav.length - 1;
    return route.fulfill({
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${wav.length}` },
      body: wav.subarray(start, end + 1),
    });
  });
  await context.route('**/api/previews*', async (route) => {
    seen.api++;
    const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
    const previews = Object.fromEntries(
      ids.map((id) => [
        id,
        { url: CDN, expiresAt: Date.now() + 15 * 60_000, duration: 30, source: 'deezer' },
      ]),
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({ previews, missing: [], cached: [] }),
    });
  });
  return seen;
}

test.describe('never cached', () => {
  test('after playing a preview no cache holds /api/ or an audio CDN URL', async ({
    page,
    context,
  }) => {
    const seen = await mockPreview(context);
    await installServiceWorker(page);

    await page.goto('/dev/audio?spike=1');
    const button = page.locator('button[data-track-id]').first();
    await expect(button).toBeVisible();
    await expect(page.getByTestId('state-line')).toContainText('nothing');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // The requests really happened (through the controlled page), so the check below means something.
    await expect.poll(() => seen.api).toBeGreaterThan(0);
    await expect.poll(() => seen.cdn).toBeGreaterThan(0);

    const urls = await cachedUrls(page);
    expect(urls.length).toBeGreaterThan(10); // the precache is there; this is not an empty check
    expect(urls.filter((u) => new URL(u).pathname.startsWith('/api/'))).toEqual([]);
    expect(urls.filter((u) => AUDIO_HOSTS.test(new URL(u).host))).toEqual([]);
    expect(urls.filter((u) => new URL(u).pathname.startsWith('/dev/'))).toEqual([]);
  });
});
