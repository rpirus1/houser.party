/**
 * Vite plugin that serves the curation API from the Astro dev server (W1-12, D29).
 *
 * Why not an Astro API route: under the Cloudflare adapter the dev server renders routes in
 * workerd, which has no access to the real disk. This middleware runs in Node. It is only added
 * for `astro dev` (see `astro.config.mjs`), so the build contains no trace of it.
 */
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CURATE_API, createCurateHandler } from './handler';
import { readFileSync } from 'node:fs';
import { createDeezerClient } from '../../../scripts/lib/http';
import { DEFAULT_USER_AGENT } from '../preview-provider';
import { createDeezerLookup, createFixtureLookup } from './deezer-lookup';
import { createCurateStore } from './store';

/** The slice of Vite's dev server this plugin uses (the vite package is not a direct dependency). */
interface DevServerLike {
  config: { root: string };
  middlewares: {
    use(
      route: string,
      fn: (
        req: IncomingMessage & { originalUrl?: string },
        res: ServerResponse,
        next: (err?: unknown) => void,
      ) => void,
    ): void;
  };
}

export function curateDevPlugin() {
  return {
    name: 'houser-curate-dev',
    apply: 'serve' as const,
    configureServer(server: DevServerLike) {
      const root = server.config.root;
      const store = createCurateStore({
        // The e2e points this at a temp copy of a fixture; normally it is the real content.
        tracksDir: process.env['HOUSER_CURATE_DIR'] ?? path.join(root, 'content', 'tracks'),
        contentDir: path.join(root, 'content'),
        // The e2e points this at a JSON list of fake Deezer tracks so it never calls Deezer.
        lookup: process.env['HOUSER_CURATE_DEEZER_FIXTURE']
          ? createFixtureLookup(
              JSON.parse(readFileSync(process.env['HOUSER_CURATE_DEEZER_FIXTURE'], 'utf8')),
            )
          : createDeezerLookup(
              createDeezerClient({
                userAgent: process.env['HOUSER_USER_AGENT'] || DEFAULT_USER_AGENT,
              }),
            ),
      });
      const handle = createCurateHandler(store, { prod: process.env['NODE_ENV'] === 'production' });

      server.middlewares.use(CURATE_API, (req, res, next) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const url = new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost');
          handle({
            method: req.method ?? 'GET',
            pathname: url.pathname,
            search: url.search.slice(1),
            headers: req.headers as Record<string, string | undefined>,
            body: Buffer.concat(chunks).toString('utf8'),
          }).then(
            (r) => {
              res.writeHead(r.status, r.headers);
              res.end(r.body);
            },
            (e: unknown) => next(e),
          );
        });
      });
    },
  };
}
