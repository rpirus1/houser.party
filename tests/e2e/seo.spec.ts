/**
 * SEO basics (W2-11, D40): a scan of the built site (`dist/client`, which `build:e2e` has just
 * written) plus a few requests to the preview server. The scan covers every page the build
 * emits: unique titles ≤ 60 characters, a description, an absolute slash-form canonical, JSON-LD
 * URLs that match real canonical pages, and a sitemap that lists exactly the indexable pages.
 */
import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { slugsOf, statusOf } from './content-status';

const DIST = join(process.cwd(), 'dist', 'client');
// Same default as src/lib/site-config.ts (no HOUSER_SITE_URL in e2e).
const SITE = (process.env.HOUSER_SITE_URL || 'https://houser.party').replace(/\/+$/, '');

interface Page {
  /** URL path in slash form, e.g. `/learn/`; `/404.html` for the 404 page. */
  path: string;
  html: string;
  title: string;
  description: string;
  canonical: string | undefined;
  noindex: boolean;
  jsonLd: unknown[];
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function loadPages(): Page[] {
  return (
    walk(DIST)
      .filter((f) => f.endsWith('.html'))
      .map((file) => relative(DIST, file).split(sep).join('/'))
      // `dev/*` are e2e-only showcase pages (a 404 body in a real build); `_astro` holds no pages.
      .filter((rel) => !rel.startsWith('dev/') && !rel.startsWith('_astro/'))
      .map((rel): Page => {
        const html = readFileSync(join(DIST, rel), 'utf8');
        const meta = (re: RegExp) => decode(re.exec(html)?.[1] ?? '');
        return {
          path: rel === '404.html' ? '/404.html' : `/${rel.replace(/index\.html$/, '')}`,
          html,
          title: meta(/<title>([^<]*)<\/title>/),
          description: meta(/<meta name="description" content="([^"]*)"/),
          canonical: /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1],
          noindex: /<meta name="robots" content="[^"]*noindex/.test(html),
          jsonLd: [
            ...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([^<]*)<\/script>/g),
          ].map((m) => JSON.parse(m[1] ?? 'null') as unknown),
        };
      })
  );
}

const pages = loadPages();
const indexable = pages.filter((p) => !p.noindex && p.path !== '/404.html');

/** Every string value under `url`, `item`, `@id` and `inDefinedTermSet` keys. */
function jsonLdUrls(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => jsonLdUrls(n, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (['url', 'item', '@id', 'inDefinedTermSet'].includes(k) && typeof v === 'string') {
        out.push(v);
      } else jsonLdUrls(v, out);
    }
  }
  return out;
}

test.describe('built pages', () => {
  test('the scan finds the pages', () => {
    const paths = pages.map((p) => p.path);
    for (const p of ['/', '/learn/', '/daily/', '/about/', '/privacy/', '/404.html', '/offline/']) {
      expect(paths).toContain(p);
    }
    expect(pages.length).toBeGreaterThan(30);
  });

  test('every page has a unique title of at most 60 characters', () => {
    const seen = new Map<string, string>();
    for (const p of pages) {
      expect(p.title, p.path).not.toBe('');
      expect(p.title.length, `${p.path}: "${p.title}"`).toBeLessThanOrEqual(60);
      expect(seen.get(p.title), `${p.path} repeats the title of ${seen.get(p.title)}`).toBe(
        undefined,
      );
      seen.set(p.title, p.path);
    }
  });

  test('titles end with " · Houser" unless they already say Houser', () => {
    for (const p of pages) {
      expect(p.title.endsWith(' · Houser') || /Houser/.test(p.title), p.path).toBe(true);
    }
  });

  test('every page has a description; content pages are 120–160 characters', () => {
    for (const p of pages) expect(p.description.trim(), p.path).not.toBe('');
    // "Content pages" means every page that is not a utility page, indexable or not.
    const content = pages.filter((p) => !/^\/(404\.html|offline\/|daily\/share\/)/.test(p.path));
    expect(content.length).toBeGreaterThanOrEqual(indexable.length);
    for (const p of content) {
      expect(p.description.length, `${p.path}: "${p.description}"`).toBeGreaterThanOrEqual(120);
      expect(p.description.length, `${p.path}: "${p.description}"`).toBeLessThanOrEqual(160);
    }
  });

  test('canonicals are absolute, slash-form and point at the page itself', () => {
    for (const p of pages.filter((x) => x.path !== '/404.html')) {
      expect(p.canonical, p.path).toBe(`${SITE}${p.path}`);
    }
  });

  test('internal page links are in slash form, so no click goes through a redirect', () => {
    // Cloudflare 307-redirects `/learn` to `/learn/`; a slashless link costs a hop and shows
    // Google a second URL. File links (`/favicon.svg`, `/og/x.png`) keep no slash.
    let checked = 0;
    for (const p of pages) {
      for (const [, href = ''] of p.html.matchAll(/href="(\/[^"#?]*)[^"]*"/g)) {
        if (href.startsWith('/_astro/') || /\.[a-z0-9]+$/i.test(href)) continue;
        expect(href, `${p.path} links to ${href}`).toMatch(/\/$/);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  test('JSON-LD URLs are canonical URLs of pages that exist', () => {
    const known = new Set(pages.map((p) => p.path));
    let checked = 0;
    for (const p of pages) {
      for (const raw of p.jsonLd.flatMap((j) => jsonLdUrls(j))) {
        const [url = ''] = raw.split('#');
        expect(url.startsWith(`${SITE}/`), `${p.path}: ${raw}`).toBe(true);
        const path = url.slice(SITE.length);
        expect(path.endsWith('/'), `${p.path}: ${raw} is not slash-form`).toBe(true);
        expect(known.has(path), `${p.path}: ${raw} is not a built page`).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  test('about, privacy, offline and the 404 page ship no JS file', () => {
    for (const path of ['/about/', '/privacy/', '/404.html', '/offline/']) {
      const html = pages.find((p) => p.path === path)?.html ?? '';
      expect(html, path).not.toBe('');
      expect(html, path).not.toMatch(/<script[^>]+\bsrc=/);
      expect(html, path).not.toContain('astro-island');
    }
  });
});

test.describe('sitemap', () => {
  const index = readFileSync(join(DIST, 'sitemap-index.xml'), 'utf8');
  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? '');
  const listed = locs(index).flatMap((u) =>
    locs(readFileSync(join(DIST, u.slice(SITE.length + 1)), 'utf8')),
  );

  test('lists exactly the indexable pages, in slash form', () => {
    expect(listed.sort()).toEqual(indexable.map((p) => `${SITE}${p.path}`).sort());
  });

  test('lists no noindex page, share page, offline page, 404 or dev page', () => {
    for (const url of listed) {
      const path = url.slice(SITE.length);
      expect(pages.find((p) => p.path === path)?.noindex, url).toBe(false);
      expect(path).not.toMatch(/^\/(dev|daily\/share|offline|api)\//);
      expect(path).not.toContain('404');
    }
    // Reviewed subgenre pages are indexable, so they are listed.
    expect(listed.some((u) => u.includes('/subgenres/'))).toBe(
      pages.some((p) => p.path.startsWith('/subgenres/') && !p.noindex),
    );
    expect(listed.some((u) => u.includes('/subgenres/'))).toBe(true);
  });
});

test.describe('served files', () => {
  test('robots.txt allows the site and links the sitemap on the custom domain', async ({
    request,
  }) => {
    const res = await request.get('/robots.txt');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/plain');
    // The e2e build uses the custom domain (the unit test covers other origins).
    const text = await res.text();
    expect(text).toMatch(/^Allow: \/$/m);
    expect(text).not.toMatch(/^Disallow: \/$/m);
    expect(text).toContain(`Sitemap: ${SITE}/sitemap-index.xml\n`);
  });

  test('llms.txt is markdown, lists published content only and links in slash form', async ({
    request,
  }) => {
    const res = await request.get('/llms.txt');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/plain');
    const text = await res.text();
    expect(text.startsWith('# Houser\n')).toBe(true);
    expect(text).toContain(`${SITE}/daily/`);
    // Reviewed content is listed (slash form), drafts are not.
    for (const slug of slugsOf('subgenres')) {
      const listed = text.includes(`/subgenres/${slug}/`);
      expect(listed, slug).toBe(statusOf('subgenres', slug) === 'reviewed');
    }
    for (const slug of slugsOf('comparisons')) {
      const listed = text.includes(`/compare/${slug}/`);
      expect(listed, slug).toBe(statusOf('comparisons', slug) === 'reviewed');
    }
    for (const [, url] of text.matchAll(/\]\((https?:[^)]+)\)/g)) {
      expect(url?.endsWith('/'), url).toBe(true);
    }
  });

  test('a missing page shows the 404 page with links to Learn, Daily and Compare', async ({
    page,
  }) => {
    const res = await page.goto('/no-such-page/');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Lost in music');
    for (const name of ['Learn', 'Daily game', 'Compare']) {
      await expect(page.getByRole('main').getByRole('link', { name })).toBeVisible();
    }
  });

  test('about and privacy load no script file and the footer links to both', async ({ page }) => {
    for (const path of ['/about/', '/privacy/']) {
      const scripts: string[] = [];
      page.on('request', (r) => {
        if (r.resourceType() === 'script') scripts.push(r.url());
      });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(scripts, path).toEqual([]);
      const footer = page.getByRole('contentinfo');
      await expect(footer.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about/');
      await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
        'href',
        '/privacy/',
      );
    }
  });
});
