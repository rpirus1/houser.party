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

test('the footer wordmark never covers a footer link, at any width', async ({ page }) => {
  for (const width of [375, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/about/');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLAnchorElement>('footer a')]
        .filter((a) => {
          const r = a.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !(hit && (hit === a || a.contains(hit)));
        })
        .map((a) => a.textContent?.trim()),
    );
    expect(covered, `width ${width}`).toEqual([]);
  }
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'feedback@houser.party' })).toHaveAttribute(
    'href',
    'mailto:feedback@houser.party',
  );
  await expect(footer.getByRole('link', { name: 'Instagram: @houser.party' })).toHaveAttribute(
    'href',
    'https://www.instagram.com/houser.party/',
  );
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

test('the home page ships no islands (HeroUI was removed in P-02)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('astro-island')).toHaveCount(0);
});
