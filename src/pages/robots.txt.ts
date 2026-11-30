/**
 * `/robots.txt` (W2-11, D39). Built once: everything is disallowed unless the site URL is the
 * custom domain, so the workers.dev preview site is never crawled. On the custom domain it allows
 * the site, keeps `/dev/` and `/api/` out and links the sitemap. The decision is `indexingAllowed()`
 * in `src/lib/site-config.ts`; the text is `robotsTxt()` in `src/lib/seo.ts` (unit-tested).
 */
import type { APIRoute } from 'astro';
import { robotsTxt } from '../lib/seo';
import { indexingAllowed, siteUrl } from '../lib/site-config';

export const GET: APIRoute = () =>
  new Response(robotsTxt({ allowIndexing: indexingAllowed(), siteUrl: siteUrl() }), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
