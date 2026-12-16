// @ts-check
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env as processEnv } from 'node:process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { AstroPWAIntegration } from '@vite-pwa/astro';

import { curateDevPlugin } from './src/lib/curate/vite-plugin.ts';
import { keepReachable } from './src/lib/precache.ts';
import {
  CSP_PLACEHOLDER,
  contentSecurityPolicy,
  inlineHandlers,
  inlineScriptHashes,
} from './src/lib/csp.ts';
import { isNoindexHtml } from './src/lib/seo.ts';
import { siteUrl } from './src/lib/site-config.ts';

/**
 * Dev-only curation UI (W1-12, D29). The routes and the file-writing API exist only while
 * `astro dev` runs: for `astro build` this integration adds nothing, so `dist/` has no trace of
 * them (tests/e2e/curate.spec.ts checks). The page files start with `_`, so Astro's file router
 * ignores them; only this hook registers them. Deliberately not tied to HOUSER_DEV_PAGES or
 * `?spike=1` (D21, D24): those expose dev pages on deploys, and this one writes local files.
 *
 * @returns {import('astro').AstroIntegration}
 */
function curateDev() {
  return {
    name: 'houser-curate-dev',
    hooks: {
      'astro:config:setup': ({ command, injectRoute, updateConfig }) => {
        if (command !== 'dev') return;
        injectRoute({ pattern: '/dev/curate', entrypoint: './src/pages/dev/curate/_index.astro' });
        injectRoute({
          pattern: '/dev/curate/[slug]',
          entrypoint: './src/pages/dev/curate/_slug.astro',
        });
        updateConfig({ vite: { plugins: [curateDevPlugin()] } });
      },
    },
  };
}

/**
 * Content-Security-Policy header (SEC-01). After the build, hash every inline script in the built
 * HTML and put the policy in place of the placeholder in `_headers`, so it is a real header that
 * always matches the scripts Astro emitted. Fails the build if the placeholder is gone or a page
 * has an inline event handler, which the policy would block.
 *
 * @returns {import('astro').AstroIntegration}
 */
function cspHeaders() {
  return {
    name: 'houser-csp-headers',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const hashes = new Set();
        let pages = 0;
        for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
          if (!file.endsWith('.html')) continue;
          const html = readFileSync(join(root, file), 'utf8');
          const handlers = inlineHandlers(html);
          if (handlers.length > 0) {
            throw new Error(
              `${file}: inline event handler(s) ${handlers.join(', ')} would be blocked by the CSP`,
            );
          }
          for (const h of inlineScriptHashes(html)) hashes.add(h);
          pages++;
        }
        const headersFile = join(root, '_headers');
        const headers = readFileSync(headersFile, 'utf8');
        if (!headers.includes(CSP_PLACEHOLDER)) {
          throw new Error(`_headers has no ${CSP_PLACEHOLDER} to replace`);
        }
        writeFileSync(headersFile, headers.replace(CSP_PLACEHOLDER, contentSecurityPolicy(hashes)));
        logger.info(`CSP: ${hashes.size} inline script hash(es) from ${pages} pages`);
      },
    },
  };
}

/**
 * PWA (W2-09, D31). Workbox generateSW via @vite-pwa/astro. The registration snippet is inlined
 * in BaseLayout (injectRegister: false), so no workbox-window ships to the client.
 *
 * What is cached: the built HTML of public pages, CSS/JS, icons. What never is: `/api/*`, audio
 * (the Deezer/iTunes CDNs have no route, so the browser talks to them directly), `/dev/*` pages,
 * `/daily/*.json` is only a short network-first fallback, `/og/*` is skipped (large, social-only).
 * Offline navigation to an uncached page falls back to `/offline`: see the NetworkOnly navigation
 * route below. (Workbox `navigateFallback` is not used: it would show the offline page for any
 * uncached URL even while online.)
 *
 * The brand is not final: icons are a placeholder mark rendered by scripts/build-icons.ts.
 */
/** Where the static build lands (the Cloudflare adapter's client output). */
const BUILD_CLIENT_DIR = join(fileURLToPath(import.meta.url), '..', 'dist', 'client');

const pwaIntegration = AstroPWAIntegration({
  registerType: 'autoUpdate',
  injectRegister: false,
  manifest: {
    name: 'Houser',
    short_name: 'Houser',
    description: 'Learn house-music subgenres by ear: sound DNA, A/B comparisons and a daily game.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    // Same values as src/styles/tokens.css (--color-surface) and BaseLayout's theme-color.
    theme_color: '#14110f',
    background_color: '#14110f',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  },
  includeManifestIcons: false,
  generateSW: {
    globPatterns: ['**/*.{html,css,js,svg,png,ico,woff2}'],
    // Dev showcase pages, generated JSON and OG images stay out of the precache.
    globIgnores: [
      'dev/**',
      // The admin shells (P-01a) are empty without Access and the API; nothing to cache.
      'admin/**',
      'daily/**',
      'og/**',
      '_headers',
      '_redirects',
    ],
    navigateFallback: null,
    // Cloudflare serves a page at `/learn/` and 307-redirects `/learn` there, and the site's own
    // links have no trailing slash. Precache the slash form and let the slashless request
    // find it (D31).
    manifestTransforms: [
      // Only the `_astro/` files a precached page reaches (PERF-01): not the admin islands, not
      // the dev pages' scripts and fonts. Runs first, while page entries still end in .html.
      (entries) => {
        const { kept, dropped } = keepReachable(entries, (p) => {
          try {
            return readFileSync(join(BUILD_CLIENT_DIR, p), 'utf8');
          } catch {
            return null;
          }
        });
        return {
          manifest: kept,
          warnings: dropped.length > 0 ? [] : ['precache: nothing dropped, check keepReachable'],
        };
      },
      (entries) => ({
        manifest: entries.map((e) =>
          e.url.endsWith('.html')
            ? { ...e, url: e.url === 'index.html' ? '/' : e.url.replace(/index\.html$/, '') }
            : e,
        ),
        warnings: [],
      }),
    ],
    // Runs in the service worker, where URL exists; this file is checked as Node.
    // eslint-disable-next-line no-undef
    urlManipulation: ({ url }) => [new URL(url.pathname.replace(/\/?$/, '/'), url.origin)],
    cleanupOutdatedCaches: true,
    // Patterns are RegExps, not functions: @vite-pwa/workbox-build cannot serialise call
    // expressions in them. A RegExp on a cross-origin URL must match from index 0, so none of
    // these can catch an audio-CDN request.
    runtimeCaching: [
      // Never cached: the preview API.
      { urlPattern: /\/api\//, handler: 'NetworkOnly' },
      // A new game every day: fresh when online, a short fallback otherwise.
      {
        urlPattern: /\/daily\/[^/]+\.json$/,
        handler: 'NetworkFirst',
        options: {
          cacheName: 'houser-daily',
          networkTimeoutSeconds: 3,
          expiration: { maxEntries: 5, maxAgeSeconds: 60 * 60 * 24 },
          cacheableResponse: { statuses: [200] },
        },
      },
      // Navigations the precache does not hold: try the network; only if that fails (offline)
      // show the precached /offline page.
      {
        urlPattern: ({ request }) => request.mode === 'navigate',
        handler: 'NetworkOnly',
        options: { precacheFallback: { fallbackURL: '/offline/' } },
      },
    ],
  },
});

// @vite-pwa/astro writes sw.js into `outDir` (dist/) when `output` is 'static', but the Cloudflare
// adapter serves `dist/client` (build.client). The plugin only uses build.client when it sees
// `output: 'server'`, so it is shown that value, and only it: Astro's own config is untouched.
const setupPwa = pwaIntegration.hooks['astro:config:setup'];
/** @type {import('astro').AstroIntegration} */
const pwa = {
  ...pwaIntegration,
  hooks: {
    ...pwaIntegration.hooks,
    'astro:config:setup': (options) =>
      setupPwa?.({ ...options, config: { ...options.config, output: 'server' } }),
  },
};

/**
 * Sitemap (W2-11, D40). The filter reads the built HTML and drops every page that carries
 * `<meta name="robots" content="noindex">`, so the sitemap can never list a draft, a share page,
 * the offline page, the 404 or a dev page, whatever decides a page's `noindex` (the page's own
 * prop, today draft status): one source of truth, no mirrored rule. The HTML is read from the
 * client output directory, which exists by the time the sitemap runs (`astro:build:done`). A page
 * whose HTML cannot be read is left out.
 */
/** @type {string | undefined} */
let clientDir;
/** @type {import('astro').AstroIntegration} */
const sitemapSource = {
  name: 'houser-sitemap-source',
  hooks: {
    'astro:config:done': ({ config }) => {
      clientDir = fileURLToPath(config.build.client ?? config.outDir);
    },
  },
};

/** @param {string} page absolute URL of a page the sitemap would list */
function isIndexablePage(page) {
  if (!clientDir) return false;
  try {
    // No `new URL` here: this file also holds the service-worker code (urlManipulation), which
    // Vite must not see an imported `URL` for (it would be renamed in the serialised function).
    const pathname = page.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '').split(/[?#]/)[0] ?? '';
    // Dev showcase pages exist only in the e2e build (`HOUSER_DEV_PAGES=1`) and carry no noindex.
    if (pathname.startsWith('/dev/')) return false;
    // The admin panel (P-01a) is noindex too; named here so the sitemap never lists it even if a
    // page ever lost the tag.
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return false;
    return !isNoindexHtml(readFileSync(join(clientDir, pathname, 'index.html'), 'utf8'));
  } catch {
    return false;
  }
}

// https://astro.build/config
export default defineConfig({
  // The one site URL (src/lib/site-config.ts): canonicals, sitemap and JSON-LD URLs are absolute
  // against it. W2-12 changes it there, not here.
  site: siteUrl(),
  // Cloudflare serves `/learn/` and 307-redirects `/learn` to it (D31, D40). The slash form is the
  // canonical one (`canonicalPath()` in src/lib/seo.ts). `'always'` would match it, but Astro's dev
  // server then answers 404 to every slashless link (the header nav, `/dev/curate`), so the
  // setting stays `'ignore'`: pages are built as `<path>/index.html`, which is what Cloudflare
  // serves with a slash.
  trailingSlash: 'ignore',
  integrations: [
    react(),
    curateDev(),
    pwa,
    sitemapSource,
    sitemap({ filter: isIndexablePage }),
    cspHeaders(),
  ],

  // Pages are static (prerendered). Only future `/api/*` routes opt in to SSR
  // with `export const prerender = false`; those run in the Worker.
  adapter: cloudflare({
    // Images are processed at build time; no runtime Images binding (D22).
    imageService: 'compile',
    // Prerender static pages in Node (not workerd) so build-time `process.env` and fs work (D22).
    prerenderEnvironment: 'node',
    // The Analytics SQL binding (MET-01, D72) only exists remotely. Off by default so `astro dev`,
    // `astro preview` and CI never reach the Cloudflare account (the metrics page then shows
    // made-up numbers in dev). `HOUSER_REMOTE_BINDINGS=1 pnpm dev` reads the live dataset with
    // your own wrangler login.
    remoteBindings: processEnv.HOUSER_REMOTE_BINDINGS === '1',
  }),

  // No sessions: avoids the adapter's auto-provisioned KV namespace (D22).
  session: false,

  vite: {
    plugins: [tailwindcss()],
    // Lets the admin route know, under `astro dev`, whether ANALYTICS_SQL can really run (MET-01).
    define: {
      'import.meta.env.HOUSER_REMOTE_BINDINGS': JSON.stringify(
        processEnv.HOUSER_REMOTE_BINDINGS === '1' ? '1' : '',
      ),
    },
  },
});
