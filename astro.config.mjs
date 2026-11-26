// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  integrations: [react()],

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
