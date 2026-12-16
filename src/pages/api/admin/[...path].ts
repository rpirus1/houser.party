import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { env } from 'cloudflare:workers';
import { handleAdminRequest, type AdminEnv } from '../../../lib/admin/handler';
import { fixtureRows } from '../../../lib/admin/metrics-fixture';
import { servePreviews } from '../../../lib/previews-route';

// SSR: runs in the Worker. The second exception to "static by default" besides the other /api/*
// routes (P-01a, D59). Every request, any method, any path, is checked against the Cloudflare
// Access token first; see src/lib/admin/access.ts. That check, not the Access application in the
// dashboard, is what protects the workers.dev and preview URLs.
export const prerender = false;

/** Title and artist of every track in `content/tracks`, for the flags list (G-01). */
let trackIndex: Map<string, { title: string; artist: string }> | undefined;
async function trackInfo() {
  if (!trackIndex) {
    trackIndex = new Map();
    for (const file of await getCollection('tracks')) {
      for (const t of file.data.tracks) {
        trackIndex.set(t.id, { title: t.title, artist: t.artist_display });
      }
    }
  }
  return trackIndex;
}

/**
 * Under `astro dev` without remote bindings, ANALYTICS_SQL exists but cannot run: leave it out so
 * the metrics page shows the made-up fixture instead of an error. Every build keeps `env` as is.
 */
function adminEnv(): AdminEnv {
  const all = env as unknown as AdminEnv;
  if (!import.meta.env.DEV || import.meta.env.HOUSER_REMOTE_BINDINGS === '1') return all;
  const rest = { ...all };
  delete rest.ANALYTICS_SQL;
  return rest;
}

export const ALL: APIRoute = ({ request }) => {
  return handleAdminRequest(request, adminEnv(), {
    // `import.meta.env.DEV` is true only under `astro dev`; every build replaces it with false,
    // so the Access check cannot be skipped on a deployed Worker.
    devBypass: import.meta.env.DEV,
    servePreviews: (url) => servePreviews(url),
    // Made-up metrics under `astro dev` only (no Analytics Engine there); false in every build.
    ...(import.meta.env.DEV ? { metrics: { fixture: fixtureRows } } : {}),
    loadTrackInfo: async () => {
      const tracks = await trackInfo();
      return (id) => tracks.get(id);
    },
  });
};
