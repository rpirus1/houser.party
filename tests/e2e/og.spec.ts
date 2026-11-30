import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Build-time OG cards (W2-08, D37): every public page has an absolute `og:image` with size and
 * alt, the file exists and is a 1200×630 PNG, and a subgenre or comparison page never shares its
 * card with another content page. Reads the built HTML over HTTP, so it needs no browser.
 */

const SITE = (process.env.HOUSER_SITE_URL ?? 'https://houser.ruslan-pirus.workers.dev').replace(
  /\/+$/,
  '',
);
const SITE_CARD = `${SITE}/og/site.png`;

/** `content` of the first `<meta property|name="key">`, with the HTML entities Astro writes undone. */
function meta(html: string, key: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/g) ?? []) {
    if (!new RegExp(String.raw`(?:property|name)="${key}"`).test(tag)) continue;
    const m = /content="([^"]*)"/.exec(tag);
    if (m?.[1] !== undefined)
      return m[1]
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');
  }
  return undefined;
}

const links = (html: string, prefix: string): string[] => [
  ...new Set(
    [...html.matchAll(new RegExp(String.raw`href="(${prefix}/[a-z0-9-]+)/?"`, 'g'))].map(
      (m) => m[1] ?? '',
    ),
  ),
];

async function page(request: APIRequestContext, path: string) {
  const res = await request.get(path);
  expect(res.status(), path).toBe(200);
  return res.text();
}

test.describe('og images', () => {
  test('every public page has an absolute og:image with size and alt, and the file is a 1200×630 PNG', async ({
    request,
  }) => {
    const subgenres = links(await page(request, '/subgenres'), '/subgenres');
    const comparisons = links(await page(request, '/compare'), '/compare');
    expect(subgenres.length).toBeGreaterThanOrEqual(15);
    expect(comparisons.length).toBeGreaterThanOrEqual(10);

    const paths = ['/', '/learn', '/subgenres', '/compare', '/daily', ...subgenres, ...comparisons];
    const seen = new Map<string, string[]>();
    const checked = new Set<string>();

    for (const path of paths) {
      const html = await page(request, path);
      const image = meta(html, 'og:image');
      expect(image, `${path} og:image`).toMatch(/^https?:\/\/[^/]+\/og\/[a-z0-9-]+[.]png$/);
      expect(image?.startsWith(`${SITE}/og/`), `${path} uses the site origin`).toBe(true);
      expect(meta(html, 'og:image:width'), path).toBe('1200');
      expect(meta(html, 'og:image:height'), path).toBe('630');
      expect(meta(html, 'og:image:alt')?.length ?? 0, `${path} alt`).toBeGreaterThan(10);
      expect(meta(html, 'twitter:image'), path).toBe(image);
      expect(meta(html, 'twitter:card'), path).toBe('summary_large_image');
      seen.set(image ?? '', [...(seen.get(image ?? '') ?? []), path]);

      if (image && !checked.has(image)) {
        checked.add(image);
        const res = await request.get(new URL(image).pathname);
        expect(res.status(), image).toBe(200);
        expect(res.headers()['content-type'], image).toContain('image/png');
        const png = await res.body();
        expect(png.subarray(1, 4).toString(), image).toBe('PNG');
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], image).toEqual([1200, 630]);
      }
    }

    // Subgenre and comparison pages each have a card of their own; only the other pages share the site card.
    for (const [image, users] of seen) {
      if (image === SITE_CARD) continue;
      expect(users, `${image} is shared`).toHaveLength(1);
    }
    for (const path of [...subgenres, ...comparisons]) {
      expect(seen.get(SITE_CARD) ?? [], path).not.toContain(path);
    }
    expect(seen.get(SITE_CARD)?.sort()).toEqual([
      '/',
      '/compare',
      '/daily',
      '/learn',
      '/subgenres',
    ]);
  });

  test('a subgenre and a comparison page point at their own cards', async ({ request }) => {
    const sub = await page(request, '/subgenres/deep-house');
    expect(meta(sub, 'og:image')).toBe(`${SITE}/og/subgenre-deep-house.png`);
    expect(meta(sub, 'og:image:alt')).toContain('Deep House');
    const cmp = await page(request, '/compare/deep-house-vs-tech-house');
    expect(meta(cmp, 'og:image')).toBe(`${SITE}/og/compare-deep-house-vs-tech-house.png`);
    expect(meta(cmp, 'og:image:alt')).toMatch(/Deep House versus Tech House/);
  });
});
