# Houser brand kit (social)

The reference for every Instagram post, reel and story. Read this, then `docs/voice.md` (the full voice). The site is the source of truth: when this file and the code disagree, the code wins, and this file gets fixed.

Assets are made as code, never by hand: `marketing/instagram/src/` (HTML + inline SVG on the site's tokens, fonts and Star geometry), rendered by `pnpm tsx scripts/build-instagram.ts` (Playwright's Chromium, about 5 s). Add `--html` to keep the source pages for a browser.

## Look: a club flyer

Flat colour panels, heavy condensed type, offset print shadows, paper grain, stickers. No gradients, no blur, no glow, no photos of artists (D42).

### Palette (`src/styles/tokens.css`)

| Name       | Hex       | Use                                                       |
| ---------- | --------- | --------------------------------------------------------- |
| Warm black | `#14110f` | The page. Also the ink on every light panel.              |
| Paper      | `#efe4d2` | Panel; text on black.                                     |
| Pink       | `#ff6fa8` | Panel; "play / act"; first style (A) in a compare.        |
| Green      | `#9be88b` | Panel; "right / progress"; second style (B) in a compare. |
| Ink muted  | `#5a5048` | Small labels on paper and green. **Never on pink.**       |
| Text muted | `#b5a794` | Small labels on black.                                    |

- Text on paper, pink and green is always ink `#14110f`. Pink or green type only on black.
- Next to each other, panels never repeat a colour. On the grid, alternate tones so no two neighbours match.
- Grain on every light panel (the site's feTurbulence noise, `GRAIN` in `kit.ts`). None on black.

### Type

- **Display:** Bricolage Grotesque 800, condensed (`font-stretch` 75–78 % for headlines, 85 % for numbers in labels), line height 0.86, tracking −0.03 em. Short lines, sentence case, a full stop is fine. The site's own subset is in `src/assets/fonts/`.
- **Body and labels:** Inter. Eyebrows are Inter 600, uppercase, +0.08 em tracking, muted colour.
- Headline at least 130 px on a 1080 px post; body at least 40 px. If it does not fit, cut words, not size.

### The Sound DNA Star

The brand's one picture. Six arms, one per dimension, each as long as its value (0–10): tempo at the top, then clockwise groove, percussion, melody, vocals, energy. Always drawn from real DNA data with `starPath` / `starModel`, never by hand.

- **Body** ink on light panels, paper on black. **Print** inside it in pink or green. **Offset shadow** in the other ink (paper on pink and green panels), down and right, flat.
- **Print motif** comes from the strongest dimension: percussion = dots, melody = stripes, groove = waves, vocals = rings, energy = rays, tempo = dashes. It fades out from the runner-up's side (halftone: elements shrink); faster styles print denser.
- **Compare overprint:** style A solid outline, style B dashed outline, the shared area in the body ink. A is pink, B green; an ink that matches its panel turns paper. Always add the key (solid / dashed / "What they share").
- **Corner print:** big Stars hang past a panel's edge and get cut by it, as on the home page. On the grid that cut is where a Star crosses into the next post.
- **Logo mark** (`src/core/brand-mark.ts`): the deep house Star, pink body, green shadow, on black. Its values are fixed; don't swap in another style.
- **Motion** (reels): the home hero's "Lift & Land" (D66). Eight styles in `HERO_CYCLE`, one every 8 beats, morph over 1 beat, land with a spring, print ink alternating pink and green. `src/lib/star-motion.ts` drives it.

### Stickers

- **"?" sticker:** green disc, ink "?", hard ink shadow, tilted 10°, sitting on the lower-left edge of a Star. Means "guess" (the game). On the site it breathes once every 4 beats.
- **Round stickers** (`src/components/stickers.ts`): pink disc + check = right, half-filled + check = right with a hint, paper + cross = wrong. Never emoji squares.

### Shadows and shape

- Shadows are a flat second ink, offset down-right, never blurred: Star 16 units of its 400 frame; stickers ~6 % of their diameter; cards 6–9 px at site scale.
- Rounded everywhere, pills for buttons. Cards may tilt about 1°.

### Do / don't

| Do                                                       | Don't                                                     |
| -------------------------------------------------------- | --------------------------------------------------------- |
| One idea and one headline per post                       | Gradients, glows, drop-shadow blur, 3D                    |
| Real Stars from content data, the right style named      | Hand-drawn or "decorative" Stars that match no style      |
| Ink text on light panels                                 | Muted ink on pink; pink or green text on paper            |
| Let a big Star get cut by the edge                       | Shrink a Star to fit politely in the middle of every post |
| Facts the site states (BPM ranges, taglines, cues)       | New claims about artists, history or "the best" anything  |
| Name only `reviewed` styles (15 today, see `content/`)   | Amapiano or Italo / Balearic until Ruslan reviews them    |
| Grid-safe text: inside 60 px of the left/right edges     | Track artwork, artist photos, label logos                 |
| No audio, or music Ruslan approves (royalty-free / made) | Deezer previews in reels, ever (30 s previews, play only) |

## Voice

Read `docs/voice.md`. One voice, **the friend who takes you out**: warm, specific, a little playful, never showing off. The tone follows the feature:

- **Learn and Compare:** warm and sensory, one image per caption, then the hearable fact. No exclamation marks.
- **Daily game:** cheeky, short lines, numbers as digits, Wrapped-style. At most one exclamation mark.
- **Calls to action:** a verb first, 3–4 words ("Play today's five", "Hear the difference").

Rules that matter most on Instagram: talk to one person ("you"); feeling first, fact right behind it; plain words, jargon explained once; US spelling; no emoji (the product is emoji-free, D56); nothing from the slop list (soundscape, vibrant, euphoric, iconic, banger, "Let's dive in", "Whether you're…").

**Five example captions**

1. Hour seven, and you hear every click. That's minimal / deep tech: almost no melody, a groove that does all the talking. See its shape at houser.party
2. 4 out of 5. Your ears have been out dancing. Today's five are up, and they're gone at midnight.
3. Same club, different rooms. Deep house keeps the jazzy chords; tech house trades them for a rubbery bass riff. Play both, hear the switch.
4. A mirror ball on a summer rooftop. Nu-disco is a funky bassline that walks like a live bass guitar, with strings shimmering on top, usually 115–125 BPM.
5. Can you tell afro house from organic house in 30 seconds? Drums that push, drums that float. Try it in today's game.

## Profile

- **Handle:** @houser.party (linked from the site, `SOCIAL_PROFILES`).
- **Name:** Houser. **Bio (≤ 150 characters):** "Hear the difference between house styles. / Daily game · 15 styles · A/B compares" + link houser.party.
- **Avatar:** 1080 × 1080, the art inside the middle ~70 % (it is shown as a small circle, ~110 px on a profile and ~32–40 px next to posts). Check it at 40 px before using it. **In use: option A** (`instagram/avatar/avatar-a-mark-dark.png`, the logo mark on black; Ruslan, 15 Dec 2026). B and C stay as files: they turned to noise at 40 px.

## Hashtags

At most **5 per post** (Instagram began capping posts and reels at 5 in December 2025). Pick: 1–2 core + 1 feature + 1–2 styles in the post.

- **Core:** `#housemusic` `#houser`
- **Feature:** `#houserdaily` (game) · `#sounddna` (Learn) · `#musicquiz` (game, discovery)
- **Styles:** `#deephouse` `#techhouse` `#afrohouse` `#organichouse` `#melodichouse` `#progressivehouse` `#soulfulhouse` `#ukgarage` `#minimaldeeptech` `#nudisco` `#chicagohouse` `#jackinhouse` `#lofihouse` `#basshouse` `#electrohouse`

Put them at the end of the caption, after one empty line. No hashtags in the image.

## Instagram specs (checked 15 Dec 2026)

| Format       | Size             | Notes                                                                                                                               |
| ------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Feed post    | **1080 × 1440**  | 3:4. The profile grid crops to 3:4, so this size shows whole there. Keep text 60 px from the sides and ~90 px from top and bottom.  |
| Carousel     | 1080 × 1440 each | All slides the same ratio as the first.                                                                                             |
| Reel / story | 1080 × 1920      | 9:16. Keep text out of the top ~250 px and bottom ~380 px (app chrome). The reel's grid cover is the middle 1080 × 1440: design it. |
| Avatar       | 1080 × 1080      | Shown as a circle; art in the middle ~70 %.                                                                                         |

**The grid moves.** The newest post sits top left, and each new post shifts every tile one place. Only left–right neighbours in a row stay neighbours, and only if posts go up in threes. So: art may cross a vertical seam inside a row, never a horizontal one; post in batches of 3 to keep rows whole; every tile must still work alone in the feed.

## Reels

- **Silent, music added in the app.** Ruslan picks a track from Instagram's library when posting: one track, no switch in the music (15 Dec 2026). A code-made beat exists (`marketing/reels/src/beat.ts`) but is parked.
- **On a 124 BPM grid.** The Star changes shape every 8 beats and lands on the "one"; reels start on a downbeat and last whole bars, so a 120–126 BPM house track started on a downbeat stays in time and the loop is seamless.
- **The real Star.** Reels are drawn by the site's own driver (`src/lib/star-motion.ts`) through Astro's dev server, frame by frame on a fake clock, and encoded to H.264 MP4 by Chromium (no ffmpeg). `pnpm tsx scripts/build-instagram.ts reels`; `stills` for review frames.
- **Layout.** 1080 × 1920: eyebrow and headline from y 270, Star in the middle, name and one line under it, nothing below y 1540 (app chrome) or above y 250. Captions, music notes and alt text: `marketing/reels/captions.md`.

## Files

- `marketing/instagram/src/kit.ts`: tokens, fonts, Star, overprint, mark and sticker renderers.
- `marketing/instagram/src/launch.ts`: the 6 launch posts as one canvas. `avatar.ts`, `profile.ts`: avatar options, grid preview.
- `marketing/instagram/posts/`, `avatar/`, `grid-preview.png`: rendered PNGs. `captions.md`: captions, alt text, hashtags, posting order.
- `marketing/reels/src/`: `reels.ts` (the reels), `render.ts` (frames to MP4), `mp4.ts` (the MP4 writer), `beat.ts` (the parked beat). `marketing/reels/captions.md`.
