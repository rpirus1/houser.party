import { expect, test, type Page } from '@playwright/test';
import { statusOf } from './content-status';

/**
 * Each page is checked against its real status (content-status.ts): drafts are badged and
 * `noindex`, reviewed pages are indexable (D23). `SHOW_DRAFTS` is false since W2-12 (D58), so a
 * draft is not built at all; the draft branches stay for the day it is turned back on.
 */
const SLUGS = [
  'afro-house',
  'bass-house',
  'chicago-house',
  'deep-house',
  'electro-house',
  'jackin-house',
  'lo-fi-house',
  'melodic-house',
  'minimal-deep-tech',
  'nu-disco',
  'organic-house',
  'progressive-house',
  'soulful-house',
  'tech-house',
  'uk-garage',
];

/** Linked from the header/footer but built by later tasks. Remove each as its page lands. */
const NOT_BUILT_YET = new Set(['/daily', '/compare', '/about']);

async function jsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const raw = await page.locator('script[type="application/ld+json"]').allTextContents();
  return raw.flatMap((r) => {
    const parsed = JSON.parse(r) as Record<string, unknown> | Record<string, unknown>[];
    return Array.isArray(parsed) ? parsed : [parsed];
  });
}

async function expectNoJs(page: Page, url: string) {
  const scripts: string[] = [];
  page.on('request', (req) => {
    if (req.resourceType() === 'script') scripts.push(req.url());
  });
  await page.goto(url);
  expect(scripts, `${url} requested scripts`).toEqual([]);
  expect(await page.locator('astro-island').count()).toBe(0);
  // Inline JSON-LD is data, not JS. The one script allowed is the 100-byte service worker
  // registration (D31); anything else would be a script.
  const inline = await page.locator('script:not([type="application/ld+json"])').allTextContents();
  expect(inline.filter((t) => !t.includes("register('/sw.js')"))).toEqual([]);
  expect(await page.locator('script[src]').count()).toBe(0);
}

test.describe('subgenre pages', () => {
  test('all 15 pages build and carry the expected sections', async ({ page }) => {
    for (const slug of SLUGS) {
      const res = await page.goto(`/subgenres/${slug}`);
      expect(res?.status(), slug).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByTestId('summary')).not.toBeEmpty();
      await expect(page.getByTestId('sg-print').getByTestId('sound-dna')).toBeVisible();
      await expect(page.getByTestId('facts')).toContainText('BPM');
      const cues = await page.getByTestId('cues').locator('li').count();
      expect(cues, slug).toBeGreaterThanOrEqual(3);
      expect(cues, slug).toBeLessThanOrEqual(5);
      await expect(page.getByTestId('reference-tracks')).toBeVisible(); // content: reference-tracks.spec.ts
      await expect(page.getByTestId('sources').locator('a').first()).toBeVisible();
    }
  });

  test('sections follow the page order: actions → summary → tracks → cues → story → mix-ups → related → sources', async ({
    page,
  }) => {
    await page.goto('/subgenres/deep-house');
    const order = await page.evaluate(() => {
      const ids = [
        'sg-actions',
        'summary',
        'reference-tracks',
        'cues',
        'body',
        'confused',
        'related',
        'sources',
      ];
      const pos = ids.map(
        (id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().top ?? NaN,
      );
      return pos;
    });
    expect(order.every((n) => Number.isFinite(n))).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test('first screen: one action, it plays the #1 track; comparisons sit under the mix-ups', async ({
    page,
  }) => {
    await page.goto('/subgenres/deep-house');
    const primary = page
      .getByTestId('sg-actions')
      .getByRole('button', { name: /Play the #1 track/ });
    const first = page.getByTestId('reference-track').first().getByRole('button');
    await expect(primary).toHaveAttribute(
      'data-track-id',
      (await first.getAttribute('data-track-id')) ?? '',
    );
    await expect(page.getByTestId('sg-actions').locator('a, button')).toHaveCount(1);
    const hrefs = await page
      .getByTestId('sg-compare')
      .getByRole('link')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThanOrEqual(1);
    for (const href of hrefs) expect(href).toMatch(/^\/compare\/[a-z-]*deep-house[a-z-]*\/$/);
    // The play button is on the first screen, above the phone tab bar.
    const viewport = page.viewportSize()?.height ?? 0;
    const bottom = await primary.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThan(viewport - 90);
  });

  test('desktop: the Star stays in view while the page scrolls', async ({ page, isMobile }) => {
    test.skip(isMobile, 'one column on phones');
    await page.goto('/subgenres/deep-house');
    await page.getByTestId('reference-track').nth(5).scrollIntoViewIfNeeded();
    const top = await page.getByTestId('sg-print').evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(200);
  });

  test('a page is badged, noindex and outside the term set only while it is a draft', async ({
    page,
  }) => {
    await page.goto('/subgenres/afro-house');
    const term = (await jsonLd(page)).find((b) => b['@type'] === 'DefinedTerm');
    expect(term).toBeTruthy();
    const robots = page.locator('meta[name="robots"]');
    if (statusOf('subgenres', 'afro-house') === 'draft') {
      await expect(page.getByTestId('draft-badge').first()).toHaveText(/Draft — not published/);
      await expect(robots).toHaveAttribute('content', 'noindex');
      expect(term).not.toHaveProperty('inDefinedTermSet');
    } else {
      await expect(page.getByTestId('draft-badge')).toHaveCount(0);
      await expect(robots).toHaveCount(0);
      expect(term).toHaveProperty('inDefinedTermSet');
    }
  });

  test('titles, descriptions are unique and canonical is the page path', async ({ page }) => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const slug of SLUGS) {
      await page.goto(`/subgenres/${slug}`);
      const title = await page.title();
      const description = await page.locator('meta[name="description"]').getAttribute('content');
      expect(title.length, slug).toBeGreaterThan(10);
      expect(description?.length ?? 0, slug).toBeGreaterThan(40);
      expect(description?.length ?? 0, slug).toBeLessThanOrEqual(160);
      titles.add(title);
      descriptions.add(description ?? '');
      // `site` is not configured yet, so Seo emits no <link rel=canonical>; when it is, it must match.
      const link = page.locator('link[rel="canonical"]');
      if ((await link.count()) > 0) {
        expect(await link.getAttribute('href')).toMatch(new RegExp(`/subgenres/${slug}/$`));
      }
    }
    expect(titles.size).toBe(SLUGS.length);
    expect(descriptions.size).toBe(SLUGS.length);
  });

  test('JSON-LD: DefinedTerm, FAQPage built from the cues, BreadcrumbList', async ({ page }) => {
    await page.goto('/subgenres/tech-house');
    const blocks = await jsonLd(page);
    const byType = (t: string) => blocks.find((b) => b['@type'] === t);

    expect(byType('DefinedTerm')).toMatchObject({ name: 'Tech House' });
    expect(byType('BreadcrumbList')).toBeTruthy();
    const faq = byType('FAQPage') as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(3);
    // Every cue in the FAQ answer is visible on the page.
    const cueText = await page.getByTestId('cues').locator('li').allTextContents();
    const cueAnswer = faq.mainEntity.find((q) => q.name.includes('recognise'))?.acceptedAnswer.text;
    for (const cue of cueText) expect(cueAnswer).toContain(cue.trim());
    const crumbs = byType('BreadcrumbList') as { itemListElement: { position: number }[] };
    expect(crumbs.itemListElement).toHaveLength(3);
  });

  // Subgenre pages carry the reference-track play buttons since W2-15 (budget: reference-tracks.spec.ts).
  // /learn has the listening slideshow since L-01 (budget: learn-slides.spec.ts).
  test('0 KB of JavaScript on the subgenre index', async ({ page }) => {
    await expectNoJs(page, '/subgenres');
  });
});

test.describe('/subgenres index', () => {
  test('lists every style with a mini DNA chart, house before neighbours', async ({ page }) => {
    await page.goto('/subgenres');
    const house = page.getByTestId('group-house');
    const neighbours = page.getByTestId('group-neighbours');
    await expect(house.getByTestId('subgenre-card')).toHaveCount(14);
    await expect(neighbours.getByTestId('subgenre-card')).toHaveCount(1);
    await expect(page.getByTestId('subgenre-card').getByTestId('sound-dna')).toHaveCount(15);
    const house_y = (await house.boundingBox())?.y ?? 0;
    const neigh_y = (await neighbours.boundingBox())?.y ?? 0;
    expect(house_y).toBeLessThan(neigh_y);
  });

  test('is noindex while any subgenre is a draft, and its JSON-LD set leaves drafts out', async ({
    page,
  }) => {
    const drafts = SLUGS.filter((s) => statusOf('subgenres', s) === 'draft');
    for (const path of ['/subgenres', '/learn']) {
      await page.goto(path);
      const robots = page.locator('meta[name="robots"]');
      if (drafts.length > 0) await expect(robots, path).toHaveAttribute('content', 'noindex');
      else await expect(robots, path).toHaveCount(0);
    }
    await page.goto('/subgenres');
    const blocks = await jsonLd(page);
    expect(blocks.map((b) => b['@type'])).toContain('BreadcrumbList');
    const set = blocks.find((b) => b['@type'] === 'DefinedTermSet');
    if (drafts.length === SLUGS.length) expect(set).toBeUndefined();
    else expect(set).toBeTruthy();
  });
});

test.describe('internal links', () => {
  test('every internal link reachable from /learn, /subgenres and the 15 pages resolves', async ({
    page,
    request,
  }) => {
    const seen = new Set<string>();
    const queue = ['/learn', '/subgenres', ...SLUGS.map((s) => `/subgenres/${s}`)];
    const broken: string[] = [];

    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      if (seen.has(path)) continue;
      seen.add(path);
      if (NOT_BUILT_YET.has(path)) continue;

      const res = await request.get(path);
      if (res.status() !== 200) {
        broken.push(`${path} -> ${res.status()}`);
        continue;
      }
      if (!path.startsWith('/learn') && !path.startsWith('/subgenres')) continue;

      await page.goto(path);
      const hrefs = await page
        .locator('a[href]')
        .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''));
      for (const href of hrefs) {
        if (!href.startsWith('/') || href.startsWith('//')) continue;
        const clean = (href.split(/[#?]/)[0] ?? '').replace(/(.)\/$/, '$1');
        if (clean && !seen.has(clean)) queue.push(clean);
      }
    }

    expect(broken).toEqual([]);
    // The crawl must have actually covered the pages, not silently skipped them.
    for (const slug of SLUGS) expect(seen.has(`/subgenres/${slug}`)).toBe(true);
  });

  test('/learn links to the index and to a subgenre', async ({ page }) => {
    await page.goto('/learn');
    await expect(page.getByRole('link', { name: /See all subgenres/ })).toHaveAttribute(
      'href',
      '/subgenres/',
    );
    await expect(
      page.getByTestId('style-list').locator('a[href^="/subgenres/"]:not([href="/subgenres/"])'),
    ).toHaveCount(15);
  });
});
