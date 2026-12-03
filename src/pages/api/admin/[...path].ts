import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { handleAdminRequest, type AdminEnv } from '../../../lib/admin/handler';

// SSR: runs in the Worker. The second exception to "static by default" besides the other /api/*
// routes (P-01a, D59). Every request, any method, any path, is checked against the Cloudflare
// Access token first; see src/lib/admin/access.ts. That check, not the Access application in the
// dashboard, is what protects the workers.dev and preview URLs.
export const prerender = false;

export const ALL: APIRoute = ({ request }) =>
  handleAdminRequest(request, env as unknown as AdminEnv);
