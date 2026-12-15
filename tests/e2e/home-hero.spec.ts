import { expect, test } from '@playwright/test';

/**
 * Home hero Star (H-02, D66): the server draws deep house; the script morphs it through eight
 * styles on the beat, with a pause button. Reduced motion keeps the still Star and no button.
 */

const host = '[data-hero-star]';
const body = `${host} .dna__body`;
const toggle = '[data-hero-toggle]';

test('the hero Star changes shape on its own and says what it shows', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator(`${host} svg`);
  await expect(svg).toHaveAttribute('data-motion', 'driven');
  await expect(svg).toHaveAttribute(
    'aria-label',
    'Sound DNA of 8 house styles, one after another.',
  );
  const first = await page.locator(body).getAttribute('d');
  // One shape lasts 8 beats (about 4 s at 121 BPM); the morph ends on the next "one".
  await expect
    .poll(async () => page.locator(body).getAttribute('d'), { timeout: 10_000 })
    .not.toBe(first);
});

test('the pause button stops the Star and the sticker, and starts them again', async ({ page }) => {
  await page.goto('/');
  const button = page.locator(toggle);
  await expect(button).toBeVisible();
  await expect(button).toHaveAccessibleName('Pause the moving shapes');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(host)).toHaveAttribute('data-paused', '');
  const held = await page.locator(body).getAttribute('d');
  await page.waitForTimeout(5000);
  expect(await page.locator(body).getAttribute('d')).toBe(held);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator(host)).not.toHaveAttribute('data-paused');
});

test('reduced motion keeps the still deep house Star and shows no pause button', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const svg = page.locator(`${host} svg`);
  await expect(svg).toHaveAttribute('data-motion', 'solo');
  await expect(svg).toHaveAttribute('aria-label', /^deep house sound DNA/i);
  await expect(page.locator(toggle)).toBeHidden();
});
