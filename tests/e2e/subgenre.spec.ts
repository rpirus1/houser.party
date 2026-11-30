import { expect, test, type Page } from '@playwright/test';

/**
 * Every content file is still `status: draft` and `SHOW_DRAFTS` is true (src/lib/site-config.ts,
 * D23), so all 17 pages are built, badged and `noindex`. W2-12 flips SHOW_DRAFTS off for the
 * custom domain: then these tests need reviewed content (or fixtures) to keep passing.
 */
const SLUGS = [
  'afro-house',
  'amapiano',
  'bass-house',
  'chicago-house',
  'deep-house',
  'electro-house',
  'italo-balearic',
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
  test('all 17 pages build and carry the expected sections', async ({ page }) => {
    for (const slug of SLUGS) {
      const res = await page.goto(`/subgenres/${slug}`);
      expect(res?.status(), slug).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByTestId('summary')).not.toBeEmpty();
      await expect(page.getByTestId('dna-chart')).toBeVisible();
      await expect(page.getByTestId('facts')).toContainText('BPM');
      const cues = await page.getByTestId('cues').locator('li').count();
      expect(cues, slug).toBeGreaterThanOrEqual(3);
      expect(cues, slug).toBeLessThanOrEqual(5);
      await expect(page.getByTestId('reference-tracks')).toBeVisible(); // content: reference-tracks.spec.ts
      await expect(page.getByTestId('sources').locator('a').first()).toBeVisible();
    }
  });

  test('sections follow the card order: summary → DNA → cues → tracks → anchors → related → sources', async ({
    page,
  }) => {
    await page.goto('/subgenres/deep-house');
    const order = await page.evaluate(() => {
      const ids = [
        'summary',
        'dna-chart',
        'cues',
        'reference-tracks',
        'anchors',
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

  test('drafts are badged and noindex', async ({ page }) => {
    await page.goto('/subgenres/afro-house');
    await expect(page.getByTestId('draft-badge').first()).toHaveText(/Draft — not published/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    // A draft is not linked to the (not yet existing) DefinedTermSet.
    const term = (await jsonLd(page)).find((b) => b['@type'] === 'DefinedTerm');
    expect(term).toBeTruthy();
    expect(term).not.toHaveProperty('inDefinedTermSet');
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
        expect(await link.getAttribute('href')).toMatch(new RegExp(`/subgenres/${slug}$`));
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
  test('0 KB of JavaScript on the subgenre index and /learn', async ({ page }) => {
    await expectNoJs(page, '/subgenres');
    await expectNoJs(page, '/learn');
  });
});

test.describe('/subgenres index', () => {
  test('lists every style with a mini DNA chart, house before neighbours', async ({ page }) => {
    await page.goto('/subgenres');
    const house = page.getByTestId('group-house');
    const neighbours = page.getByTestId('group-neighbours');
    await expect(house.getByTestId('subgenre-card')).toHaveCount(14);
    await expect(neighbours.getByTestId('subgenre-card')).toHaveCount(3);
    await expect(page.getByTestId('subgenre-card').getByTestId('dna-chart')).toHaveCount(17);
    const house_y = (await house.boundingBox())?.y ?? 0;
    const neigh_y = (await neighbours.boundingBox())?.y ?? 0;
    expect(house_y).toBeLessThan(neigh_y);
  });

  test('is noindex and its JSON-LD set leaves drafts out', async ({ page }) => {
    for (const path of ['/subgenres', '/learn']) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', 'noindex');
    }
    await page.goto('/subgenres');
    const types = (await jsonLd(page)).map((b) => b['@type']);
    expect(types).toContain('BreadcrumbList');
    expect(types).not.toContain('DefinedTermSet'); // all 17 are drafts
  });
});

test.describe('internal links', () => {
  test('every internal link reachable from /learn, /subgenres and the 17 pages resolves', async ({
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
      '/subgenres',
    );
    await expect(page.getByTestId('style-list').locator('a[href^="/subgenres/"]')).toHaveCount(17);
  });
});
