import { expect, test } from '@playwright/test';

/**
 * "Four things to listen for" (L-01, D67): the Learn page's four steps as a slideshow. Auto-play
 * every 16 beats (about 8 s), small controls, keys and a pause button; reduced motion changes
 * steps only by hand; without JavaScript it is the plain list of four.
 */

const section = '[data-testid="steps"]';
const current = `${section} [data-current] h3`;
const TITLES = [
  'Find the pulse',
  'Listen for the groove',
  'Follow the bass and chords',
  'Notice the voice',
];

test('starts on the first step and moves on by itself', async ({ page }) => {
  await page.goto('/learn');
  await expect(page.locator(`${section} .lsl__svg`)).toHaveAttribute('data-motion', 'driven');
  await expect(page.locator(current)).toHaveText(TITLES[0] as string);
  await expect(page.getByRole('heading', { name: TITLES[1] })).toBeHidden();
  // Every word of every step is in the page, for search and for the no-JS list.
  for (const t of TITLES)
    await expect(page.locator(`${section} h3`, { hasText: t })).toHaveCount(1);
  await expect(page.locator(current)).toHaveText(TITLES[1] as string, { timeout: 15_000 });
});

test('next, previous, the step dots and the arrow keys change the step', async ({ page }) => {
  await page.goto('/learn');
  await expect(page.locator(`${section} .lsl__svg`)).toHaveAttribute('data-motion', 'driven');
  await page.getByRole('button', { name: 'Next step' }).click();
  await expect(page.locator(current)).toHaveText(TITLES[1] as string);
  // Once someone changes a step, screen readers hear the new one.
  await expect(page.locator(`${section} [data-slides]`)).toHaveAttribute('aria-live', 'polite');
  await page.getByRole('button', { name: `Step 4: ${TITLES[3]}` }).click();
  await expect(page.locator(current)).toHaveText(TITLES[3] as string);
  await expect(page.getByRole('button', { name: `Step 4: ${TITLES[3]}` })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.getByRole('button', { name: 'Previous step' }).click();
  await expect(page.locator(current)).toHaveText(TITLES[2] as string);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(current)).toHaveText(TITLES[3] as string);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(current)).toHaveText(TITLES[0] as string);
});

test('the pause button stops all motion and starts it again', async ({ page }) => {
  await page.goto('/learn');
  const body = page.locator(`${section} .dna__body`);
  await expect(page.locator(`${section} .lsl__svg`)).toHaveAttribute('data-motion', 'driven');
  const pause = page.getByRole('button', { name: 'Pause the slideshow' });
  await pause.click();
  const play = page.getByRole('button', { name: 'Play the slideshow' });
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  const shadow = page.locator(`${section} .dna__shadow`);
  const held = [await body.getAttribute('transform'), await shadow.getAttribute('transform')];
  await page.waitForTimeout(3000);
  expect([await body.getAttribute('transform'), await shadow.getAttribute('transform')]).toEqual(
    held,
  );
  await expect(page.locator(current)).toHaveText(TITLES[0] as string);
  await play.click();
  await expect(pause).toHaveAttribute('aria-pressed', 'false');
  await expect
    .poll(async () => shadow.getAttribute('transform'), { timeout: 5000 })
    .not.toBe(held[1]);
});

test('reduced motion: nothing moves by itself, the buttons still change the step', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/learn');
  await expect(page.locator(`${section} .lsl__svg`)).toHaveAttribute('data-motion', 'driven');
  await expect(page.getByRole('button', { name: 'Pause the slideshow' })).toBeHidden();
  const shadow = page.locator(`${section} .dna__shadow`);
  const still = await shadow.getAttribute('transform');
  await page.waitForTimeout(2000);
  expect(await shadow.getAttribute('transform')).toBe(still);
  await page.getByRole('button', { name: 'Next step' }).click();
  await expect(page.locator(current)).toHaveText(TITLES[1] as string);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the four steps are a plain list, the slideshow parts hidden', async ({ page }) => {
    await page.goto('/learn');
    for (const t of TITLES) await expect(page.getByRole('heading', { name: t })).toBeVisible();
    await expect(page.locator(`${section} .lsl__art`)).toBeHidden();
    await expect(page.getByRole('button', { name: 'Next step' })).toBeHidden();
  });
});

test('the slideshow costs under 16 KB of JavaScript, gzipped (about 13 KB)', async ({ page }) => {
  const sizes: Promise<number>[] = [];
  page.on('response', (res) => {
    if (res.request().resourceType() !== 'script' || /sw\.js|registerSW/.test(res.url())) return;
    sizes.push(
      res
        .body()
        .then(async (b) => {
          const { gzipSync } = await import('node:zlib');
          return gzipSync(b).length;
        })
        .catch(() => 0),
    );
  });
  await page.goto('/learn');
  await expect(page.locator(`${section} .lsl__svg`)).toHaveAttribute('data-motion', 'driven');
  const total = (await Promise.all(sizes)).reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThan(16 * 1024);
});
