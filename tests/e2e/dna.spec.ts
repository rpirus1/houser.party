import { expect, test } from '@playwright/test';

const DIMENSIONS = ['Tempo', 'Groove', 'Percussion', 'Melody', 'Vocals', 'Energy'];

test.describe('DnaChart showcase', () => {
  test('ships 0 KB of JavaScript', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'script') scripts.push(req.url());
    });
    await page.goto('/dev/dna');
    await expect(page.getByTestId('dna-chart').first()).toBeVisible();
    expect(scripts).toEqual([]);
    // The one allowed script is the 100-byte service worker registration (D31).
    const inline = await page.locator('script').allTextContents();
    expect(inline.filter((t) => !t.includes("register('/sw.js')"))).toEqual([]);
    expect(await page.locator('script[src]').count()).toBe(0);
    expect(await page.locator('astro-island').count()).toBe(0);
  });

  test('renders both variants at all three sizes', async ({ page }) => {
    await page.goto('/dev/dna');
    for (const variant of ['radar', 'bars']) {
      for (const size of ['sm', 'md', 'lg']) {
        const group = page.getByTestId(`${variant}-${size}`);
        const svgs = group.locator(`svg[data-dna-variant="${variant}"][data-dna-size="${size}"]`);
        await expect(svgs).toHaveCount(3);
        for (const svg of await svgs.all()) {
          await expect(svg).toBeVisible();
          const box = await svg.boundingBox();
          expect(box?.width).toBeGreaterThan(50);
          expect(box?.height).toBeGreaterThan(50);
        }
      }
    }
  });

  test('is an image with a title, and a table lists all 6 values per series', async ({ page }) => {
    await page.goto('/dev/dna');
    const chart = page.getByTestId('radar-md').getByTestId('dna-chart').nth(1);
    const svg = chart.locator('svg[role="img"]');
    await expect(svg).toHaveAccessibleName('Sound DNA radar: Afro house vs Melodic house');
    await expect(svg.locator('title')).toHaveCount(1);

    const table = chart.getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveText([
      'Dimension',
      'Afro house',
      'Melodic house',
    ]);
    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(6);
    for (const [i, dim] of DIMENSIONS.entries()) {
      await expect(rows.nth(i).getByRole('rowheader')).toHaveText(dim);
      await expect(rows.nth(i).getByRole('cell')).toHaveCount(2);
    }
    await expect(rows.nth(0).getByRole('cell')).toHaveText(['6', '6.5']);
    await expect(rows.nth(2).getByRole('cell')).toHaveText(['9', '4']);
  });

  test('the table is visually hidden but present', async ({ page }) => {
    await page.goto('/dev/dna');
    const wrapper = page
      .getByTestId('bars-md')
      .getByTestId('dna-chart')
      .first()
      .locator('.sr-only');
    const box = await wrapper.boundingBox();
    expect(box?.width).toBeLessThanOrEqual(1);
    expect(box?.height).toBeLessThanOrEqual(1);
  });

  test('two series differ by dash, hatch and marker shape, not only colour', async ({ page }) => {
    await page.goto('/dev/dna');
    const svg = page.getByTestId('radar-lg').getByTestId('dna-chart').nth(1).locator('svg').first();
    const a = svg.locator('g[data-series="a"]');
    const b = svg.locator('g[data-series="b"]');
    // Outline: solid vs dashed.
    await expect(a.locator('polygon').nth(1)).not.toHaveAttribute('stroke-dasharray', /.+/);
    await expect(b.locator('polygon').nth(1)).toHaveAttribute('stroke-dasharray', /.+/);
    // Fill: flat vs hatch pattern.
    await expect(b.locator('polygon').first()).toHaveAttribute('fill', /url\(#dna-\d+-hatch\)/);
    // Markers: circles vs diamonds.
    await expect(a.locator('circle')).toHaveCount(6);
    await expect(b.locator('rect')).toHaveCount(6);
    // Legend repeats the distinction.
    await expect(
      page.getByTestId('radar-lg').getByTestId('dna-chart').nth(1).locator('[data-legend]'),
    ).toHaveCount(2);
  });

  test('dimension axes carry a pattern as well as a colour', async ({ page }) => {
    await page.goto('/dev/dna');
    const svg = page
      .getByTestId('radar-md')
      .getByTestId('dna-chart')
      .first()
      .locator('svg')
      .first();
    for (const dim of ['tempo', 'groove', 'percussion', 'melody', 'vocals', 'energy']) {
      const g = svg.locator(`g[data-dimension="${dim}"]`);
      await expect(g.locator('circle').nth(1)).toHaveAttribute('fill', new RegExp(`-p-${dim}\\)`));
    }
  });

  test('values are clamped to the 0–10 range and labels stay in view', async ({ page }) => {
    await page.goto('/dev/dna');
    const chart = page.getByTestId('radar-sm').getByTestId('dna-chart').nth(2);
    await expect(chart.locator('svg text', { hasText: 'Perc.' })).toBeVisible();
    await expect(chart.getByRole('table').locator('tbody tr').first().getByRole('cell')).toHaveText(
      '0',
    );
  });

  test('greyscale snapshot of the two-series overlay', async ({ page }, testInfo) => {
    await page.goto('/dev/dna');
    const grey = page.getByTestId('greyscale');
    await expect(grey).toBeVisible();
    await grey.screenshot({ path: testInfo.outputPath('dna-two-series-greyscale.png') });
  });
});

test('the showcase is dev-only: it is not linked from the site', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a[href*="/dev/"]')).toHaveCount(0);
});
