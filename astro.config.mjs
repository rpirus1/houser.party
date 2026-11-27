// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { AstroPWAIntegration } from '@vite-pwa/astro';

import { curateDevPlugin } from './src/lib/curate/vite-plugin.ts';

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
    theme_color: '#0b0b10',
    background_color: '#0b0b10',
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
      'daily/**',
      'og/**',
      '_headers',
      '_redirects',
      // Scripts of the dev-only pages (their shared chunks are still precached).
      '_astro/audio*.astro_astro_type_script_*',
    ],
    navigateFallback: null,
    // Cloudflare serves a page at `/learn/` and 307-redirects `/learn` there, and the site's own
    // links have no trailing slash. Precache the slash form and let the slashless request
    // find it (D31).
    manifestTransforms: [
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

// https://astro.build/config
export default defineConfig({
  integrations: [react(), curateDev(), pwa],

  // Pages are static (prerendered). Only future `/api/*` routes opt in to SSR
  // with `export const prerender = false`; those run in the Worker.
  adapter: cloudflare({
    // Images are processed at build time; no runtime Images binding (D22).
    imageService: 'compile',
    // Prerender static pages in Node (not workerd) so build-time `process.env` and fs work (D22).
    prerenderEnvironment: 'node',
  }),

  // No sessions: avoids the adapter's auto-provisioned KV namespace (D22).
  session: false,

  vite: {
    plugins: [tailwindcss()],
  },
});
