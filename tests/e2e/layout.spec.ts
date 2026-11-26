import { expect, test } from '@playwright/test';

test('skip link is first in tab order, becomes visible, and moves focus to main', async ({
  page,
}) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator('#main')).toBeFocused();
});

test('header nav and footer attribution are present', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Learn', 'Daily', 'Compare']) {
    await expect(nav.getByRole('link', { name })).toBeVisible();
  }
  const footer = page.getByRole('contentinfo');
  for (const name of ['Discogs', 'MusicBrainz', 'Deezer', 'Apple', 'About']) {
    await expect(footer.getByRole('link', { name })).toBeVisible();
  }
});

test('focus is visible on interactive elements', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const s = getComputedStyle(document.activeElement as Element);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test('HeroUI probe hydrates when scrolled into view', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'HeroUI probe' })).toBeVisible();
  await expect(page.locator('astro-island:not([ssr])')).toHaveCount(1);
});
