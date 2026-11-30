import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { parse } from 'yaml';

/**
 * Reference tracks on subgenre pages (W2-15). Expected lists are computed here straight from
 * `content/tracks/*.yaml` (approved, has a provider id, first 10, file order), independently of
 * the selector under test. The network is mocked: `/api/previews` answers with a local WAV.
 */

const ROOT = path.resolve(import.meta.dirname, '../..');
const PAGE_SIZE = 10;

interface RawTrack {
  id: string;
  title: string;
  artist_display: string;
  providers?: { deezer_id?: number; itunes_id?: number };
  status: string;
}

const expectedFor = (slug: string): RawTrack[] => {
  const raw = parse(readFileSync(path.join(ROOT, 'content/tracks', `${slug}.yaml`), 'utf8')) as {
    tracks?: RawTrack[];
  } | null;
  return (raw?.tracks ?? [])
    .filter((t) => t.status === 'approved' && (t.providers?.deezer_id || t.providers?.itunes_id))
    .slice(0, PAGE_SIZE);
};

const SLUGS = readdirSync(path.join(ROOT, 'content/subgenres'))
  .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
  .map((f) => f.slice(0, -3));

const RATE = 8000;
const SECONDS = 30;
/** A 30 s 8-bit mono sine WAV. */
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
  for (let i = 0; i < n; i++) {
    buf[44 + i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 220 * i) / RATE));
  }
  return buf;
}

/** Mock `/api/previews` and the audio file; returns the list of ids the page asked for. */
async function mockAudio(page: Page) {
  const asked: string[] = [];
  const body = wav();
  await page.route('**/__audio/*.wav', (route) => {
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
  await page.route('**/api/previews*', (route) => {
    const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
    asked.push(...ids);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({
        previews: Object.fromEntries(
          ids.map((id) => [
            id,
            {
              url: `/__audio/${id.replace(/\D/g, '').slice(-6)}.wav`,
              expiresAt: Date.now() + 15 * 60_000,
              duration: SECONDS,
              source: 'deezer',
            },
          ]),
        ),
        missing: [],
        cached: [],
      }),
    });
  });
  // Record every `new Audio()` so the test can ask which elements are actually playing.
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
  return asked;
}

const audible = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __audios: HTMLAudioElement[] }).__audios.filter((a) => !a.paused)
        .length,
  );

/** Wait until the play buttons are hydrated (Astro removes `ssr` from finished islands). */
const hydrated = (page: Page) =>
  expect(page.locator('astro-island[ssr]')).toHaveCount(0, { timeout: 15_000 });

/** The track at 0-based position `i` of a subgenre's expected list. */
const expectedAt = (slug: string, i: number): RawTrack => {
  const t = expectedFor(slug)[i];
  if (!t) throw new Error(`${slug} has no approved track at position ${i + 1}`);
  return t;
};

const rows = (page: Page) => page.getByTestId('reference-track');
const nameOf = (t: RawTrack) => `Play preview: ${t.title} – ${t.artist_display}`;

test.describe('reference tracks', () => {
  test('lists the top 10 approved tracks in file order, with artist and numbering', async ({
    page,
  }) => {
    await page.goto('/subgenres/deep-house');
    const want = expectedFor('deep-house');
    expect(want).toHaveLength(PAGE_SIZE);
    await expect(rows(page)).toHaveCount(PAGE_SIZE);
    expect(await page.getByTestId('reference-track-title').allTextContents()).toEqual(
      want.map((t) => t.title),
    );
    expect(await page.getByTestId('reference-track-artist').allTextContents()).toEqual(
      want.map((t) => t.artist_display),
    );
    expect(
      await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-rank'))),
    ).toEqual(want.map((_, i) => String(i + 1)));
    // A real ordered list, so assistive tech announces "1 of 10".
    await expect(page.locator('ol[data-testid="reference-track-list"]')).toHaveCount(1);
    await expect(page.getByTestId('reference-tracks-attribution')).toContainText('Deezer');
    await expect(page.getByTestId('reference-tracks-attribution')).toContainText('Apple Music');
  });

  test('every subgenre page shows min(10, approved) tracks, or the empty state', async ({
    page,
  }) => {
    for (const slug of SLUGS) {
      await page.goto(`/subgenres/${slug}`);
      const want = expectedFor(slug);
      await expect(rows(page), slug).toHaveCount(want.length);
      if (want.length === 0) {
        await expect(page.getByTestId('reference-tracks-empty'), slug).toBeVisible();
        await expect(page.getByRole('button', { name: /^Play preview/ }), slug).toHaveCount(0);
      } else {
        await expect(page.getByTestId('reference-tracks-empty'), slug).toHaveCount(0);
      }
    }
  });

  test('no preview is looked up on load; play #2 then #5 leaves only #5 playing', async ({
    page,
  }) => {
    const asked = await mockAudio(page);
    await page.goto('/subgenres/deep-house');
    await hydrated(page);
    await page.waitForTimeout(500);
    expect(asked, 'previews resolved before any interaction').toEqual([]);

    const second = page.getByRole('button', {
      name: nameOf(expectedAt('deep-house', 1)),
      exact: true,
    });
    const fifth = page.getByRole('button', {
      name: nameOf(expectedAt('deep-house', 4)),
      exact: true,
    });

    await second.click();
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => audible(page)).toBe(1);

    await fifth.click();
    await expect(fifth).toHaveAttribute('aria-pressed', 'true');
    await expect(second).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => audible(page)).toBe(1);
    await expect(page.locator('button[aria-pressed="true"][data-track-id]')).toHaveCount(1);
    await expect(page.getByTestId('mini-title')).toHaveText(expectedAt('deep-house', 4).title);
    // Only the tracks that were played were resolved, not all ten.
    expect(new Set(asked.flatMap((a) => a.split('|'))).size).toBeLessThanOrEqual(2);
  });

  test('keyboard only: Tab to a play button, Space plays, Space pauses', async ({ page }) => {
    await mockAudio(page);
    await page.goto('/subgenres/deep-house');
    await hydrated(page);
    const first = page.getByRole('button', {
      name: nameOf(expectedAt('deep-house', 0)),
      exact: true,
    });
    for (let i = 0; i < 80; i++) {
      if (await first.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(first).toBeFocused();
    await page.keyboard.press('Space');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => audible(page)).toBe(1);
    // The icon changes shape (play → pause), so the state is not colour alone.
    await expect(first.locator('svg path')).toHaveAttribute('d', /^M6 5h4v14H6z/);
    await page.keyboard.press('Space');
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => audible(page)).toBe(0);
  });

  test('JSON-LD carries an ItemList of MusicRecordings in the same order', async ({ page }) => {
    await page.goto('/subgenres/deep-house');
    const raw = await page.locator('script[type="application/ld+json"]').allTextContents();
    const all = raw.flatMap((r) => [JSON.parse(r)].flat() as Record<string, unknown>[]);
    const list = all.find((d) => d['@type'] === 'ItemList') as {
      numberOfItems: number;
      itemListElement: {
        position: number;
        item: { '@type': string; name: string; byArtist: { name: string } };
      }[];
    };
    const want = expectedFor('deep-house');
    expect(list.numberOfItems).toBe(PAGE_SIZE);
    expect(list.itemListElement.map((e) => e.position)).toEqual(want.map((_, i) => i + 1));
    expect(list.itemListElement.map((e) => e.item.name)).toEqual(want.map((t) => t.title));
    expect(list.itemListElement.map((e) => e.item.byArtist.name)).toEqual(
      want.map((t) => t.artist_display),
    );
    expect(list.itemListElement.every((e) => e.item['@type'] === 'MusicRecording')).toBe(true);
    // The existing graph is still there.
    expect(all.map((d) => d['@type'])).toEqual(
      expect.arrayContaining(['DefinedTerm', 'FAQPage', 'BreadcrumbList']),
    );
  });

  test('JS budget: well under 200 KB gzipped, and no HeroUI', async ({ page }) => {
    const sizes: { url: string; gz: number }[] = [];
    page.on('response', async (res) => {
      if (res.request().resourceType() !== 'script') return;
      const body = await res.body().catch(() => null);
      if (body) sizes.push({ url: res.url(), gz: gzipSync(body).length });
    });
    await page.goto('/subgenres/deep-house');
    await hydrated(page);
    await page.waitForLoadState('networkidle');
    const total = sizes.reduce((n, s) => n + s.gz, 0);
    console.log(`page JS gz: ${total} bytes in ${sizes.length} files`);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(200 * 1024);
    for (const s of sizes) expect(s.url).not.toMatch(/heroui/i);
  });
});
