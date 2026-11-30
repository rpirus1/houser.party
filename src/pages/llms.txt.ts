/**
 * `/llms.txt` (W2-11, BRIEF §12): a short markdown index of the site for language models, built
 * at build time from `reviewed` content only. While every file is still a draft it lists no
 * subgenres or comparisons, which is correct: drafts are not public content (D23).
 */
import type { APIRoute } from 'astro';
import { llmsTxt } from '../lib/seo';
import { siteUrl } from '../lib/site-config';
import { loadComparisons } from './compare/_data';
import { loadSubgenres } from './subgenres/_data';

export const GET: APIRoute = async () => {
  const [subgenres, comparisons] = await Promise.all([loadSubgenres(), loadComparisons()]);
  const body = llmsTxt({
    siteUrl: siteUrl(),
    subgenres: subgenres
      .filter((s) => s.data.status === 'reviewed')
      .map((s) => ({ id: s.id, name: s.data.name, summary: s.data.summary })),
    comparisons: comparisons
      .filter((c) => c.data.status === 'reviewed')
      .map((c) => ({ id: c.id, title: c.data.title, summary: c.data.summary })),
  });
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
