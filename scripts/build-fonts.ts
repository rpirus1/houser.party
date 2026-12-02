/**
 * Builds Houser's display font (P-02, D42): Bricolage Grotesque (SIL OFL 1.1, no Reserved
 * Font Name) instanced to the condensed width we use (wdth 75), optical size for display
 * (opsz 96) and the weights we use (600–800). This cuts the Latin file from ~131 KB to a
 * size we can preload without hurting LCP.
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

const axes = {
  wdth: 75,
  opsz: 96,
  wght: { min: 600, max: 800 },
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
