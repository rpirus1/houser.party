// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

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

// https://astro.build/config
export default defineConfig({
  integrations: [react(), curateDev()],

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
