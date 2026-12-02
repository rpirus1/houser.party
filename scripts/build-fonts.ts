/**
 * Builds Houser's display font (P-02, D42): Bricolage Grotesque (SIL OFL 1.1, no Reserved
 * Font Name) instanced to the width range we use (wdth 75–100), optical size for display
 * (opsz 96) and the one weight we use (800). This cuts the Latin file from ~128 KB to ~39 KB,
 * small enough to preload without hurting LCP.
 *
 * Run once after changing the axes: `pnpm tsx scripts/build-fonts.ts`. The output is committed
 * to src/assets/fonts/ (with the licence), so builds and CI do not depend on this script.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('@fontsource-variable/bricolage-grotesque/package.json'));
const outDir = join(import.meta.dirname, '..', 'src', 'assets', 'fonts');
mkdirSync(outDir, { recursive: true });

// Width stays variable (75–100%): big display sizes are condensed, small ones open up for
// readability (see the display scale in components.css). Weight is pinned: display text only
// uses 800. Keeping opsz or weight ranges would cost ~70–115 KB instead of ~39 KB.
const axes = {
  wdth: { min: 75, max: 100 },
  opsz: 96,
  wght: 800,
};

for (const subset of ['latin', 'latin-ext']) {
  const src = join(pkgDir, 'files', `bricolage-grotesque-${subset}-standard-normal.woff2`);
  const input = readFileSync(src);
  const output = await subsetFont(input, '', {
    targetFormat: 'woff2',
    keepAllGlyphs: true,
    variationAxes: axes,
  });
  const file = join(outDir, `houser-display-${subset}.woff2`);
  writeFileSync(file, output);
  console.log(
    `${subset}: ${(input.length / 1024).toFixed(0)} KB -> ${(output.length / 1024).toFixed(0)} KB`,
  );
}

writeFileSync(join(outDir, 'OFL.txt'), readFileSync(join(pkgDir, 'LICENSE')));
