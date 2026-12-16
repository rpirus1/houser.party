import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { env } from 'cloudflare:workers';
import { handleAdminRequest, type AdminEnv } from '../../../lib/admin/handler';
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

export const ALL: APIRoute = ({ request }) => {
  return handleAdminRequest(request, env as unknown as AdminEnv, {
    // `import.meta.env.DEV` is true only under `astro dev`; every build replaces it with false,
    // so the Access check cannot be skipped on a deployed Worker.
    devBypass: import.meta.env.DEV,
    servePreviews: (url) => servePreviews(url),
    loadTrackInfo: async () => {
      const tracks = await trackInfo();
      return (id) => tracks.get(id);
    },
  });
};
