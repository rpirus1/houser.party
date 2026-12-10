import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { parse } from 'yaml';
import { resolveComparisonTracks } from '../../src/core/compare';
import { trackFileSchema, type TrackFile } from '../../src/core/content-schema';
import { statusOf } from './content-status';

/**
 * Compare pages (W2-03). Expected pairs are read straight from `content/`; the expected tracks come from the site's own resolver (`resolveComparisonTracks`: pinned track if approved and playable, else the subgenre's top track) over the same track files, so live curation cannot break the test. The network
 * is mocked: `/api/previews` answers with a local WAV, `/api/e` just records what the page sends.
 * The cue-seek test needs the fixture build (`HOUSER_DEV_PAGES=1`, set by the web server in
 * `playwright.config.ts`), because no real cue has an `at` yet.
 */

const ROOT = path.resolve(import.meta.dirname, '../..');
const PAIR = 'deep-house-vs-tech-house';

interface RawComparison {
  title: string;
  subgenre_a: string;
  subgenre_b: string;
  track_a?: string;
  track_b?: string;
  cues: { text: string; side: string }[];
}

const frontmatter = (file: string) =>
  parse(readFileSync(file, 'utf8').split(/^---\s*$/m)[1] ?? '') as RawComparison;

const PAIRS = readdirSync(path.join(ROOT, 'content/comparisons'))
  .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
  .map((f) => ({
    slug: f.slice(0, -3),
    data: frontmatter(path.join(ROOT, 'content/comparisons', f)),
  }));

/** Every track file, parsed with the schema the build uses (parked `_` files are not subgenres). */
const TRACK_FILES: ReadonlyMap<string, TrackFile> = new Map(
  readdirSync(path.join(ROOT, 'content/tracks'))
    .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
    .map((f) => [
      f.slice(0, -5),
      trackFileSchema.parse(parse(readFileSync(path.join(ROOT, 'content/tracks', f), 'utf8'))),
    ]),
);

/** The two tracks the page must play for `data`: what the site's resolver picks. */
const expectedTracks = (data: RawComparison) => {
  const { a, b } = resolveComparisonTracks(data, TRACK_FILES);
  if (!a || !b) throw new Error(`${data.subgenre_a} vs ${data.subgenre_b}: no playable track`);
  return { a, b };
};

/** A subgenre's display name (the H1 uses it, in title case). */
const nameOf = (slug: string): string =>
  (
    parse(
      readFileSync(path.join(ROOT, 'content/subgenres', `${slug}.md`), 'utf8').split(
        /^---\s*$/m,
      )[1] ?? '',
    ) as { name: string }
  ).name;

const pairData = (() => {
  const p = PAIRS.find((x) => x.slug === PAIR);
  if (!p) throw new Error(`missing comparison ${PAIR}`);
  return p.data;
})();
const { a: trackA, b: trackB } = expectedTracks(pairData);

// --------------------------------------------------------------------- mocks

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

interface Mocks {
  /** One entry per `/api/previews` request: the ids it asked for. */
  previewCalls: string[][];
  /** Bodies posted to `/api/e`. */
  beacons: Record<string, unknown>[];
}

async function mockNetwork(page: Page): Promise<Mocks> {
  const mocks: Mocks = { previewCalls: [], beacons: [] };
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
    mocks.previewCalls.push(ids);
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
  await page.route('**/api/e', (route) => {
    mocks.beacons.push(JSON.parse(route.request().postData() ?? 'null') as Record<string, unknown>);
    return route.fulfill({ status: 204 });
  });
  // Record every `new Audio()`, and the playhead each time it starts or stops.
  await page.addInitScript(() => {
    interface Rec extends HTMLAudioElement {
      __starts: number[];
      __stops: number[];
    }
    const w = window as unknown as { __audios: Rec[]; Audio: typeof Audio };
    w.__audios = [];
    const Orig = w.Audio;
    w.Audio = function (this: unknown, ...args: ConstructorParameters<typeof Audio>) {
      const a = new Orig(...args) as Rec;
      a.__starts = [];
      a.__stops = [];
      a.addEventListener('playing', () => a.__starts.push(a.currentTime));
      a.addEventListener('pause', () => a.__stops.push(a.currentTime));
      w.__audios.push(a);
      return a;
    } as unknown as typeof Audio;
    w.Audio.prototype = Orig.prototype;
  });
  return mocks;
}

const audible = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __audios: HTMLAudioElement[] }).__audios.filter((a) => !a.paused)
        .length,
  );

/** Playhead of the (single) audible element, or null. */
const playhead = (page: Page) =>
  page.evaluate(() => {
    const a = (window as unknown as { __audios: HTMLAudioElement[] }).__audios.filter(
      (x) => !x.paused,
    );
    return a.length === 1 ? (a[0]?.currentTime ?? null) : null;
  });

/** Wait until exactly one element is audible and has played for a moment. */
async function settled(page: Page, minTime = 0.3) {
  await expect.poll(() => audible(page)).toBe(1);
  await expect.poll(async () => ((await playhead(page)) ?? 0) > minTime).toBe(true);
}

/** Playhead at each `playing` event of the nth created `<audio>`. */
const startsOf = (page: Page, n: number) =>
  page.evaluate(
    (i) =>
      (window as unknown as { __audios: { __starts: number[] }[] }).__audios[i]?.__starts ?? [],
    n,
  );

const hydrated = (page: Page) =>
  expect(page.locator('astro-island[ssr]')).toHaveCount(0, { timeout: 15_000 });

const sideBtn = (page: Page, s: 'a' | 'b') => page.getByTestId(`side-${s}`);
const player = (page: Page) => page.getByTestId('ab-player');

async function open(page: Page, slug = PAIR) {
  const mocks = await mockNetwork(page);
  await page.goto(`/compare/${slug}`);
  await hydrated(page);
  await expect(page.locator('[data-testid="ab-player"][data-ready="true"]')).toBeVisible();
  return mocks;
}

const compareBeacons = (m: Mocks) => m.beacons.filter((b) => b['e'] === 'compare_play');

// --------------------------------------------------------------------- tests

test.describe('compare pages: content', () => {
  test('every comparison resolves a playable track on both sides', () => {
    expect(PAIRS).toHaveLength(10);
    for (const p of PAIRS) expectedTracks(p.data);
  });

  test('the index lists all 10 pairs with 0 KB of JS', async ({ page }) => {
    const scripts: string[] = [];
    page.on('response', (r) => {
      if (r.request().resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto('/compare');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Compare two styles');
    const cards = page.getByTestId('compare-card');
    await expect(cards).toHaveCount(10);
    const slugs = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-slug')));
    expect([...slugs].sort()).toEqual(PAIRS.map((p) => p.slug).sort());
    await page.waitForLoadState('networkidle');
    expect(scripts.filter((u) => !/sw\.js|registerSW/.test(u))).toEqual([]);
    await expect(page.locator('astro-island')).toHaveCount(0);
  });

  for (const p of PAIRS) {
    test(`/compare/${p.slug} renders its parts`, async ({ page }) => {
      const res = await page.goto(`/compare/${p.slug}`);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        `${nameOf(p.data.subgenre_a)} vs ${nameOf(p.data.subgenre_b)}`,
      );
      await expect(page.getByTestId('summary')).not.toBeEmpty();
      await expect(player(page)).toBeVisible();
      const want = expectedTracks(p.data);
      await expect(sideBtn(page, 'a')).toContainText(want.a.title);
      await expect(sideBtn(page, 'b')).toContainText(want.b.title);
      await expect(page.getByTestId('dna').locator('svg.dna--pair')).toHaveCount(1);
      await expect(page.getByTestId('cue')).toHaveCount(p.data.cues.length);
      await expect(page.getByTestId('subgenre-links').getByRole('link')).toHaveCount(2);
      await expect(page.getByTestId('attribution')).toContainText('Deezer');
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
      // Drafts stay out of search engines (D23); reviewed pages are indexable.
      const robots = page.locator('meta[name="robots"]');
      if (statusOf('comparisons', p.slug) === 'draft') {
        await expect(robots).toHaveAttribute('content', /noindex/);
      } else {
        await expect(robots).toHaveCount(0);
      }
    });
  }

  test('the DNA overprint draws both styles, A solid and B dashed (not colour alone)', async ({
    page,
  }) => {
    await page.goto(`/compare/${PAIR}`);
    const dna = page.getByTestId('dna');
    const star = dna.locator('svg.dna--pair');
    // Both styles' values are in the accessible description, and the labels show "A · B".
    await expect(star).toHaveAttribute('aria-label', /Deep House: .*Tech House: /);
    await expect(star.locator('.dna__value').first()).toHaveText(/^\d+ · \d+$/);
    // B's outline is dashed, so the two never rely on colour alone.
    const dash = await star
      .locator('.dna__line-b')
      .evaluate((el) => getComputedStyle(el).strokeDasharray);
    expect(dash).not.toBe('none');
    // The key names both styles and links to their pages.
    const key = dna.locator('.dna-key');
    await expect(key.getByRole('link', { name: 'Deep House' })).toHaveAttribute(
      'href',
      /\/subgenres\/deep-house\/?$/,
    );
    await expect(key.getByRole('link', { name: 'Tech House' })).toHaveAttribute(
      'href',
      /\/subgenres\/tech-house\/?$/,
    );
  });

  test('FAQ and breadcrumb JSON-LD are well formed', async ({ page }) => {
    await page.goto(`/compare/${PAIR}`);
    const raw = await page.locator('script[type="application/ld+json"]').allTextContents();
    const docs = raw.flatMap((r) => [JSON.parse(r)].flat() as Record<string, unknown>[]);
    const faq = docs.find((d) => d['@type'] === 'FAQPage') as {
      '@context': string;
      mainEntity: {
        '@type': string;
        name: string;
        acceptedAnswer: { '@type': string; text: string };
      }[];
    };
    expect(faq['@context']).toBe('https://schema.org');
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(2);
    expect(faq.mainEntity[0]?.name).toBe('How do you tell Deep House from Tech House?');
    const summary = (await page.getByTestId('summary').textContent())?.trim();
    expect(faq.mainEntity[0]?.acceptedAnswer.text).toBe(summary);
    const visible = (await page.locator('main').textContent()) ?? '';
    for (const q of faq.mainEntity) {
      expect(q['@type']).toBe('Question');
      expect(q.acceptedAnswer['@type']).toBe('Answer');
      // Google requires the answer to be on the page (whitespace aside).
      const flat = (s: string) => s.replace(/\s+/g, ' ');
      expect(flat(visible)).toContain(flat(q.acceptedAnswer.text).slice(0, 60));
    }
    const crumbs = docs.find((d) => d['@type'] === 'BreadcrumbList') as {
      itemListElement: { position: number; name: string; item: string }[];
    };
    expect(crumbs.itemListElement.map((c) => c.name)).toEqual([
      'Home',
      'Compare',
      'Deep House vs Tech House',
    ]);
    expect(crumbs.itemListElement.map((c) => c.position)).toEqual([1, 2, 3]);
  });
});

test.describe('A/B player', () => {
  test('play A, switch to B and back at the same position, with one lookup and one beacon', async ({
    page,
  }) => {
    const mocks = await open(page);
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'true');

    await sideBtn(page, 'a').click();
    await settled(page, 1);
    await expect(page.getByTestId('ab-announce')).toHaveText(
      `Now playing A: ${trackA.title} – ${trackA.artist}`,
    );

    // A → B
    const tA = (await playhead(page)) ?? -1;
    await sideBtn(page, 'b').click();
    await expect(sideBtn(page, 'b')).toHaveAttribute('aria-pressed', 'true');
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'false');
    await expect(player(page)).toHaveAttribute('data-switch-ms', /^\d+$/);
    await settled(page, 0);
    const bStart = (await startsOf(page, 1)).at(-1) ?? -1;
    expect(Math.abs(bStart - tA), `A was at ${tA}s, B started at ${bStart}s`).toBeLessThan(0.5);
    await expect(page.getByTestId('ab-announce')).toHaveText(
      `Now playing B: ${trackB.title} – ${trackB.artist}`,
    );

    // B → A
    await page.waitForTimeout(600);
    const tB = (await playhead(page)) ?? -1;
    await sideBtn(page, 'a').click();
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await startsOf(page, 0)).length).toBeGreaterThanOrEqual(2);
    await settled(page, 0);
    const aStart = (await startsOf(page, 0)).at(-1) ?? -1;
    expect(Math.abs(aStart - tB), `B was at ${tB}s, A restarted at ${aStart}s`).toBeLessThan(0.5);

    // Exactly one lookup, carrying both previews; exactly one beacon, whatever the switching.
    expect(mocks.previewCalls).toHaveLength(1);
    expect(mocks.previewCalls[0]?.length).toBe(2);
    expect(compareBeacons(mocks)).toHaveLength(1);
    expect(compareBeacons(mocks)[0]).toMatchObject({
      e: 'compare_play',
      subgenre: PAIR,
      path: expect.stringMatching(new RegExp(`^/compare/${PAIR}/?$`)),
    });
  });

  test('switching takes under 150 ms once the previews are resolved', async ({ page }, info) => {
    await open(page);
    await sideBtn(page, 'a').click();
    await settled(page, 1);
    const times: number[] = [];
    for (const [i, s] of (['b', 'a', 'b', 'a'] as const).entries()) {
      await page.waitForTimeout(400);
      await sideBtn(page, s).click();
      // The island counts finished switches, so a repeated value is still noticed.
      await expect(player(page)).toHaveAttribute('data-switch-count', String(i + 1));
      times.push(Number(await player(page).getAttribute('data-switch-ms')));
    }
    console.log(`[${info.project.name}] A/B switch latency ms: ${times.join(', ')}`);
    for (const t of times) expect(t).toBeLessThan(150);
  });

  test('keyboard only: Space, A, B, arrows', async ({ page }) => {
    const mocks = await open(page);
    // Nothing chosen yet: Space starts the selected side (A).
    await page.keyboard.press('Space');
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('ab-toggle')).toHaveAccessibleName('Pause');
    await settled(page, 0.3);

    await page.keyboard.press('Space');
    await expect(page.getByTestId('ab-toggle')).toHaveAccessibleName('Play');
    await expect.poll(() => audible(page)).toBe(0);

    await page.keyboard.press('b');
    await expect(sideBtn(page, 'b')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('ab-toggle')).toHaveAccessibleName('Pause');
    await settled(page, 0);
    await expect(page.getByTestId('ab-announce')).toContainText('Now playing B');

    const before = (await playhead(page)) ?? 0;
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await playhead(page)) ?? 0).toBeGreaterThan(before + 4);

    await page.keyboard.press('A'); // either case
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('ab-announce')).toContainText('Now playing A');
    await settled(page, 0);

    await page.keyboard.press('Space');
    await expect.poll(() => audible(page)).toBe(0);

    expect(mocks.previewCalls).toHaveLength(1);
    expect(compareBeacons(mocks)).toHaveLength(1);
  });

  test('Tab reaches A, B and play; the active side shows text and a shape, not colour alone', async ({
    page,
  }) => {
    await open(page);
    await sideBtn(page, 'a').focus();
    await page.keyboard.press('Tab');
    await expect(sideBtn(page, 'b')).toBeFocused();
    // Enter on B selects it.
    await page.keyboard.press('Enter');
    await expect(sideBtn(page, 'b')).toHaveAttribute('aria-pressed', 'true');
    await expect(sideBtn(page, 'b')).toContainText(/Playing|Selected/);
    await expect(sideBtn(page, 'a')).toContainText('Switch to');
    // Besides the text, the active side gets an outline and an offset print shadow; the other none.
    const look = (side: 'a' | 'b') =>
      sideBtn(page, side).evaluate((el) => {
        const s = getComputedStyle(el);
        return { border: s.borderTopColor, shadow: s.boxShadow };
      });
    // Polled: the shadow eases in and out.
    await expect.poll(async () => (await look('b')).shadow).not.toBe('none');
    await expect.poll(async () => (await look('a')).shadow).toBe('none');
    expect((await look('a')).border).toBe('rgba(0, 0, 0, 0)');
    expect((await look('b')).border).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('letters typed into a field do not switch sides', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const i = document.createElement('input');
      i.id = 'probe';
      document.body.append(i);
    });
    await page.locator('#probe').focus();
    await page.keyboard.type('ab');
    await expect.poll(() => audible(page)).toBe(0);
    await expect(sideBtn(page, 'b')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('cues', () => {
  test('cues without `at` are plain text', async ({ page }) => {
    await page.goto('/compare/afro-house-vs-organic-house');
    await expect(page.getByTestId('cue').first()).toBeVisible();
    await expect(page.locator('[data-cue-at]')).toHaveCount(0);
    await expect(page.getByTestId('cues').getByRole('button')).toHaveCount(0);
  });

  test('cues are grouped by side', async ({ page }) => {
    await page.goto(`/compare/${PAIR}`);
    const group = (k: string) => page.locator(`[data-cue-group="${k}"] [data-testid="cue"]`);
    await expect(group('a')).toHaveCount(pairData.cues.filter((c) => c.side === 'a').length);
    await expect(group('b')).toHaveCount(pairData.cues.filter((c) => c.side === 'b').length);
    await expect(group('both')).toHaveCount(pairData.cues.filter((c) => c.side === 'both').length);
  });

  test('a cue with `at` seeks on its own side (fixture build)', async ({ page }) => {
    test.skip(!!process.env['E2E_BASE_URL'], 'needs the fixture build');
    const mocks = await open(page);
    const buttons = page.locator('[data-cue-at]');
    await expect(buttons).toHaveCount(2);
    await expect(buttons.first()).toContainText('from ~0:10');

    // The A cue (10 s) starts A there, from nothing.
    await page.locator('[data-cue-side="a"][data-cue-at]').click();
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'true');
    await settled(page, 0);
    expect(await playhead(page)).toBeGreaterThan(9.5);
    expect(await playhead(page)).toBeLessThan(12.5);

    // The B cue (20 s) switches to B and jumps to 20 s, not to A's playhead.
    await page.locator('[data-cue-side="b"][data-cue-at]').click();
    await expect(sideBtn(page, 'b')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await playhead(page)) ?? 0).toBeGreaterThan(19.5);
    expect(await playhead(page)).toBeLessThan(23);

    // The A cue again, while B plays: switches back and seeks to 10 s.
    await page.locator('[data-cue-side="a"][data-cue-at]').click();
    await expect(sideBtn(page, 'a')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => {
        const p = (await playhead(page)) ?? 0;
        return p > 9.5 && p < 13;
      })
      .toBe(true);
    expect(mocks.previewCalls).toHaveLength(1);
  });
});

test('JS budget: well under 200 KB gzipped, no HeroUI', async ({ page }) => {
  const sizes: { url: string; gz: number }[] = [];
  page.on('response', async (res) => {
    if (res.request().resourceType() !== 'script') return;
    const body = await res.body().catch(() => null);
    if (body) sizes.push({ url: res.url(), gz: gzipSync(body).length });
  });
  await page.goto(`/compare/${PAIR}`);
  await hydrated(page);
  await page.waitForLoadState('networkidle');
  const total = sizes.reduce((n, s) => n + s.gz, 0);
  console.log(`compare page JS gz: ${total} bytes in ${sizes.length} files`);
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThan(200 * 1024);
  for (const s of sizes) expect(s.url).not.toMatch(/heroui/i);
});
