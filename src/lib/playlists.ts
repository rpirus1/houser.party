/**
 * Ruslan's Spotify playlists (H-03), shown in the home page's about section as plain links (no
 * embed, no third-party script). Each has its own cover in the Houser style, drawn by
 * scripts/build-playlist-covers.ts from one subgenre's Star into src/assets/playlists/<id>.png.
 */

export interface CoverArt {
  /** Subgenre whose Star the cover shows. */
  subgenre: string;
  tone: 'pink' | 'green' | 'paper';
  /** The Star's centre on the 1000 × 1000 cover, px. */
  x: number;
  y: number;
  /** Times the Star's 400-unit frame; 1 = 400 px. */
  scale: number;
  /** Degrees, clockwise. */
  rotate: number;
  /** Width of the "houser" wordmark, px. */
  wordmark: number;
}

export interface Playlist {
  id: string;
  title: string;
  /** The years it covers, for the line under the title. */
  years: string;
  url: string;
  cover: CoverArt;
}

export const PLAYLISTS: readonly Playlist[] = [
  {
    id: 'houser-20-22',
    title: 'Houser ’20–22',
    years: '2020–2022',
    url: 'https://open.spotify.com/playlist/1qK13S9ZmvoY7AABn921mn',
    cover: {
      subgenre: 'progressive-house',
      tone: 'pink',
      x: 640,
      y: 330,
      scale: 4.5,
      rotate: 0,
      wordmark: 230,
    },
  },
  {
    id: 'houser-23-24',
    title: 'Houser ’23–24',
    years: '2023–2024',
    url: 'https://open.spotify.com/playlist/4XMC5SFFNLF6ApqFfVA6Gp',
    cover: {
      subgenre: 'minimal-deep-tech',
      tone: 'green',
      x: 640,
      y: 330,
      scale: 4.5,
      rotate: 0,
      wordmark: 230,
    },
  },
  {
    id: 'houser-25-26',
    title: 'Houser ’25–26',
    years: '2025–2026',
    url: 'https://open.spotify.com/playlist/6pX2UENHsYuEZA7UAQZZ22',
    cover: {
      subgenre: 'electro-house',
      tone: 'paper',
      x: 640,
      y: 330,
      scale: 4.5,
      rotate: 0,
      wordmark: 230,
    },
  },
];
