import { expect, test } from '@playwright/test';

/**
 * Ruslan's playlists in the home page's about section (H-03): three plain links to Spotify that
 * open in a new tab, each with its cover; rows on phones, a shelf of tiles from 768px.
 */

const URLS = [
  'https://open.spotify.com/playlist/1qK13S9ZmvoY7AABn921mn',
  'https://open.spotify.com/playlist/4XMC5SFFNLF6ApqFfVA6Gp',
  'https://open.spotify.com/playlist/6pX2UENHsYuEZA7UAQZZ22',
];

test('three playlists link to Spotify in a new tab, each with its cover', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('list', { name: 'My playlists' });
  const links = list.getByRole('link');
  await expect(links).toHaveCount(3);
  for (const [i, url] of URLS.entries()) {
    const link = links.nth(i);
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(link).toHaveAccessibleName(
      /^Houser ’\d\d–\d\d Playlist · Ruslan \(Spotify, opens in a new tab\)$/,
    );
    const img = link.locator('img');
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
});

test('rows on a phone, a shelf of three tiles on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const links = page.getByTestId('playlists').getByRole('link');
  const phone = await links.evaluateAll((els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().top)),
  );
  expect(new Set(phone).size, 'one row per playlist').toBe(3);

  await page.setViewportSize({ width: 1280, height: 900 });
  const desktop = await links.evaluateAll((els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().top)),
  );
  expect(new Set(desktop).size, 'one shelf').toBe(1);
});

test('desktop: the covers line up with the heading row on both edges', async ({ page }) => {
  // No reveal animation, so nothing is mid-transform when measured.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const block = page.getByTestId('playlists');
  await block.scrollIntoViewIfNeeded();
  const edges = await block.evaluate((el) => {
    const box = (s: string) => el.querySelector(s)?.getBoundingClientRect();
    const covers = [...el.querySelectorAll('.playlist__cover')].map((c) =>
      c.getBoundingClientRect(),
    );
    return {
      title: box('.playlists__title')?.left,
      on: box('.playlists__on')?.right,
      first: covers[0]?.left,
      last: covers.at(-1)?.right,
    };
  });
  expect(edges.first).toBeCloseTo(edges.title ?? NaN, 0);
  expect(edges.last).toBeCloseTo(edges.on ?? NaN, 0);
});
