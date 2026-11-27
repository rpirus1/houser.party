/**
 * Starts `astro dev` for the curation e2e (W1-12), pointed at a temp copy of the fixture YAML so
 * the real `content/tracks` is never touched. Playwright runs this as a second webServer; the spec
 * resets the same directory before each test.
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import process from 'node:process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = process.env.E2E_CURATE_PORT ?? '4333';
// One directory per port, so two checkouts running e2e at once do not share files.
const CURATE_E2E_DIR = path.join(os.tmpdir(), `houser-curate-e2e-${port}`);

rmSync(CURATE_E2E_DIR, { recursive: true, force: true });
mkdirSync(CURATE_E2E_DIR, { recursive: true });
cpSync(path.join(root, 'tests/fixtures/curate'), CURATE_E2E_DIR, { recursive: true });

const require = createRequire(import.meta.url);
const astroBin = path.join(
  path.dirname(require.resolve('astro/package.json')),
  require('astro/package.json').bin.astro,
);

const child = spawn(process.execPath, [astroBin, 'dev', '--port', port, '--host', 'localhost'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    HOUSER_CURATE_DIR: CURATE_E2E_DIR,
    // Fake Deezer for "Add a track": the e2e never calls the real API.
    HOUSER_CURATE_DEEZER_FIXTURE: path.join(root, 'tests/fixtures/deezer-tracks.json'),
  },
});

const stop = () => child.kill();
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
child.on('exit', (code) => process.exit(code ?? 0));
