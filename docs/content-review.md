# Content review: 15 subgenre drafts (W1-08, parked styles W2-14)

For Ruslan. Everything in `content/subgenres/` is `status: draft`. Review a file, fix what you disagree with, then flip `status: reviewed` yourself. Nothing is published until you do.

## How to review

1. Read the file in `content/subgenres/<slug>.md` (front-matter and body).
2. Listen: play 2–3 anchor-artist tracks and check that the **cues** are what you actually hear.
3. Tick the row below, and resolve any open items listed under the slug in "Unsure claims".
4. `pnpm validate-content` must still pass.

## Checklist

| Slug                                                           | DNA ok? | Anchors ok? | Cues ok? | Text ok? | Sources open? |
| -------------------------------------------------------------- | ------- | ----------- | -------- | -------- | ------------- |
| [deep-house](../content/subgenres/deep-house.md)               | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [tech-house](../content/subgenres/tech-house.md)               | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [afro-house](../content/subgenres/afro-house.md)               | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [organic-house](../content/subgenres/organic-house.md)         | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [melodic-house](../content/subgenres/melodic-house.md)         | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [progressive-house](../content/subgenres/progressive-house.md) | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [minimal-deep-tech](../content/subgenres/minimal-deep-tech.md) | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [lo-fi-house](../content/subgenres/lo-fi-house.md)             | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [soulful-house](../content/subgenres/soulful-house.md)         | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [jackin-house](../content/subgenres/jackin-house.md)           | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [nu-disco](../content/subgenres/nu-disco.md)                   | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [chicago-house](../content/subgenres/chicago-house.md)         | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [electro-house](../content/subgenres/electro-house.md)         | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [bass-house](../content/subgenres/bass-house.md)               | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |
| [uk-garage](../content/subgenres/uk-garage.md)                 | [ ]     | [ ]         | [ ]      | [ ]      | [ ]           |

"Sources open?" is there because Discogs blocks automated checks (see below): click each Discogs link once.

## DNA table (Houser's take, relative across the 15 launch styles)

Tempo is mapped from the middle of the BPM range (110 BPM = 0, 135 BPM = 10). The other five are judgement calls: please challenge them.

| Slug              | BPM     | tempo | groove | percussion | melody | vocals | energy |
| ----------------- | ------- | ----- | ------ | ---------- | ------ | ------ | ------ |
| deep-house        | 118–124 | 4     | 4      | 3          | 6      | 4      | 3      |
| tech-house        | 124–128 | 6     | 5      | 3          | 2      | 2      | 7      |
| afro-house        | 118–122 | 4     | 6      | 9          | 5      | 5      | 5      |
| organic-house     | 112–122 | 3     | 5      | 8          | 7      | 3      | 3      |
| melodic-house     | 120–124 | 5     | 3      | 3          | 9      | 2      | 6      |
| progressive-house | 120–128 | 6     | 3      | 2          | 8      | 2      | 7      |
| minimal-deep-tech | 122–128 | 6     | 7      | 4          | 1      | 1      | 5      |
| lo-fi-house       | 115–125 | 4     | 6      | 2          | 4      | 1      | 3      |
| soulful-house     | 118–126 | 5     | 5      | 5          | 8      | 9      | 4      |
| jackin-house      | 122–128 | 6     | 6      | 2          | 2      | 4      | 7      |
| nu-disco          | 115–125 | 4     | 5      | 6          | 8      | 5      | 5      |
| chicago-house     | 118–126 | 5     | 3      | 1          | 3      | 5      | 6      |
| electro-house     | 126–132 | 8     | 2      | 1          | 6      | 2      | 9      |
| bass-house        | 126–130 | 7     | 4      | 1          | 2      | 3      | 9      |
| uk-garage         | 130–135 | 9     | 9      | 3          | 6      | 8      | 6      |

## Relation graph

Drafted before the files, as one graph. `often_confused` feeds the game's distractors; `related` is a looser "next to this"; `evolved_from` points one way. `pnpm validate-content` checks that `often_confused` and `related` are symmetric and that every style has ≥ 2 `often_confused`.

**often_confused** (22 pairs):

| Style             | Often confused with                                           |
| ----------------- | ------------------------------------------------------------- |
| deep-house        | soulful, melodic, minimal-deep-tech, lo-fi, organic, nu-disco |
| tech-house        | minimal-deep-tech, jackin, bass-house, progressive            |
| afro-house        | organic, melodic                                              |
| organic-house     | afro, melodic, deep                                           |
| melodic-house     | deep, afro, organic, progressive                              |
| progressive-house | melodic, tech, electro                                        |
| minimal-deep-tech | deep, tech                                                    |
| lo-fi-house       | deep, chicago                                                 |
| soulful-house     | deep, chicago, nu-disco, uk-garage                            |
| jackin-house      | tech, chicago                                                 |
| nu-disco          | soulful, deep                                                 |
| chicago-house     | soulful, jackin, lo-fi                                        |
| electro-house     | bass, progressive                                             |
| bass-house        | tech, electro, uk-garage                                      |
| uk-garage         | bass, soulful                                                 |

**related**: deep ↔ tech, deep ↔ chicago, deep ↔ afro, deep ↔ uk-garage, tech ↔ electro, nu-disco ↔ chicago.

**evolved_from**: deep ← chicago; tech ← chicago; afro ← deep; organic ← deep, melodic; melodic ← progressive, deep; progressive ← chicago; lo-fi ← chicago, deep; soulful ← chicago; jackin ← chicago. (Chicago, nu-disco, electro house, bass house, UK garage and minimal / deep tech have none: their roots are outside this set, or the sources did not support a link.)

Things to decide: deep house has 6 `often_confused` partners, which is a lot. The game would still work, but you may want to trim it.

## Cross-cutting items

- **Discogs pages could not be checked.** Discogs returns 403 to automated requests, so the 3 `discogs.com/style/...` links (deep-house, progressive-house, electro-house) were not opened. Please click them. If a style page does not exist, replace the source with a publication.
- **`discogs_styles` values** are my best guess at Discogs' style names (e.g. "Garage House" for soulful house, "Minimal" for minimal / deep tech). They matter in Phase 2 for artist DNA, so check them against Discogs when you click through.
- **Red Bull link**: `redbull.com/gb-en/guide-to-norwegian-space-disco-scene` (nu-disco) answered 403 to my check, probably bot blocking. It appeared in search results; please click it.
- **Anchor artists**: the content rules ask for artists with several releases tagged with the matching Discogs style. I could not query Discogs, so anchors are based on web search and my knowledge of each scene. Please skim every list and strike anyone who feels off.
- **Anchor labels** were picked the same way. The weakest are listed under each slug below.
- **No `at` timestamps** anywhere: they only belong on comparison pages (W2-02).

## Unsure claims, by slug

### deep-house

- "Emerged in the 1980s": Wikipedia's description. The claim that Larry Heard / Mr. Fingers is an early reference is general scene history; I did not pin it to a source page.
- Kerri Chandler, Ron Trent, Theo Parrish and Moodymann as anchors: strongly associated with deep house, but Wikipedia files Moodymann and Parrish under Detroit deep house, so the summary names Ron Trent instead.
- Label "Alleviated Records" (Larry Heard's label): from memory.

### tech-house

- "Emerged in the 1990s": from memory. The Roland article is titled "Swag Records, birthplace of tech house" but I did not read it in full.
- Solardo, Fisher, Eats Everything and Patrick Topping: sources describe the 2010s wave; Solardo not directly confirmed.
- Labels "Repopulate Mars" and "Solid Grooves": from memory.

### afro-house

- "Mainly South Africa, from the 1990s": Wikipedia. Black Coffee, Da Capo and Culoe De Song: Wikipedia and Mixmag. Shimza and Black Motion: named on Wikipedia (per the reviewer). Caiiro was dropped.
- Labels: Soulistic is Black Coffee's (Wikipedia). Sondela Recordings is Defected's Afro house label; Spinnin' Deep is from a search summary. Rise Music was dropped (a Berlin collective rather than a core Afro house label).
- "Afro house, about 120 BPM" in the amapiano file is a rounding of the 118–122 range. Wikipedia says the genre runs 80–122 BPM; the file uses a typical club range.

### organic-house

- "Beatport added a genre around 2020": sources disagree (2018 vs 2020). The body says "around 2020".
- Bedouin and Monolink are from search results; Lee Burridge, Sébastien Léger and Oliver Koletzki are the names Wikipedia gives. Nicola Cruz, Sabo and Be Svendsen were dropped. Crosstown Rebels was dropped (mostly dark tech house).
- BPM 112–122: from memory (the genre is looser than most).

### melodic-house

- 2010s origin and "grew from progressive and deep house": from memory plus the Magnetic Mag note that the genre sits at the crossroads of melodic and progressive.
- Eli & Fur and Yotto: Yotto supported by search; Eli & Fur only as an Anjunadeep act.
- Afterlife was removed (melodic techno label). Colorize is an Enhanced Music sub-label for deep, melodic and progressive house. The Wikipedia "Melodic house" link redirects to the Progressive house article, so the title says so. `evolved_from` now lists progressive and deep house.
- `discogs_styles`: Discogs has no "Melodic House" style that I could confirm, so I used Progressive House and Deep House.

### progressive-house

- UK, early 1990s: Wikipedia.
- Eric Prydz fits progressive house but is also big in other styles; "Renaissance" as a label: from memory, please check.
- Emfire is Sasha's label and Sudbeat is Hernan Cattaneo's: from memory.

### minimal-deep-tech

- This slug mixes two ideas (minimal house and deep tech). The text mostly describes minimal / microhouse. "Deep tech" as a style name is not covered by a source I opened.
- Rhadoo and Raresh are Romanian minimal artists: from memory. Zip: from memory.
- "From the late 1990s in Europe, especially Germany, around Perlon and Playhouse": Wikipedia (Microhouse) and the RBMA oral history; dates differ between sources. `evolved_from` is empty because minimal techno (early 1990s) predates microhouse. Luciano, Zip, Raresh and Rhadoo are not on the Wikipedia page: from memory.

### lo-fi-house

- "Mid-2010s", "reaction against EDM", "outsider house" origin: Wikipedia and Mixmag via search.
- Lone was replaced by Anthony Naples (named on Wikipedia as an outsider-house artist).
- Labels: Lobster Theremin and Coastal Haze came from search; Brainfeeder and Ninja Tune are labels of Ross From Friends and DJ Seinfeld, which I did not confirm.

### soulful-house

- "Late 1980s and 1990s, Chicago and New York": from memory.
- "Masters At Work made it a global sound": paraphrase of a retailer blurb. Opinion-ish; soften if you prefer.
- Joe Claussell and Osunlade sit between soulful, deep and spiritual house.
- Discogs style: I used "Garage House", which is a separate Discogs style. Check this.

### jackin-house

- Wikipedia has no standalone jackin' house article, so the first source is "Styles of house music" and the page on the dance move; both describe jacking only loosely.
- "Beatport made it a standalone genre in 2024" is in a search summary but not in the text; I left it out of the file.
- Claude VonStroke, Justin Martin and Dirtybird are more "tech house with funk" than classic jackin'; Cajmere, Green Velvet and Mark Farina are the older roots.

### nu-disco

- "Early 2000s": Wikipedia says the genre was popular in the early 2000s. The Norwegian "space disco" strand is from the Red Bull and Wikipedia pages.
- Joey Negro and Aeroplane replaced Purple Disco Machine and Dimitri From Paris (no source / more an editor); both are from memory. Wikipedia's origin for the term is mid-1990s UK: the file says "rose to popularity in the early 2000s".
- The name "Disco / Nu-Disco" is used for the display name because D2 says "disco/nu-disco".

### chicago-house

- "Early 1980s" and the Warehouse / Frankie Knuckles story: Wikipedia and Chicago sources. Dates differ (1976 vs 1977 for Knuckles' arrival), and I only say "early 1980s" for the style.
- 118–126 BPM: from memory; classic records vary.
- Larry Heard also appears under deep-house: this is deliberate, he is claimed by both.
- Dance Mania is a Chicago ghetto-house label; it fits "Chicago" but not strictly "classic" house.

### electro-house

- "2000s": Wikipedia (not read in full). Where the style comes from is not claimed; `evolved_from` is empty on purpose.
- Deadmau5, Afrojack: associated with the style but both moved around; Fedde Le Grand and Wolfgang Gartner from memory.
- The Discogs link was not opened.

### bass-house

- "2010s, mixing house with UK garage and grime traditions": from a search summary of several blogs. Sources vary, and one claims the late 1990s. I used the majority view.
- `evolved_from` is empty: I had guessed electro-house and the reviewer found no support. Tchami was removed from the anchors (closer to future house).
- Labels: Night Bass (AC Slater) and Confession (Tchami) are supported; Bite This! (Jauz) from a search snippet.
- `discogs_styles: Bass House`: unclear whether Discogs has this style.

### uk-garage

- "Mid-1990s London, from New York garage house and jungle / pirate radio": Wikipedia and Red Bull via search. 130–135 BPM is typical; speed garage is faster.
- Todd Edwards is American; I list him because Locked On released him and he shaped the sound.
- `evolved_from` is empty on purpose: US garage house is the real ancestor and is not one of the 15.

### amapiano (parked, W2-14: file is `_amapiano.md`, notes kept for when it returns)

- "Gauteng, 2010s, house + kwaito + jazz": from Wikipedia's summary and Mixmag via search; I did not read either in full. Check the origin date.
- Labels: Piano Hub is attributed to Kabza De Small by one source, and the name is also used by another business; New Money Gang is DJ Maphorisa's; Major League Music is listed by a search result as a home for amapiano. All from search results only. Ace of Spades was dropped (unverified).
- Kelvin Momo leans more toward "private school" amapiano than the main sound.

### italo-balearic (parked, W2-14: file is `_italo-balearic.md`, notes kept for when it returns)

- Two styles in one slug (D3). The BPM range 105–125 is wide for that reason.
- Alfredo: credited as the "father of the Balearic beat" at Amnesia (search results).
- Klein + M.B.O. (Milan duo, "Dirty Talk", 1982) and Gazebo were added after the review. Alexander Robotnick and Doctor's Cat are from memory. Giorgio Moroder was removed (disco/synth pioneer, not core Italo).
- Labels: ZYX Records is the label tied to the term "Italo disco" (Wikipedia). Baby Records (Milan, Gazebo) and Discomagic come from a search summary; Discomagic is not checked further.
- Klein & MBO, Alexander Robotnick: from memory.

## Reviewer pass

One `content-reviewer` pass ran before the PR. Checked and fine: summaries ≤ 60 words with BPM and three artists, bodies well under 350 words, "usually" on every BPM, tempo values match the mid-BPM formula, all `related` / `often_confused` pairs symmetric, ≥ 2 `often_confused` everywhere.

Fixed after the pass: US spellings in prose (neighbor, synthesizers, colors, centerpiece); unexplained jargon (2-step, kwaito, microhouse, four-on-the-floor); two-feature or mood-only cues (tech, lo-fi, soulful, electro, italo); passages that stayed too close to Wikipedia's wording (deep, organic, nu-disco); the Louie Vega / Masters At Work double entry; origin and era wording (organic, nu-disco, minimal, bass, electro); anchors and labels that were off-genre or unverified (afro, organic, melodic, lo-fi, nu-disco, bass, amapiano, italo, uk-garage); and several guessed `evolved_from` links (removed). Chicago house groove went from 4 to 3.

Left for you:

- `chicago-house` ↔ `deep-house` could also be an `often_confused` pair (reviewer's suggestion). They are `related` for now.
- `minimal-deep-tech` describes minimal / microhouse; "deep tech" has no source yet.
- Wikipedia lists the Moodymann / Theo Parrish pair under Detroit deep house: both remain as anchors on deep-house.
- Anchor and label lists are still from search results and memory, not Discogs style counts.

---

# Comparison drafts (W2-02)

For Ruslan. Everything in `content/comparisons/` is `status: draft`. These files have no `track_a` / `track_b` and no `at` timestamps yet: both wait for approved tracks from curation (W1-12). Review a file, fix what you disagree with, then flip `status: reviewed` yourself.

## How to review a comparison

1. Read `content/comparisons/<a>-vs-<b>.md` next to the two subgenre files it compares.
2. **Pair ok?** Is this a mix-up listeners really make? (Swap candidates are in "Alternates" below.)
3. **Summary ok?** The first sentence must name the single most audible difference. ≤ 60 words.
4. **Cues ok?** Each cue is one listenable contrast, tagged `a`, `b` or `both` correctly. Play two anchor tracks per side and check you can hear it.
5. **Consistent?** Nothing contradicts either subgenre file or its DNA seed (tempo, groove, percussion, melody, vocals, energy). BPM figures match the subgenre files.
6. **Body ok?** "How to tell them apart", "Where they overlap" and a "Quick test" you can do in the first 10 seconds.
7. **No unsourced claims.** Comparisons have no `sources` field (D32), so every fact must already be in a subgenre file. If you spot a new one, cut it or add it to the subgenre file with a source first.
8. `pnpm validate-content` must still pass.

## Checklist

| Comparison                                                                                         | Pair ok? | Summary ok? | Cues ok? | Consistent? | Body ok? |
| -------------------------------------------------------------------------------------------------- | -------- | ----------- | -------- | ----------- | -------- |
| [afro-house-vs-organic-house](../content/comparisons/afro-house-vs-organic-house.md)               | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [bass-house-vs-electro-house](../content/comparisons/bass-house-vs-electro-house.md)               | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [chicago-house-vs-jackin-house](../content/comparisons/chicago-house-vs-jackin-house.md)           | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [chicago-house-vs-lo-fi-house](../content/comparisons/chicago-house-vs-lo-fi-house.md)             | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [deep-house-vs-minimal-deep-tech](../content/comparisons/deep-house-vs-minimal-deep-tech.md)       | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [deep-house-vs-tech-house](../content/comparisons/deep-house-vs-tech-house.md)                     | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [deep-house-vs-soulful-house](../content/comparisons/deep-house-vs-soulful-house.md)               | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [melodic-house-vs-organic-house](../content/comparisons/melodic-house-vs-organic-house.md)         | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [melodic-house-vs-progressive-house](../content/comparisons/melodic-house-vs-progressive-house.md) | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |
| [soulful-house-vs-uk-garage](../content/comparisons/soulful-house-vs-uk-garage.md)                 | [ ]      | [ ]         | [ ]      | [ ]         | [ ]      |

## After curation

- Add `track_a` / `track_b` (approved track ids) only when both sides have a track you are happy with.
- Add `at` (seconds into the 30 s preview, loose) to a cue only after listening to that exact preview.

## Alternates

W2-14 swapped in two of the three alternates, `afro-house-vs-organic-house` (drums-first vs floating) and `deep-house-vs-soulful-house` (the voice as texture vs the voice as the song), when amapiano and italo-balearic were parked. One alternate is left if you want to swap a pair: `bass-house-vs-tech-house` (growl vs roll). It is `often_confused` in the graph.

## Reviewer pass (comparisons) and findings in the subgenre files

One `content-reviewer` pass ran over the 10 comparisons. Fixed afterwards: an unexplained "four-on-the-floor" (Chicago pairs), an overstated "samples off the grid" (lo-fi), one claim that contradicted the deep vs tech comparison (deep vs minimal), a quick test that did not match the amapiano file, "long" build-ups and "late peak" wording that the subgenre files do not support, and several weak or repeated cues.

Found in the **subgenre files** (not edited here, since W2-02 may not touch them; for you to decide):

- `jackin-house`: the anchors list Cajmere and Green Velvet as two artists, but they are reportedly the same person (Curtis Jones). Mark Farina's Discogs tags are probably House / Deep House rather than a jackin' style. Check both on Discogs.
- `afro-house`: the label "Spinnin' Deep" is a deep house label and may not belong under Afro house.
- `lo-fi-house`: the labels "Ninja Tune" and "Coastal Haze" look weakly tied to the style.
- `nu-disco`: `vocals: 5` sits oddly next to "vocals rarely dominate" (Chicago and Afro house are also 5). 3–4 may fit better.
- `minimal-deep-tech`: `energy: 5` sits oddly next to the tech house file calling it "quiet and subtle". 4 may fit better.

## Parked styles (W2-14)

Amapiano and italo-balearic are out of the launch build (ADR D33). Their files are kept with a `_` prefix (`content/subgenres/_amapiano.md`, `_italo-balearic.md`, `content/tracks/_*.yaml`, `content/comparisons/_afro-house-vs-amapiano.md`, `_italo-balearic-vs-nu-disco.md`) and no longer count towards the checklists above. The review notes for the two files stay above in "Unsure claims".

**New `often_confused` pair, for you to confirm:** `nu-disco ↔ deep-house`. Nu-disco lost its Italo / Balearic partner and had only soulful house left. Deep house is the most plausible stand-in (both are warm, groove-led and chord- or bass-friendly). Added symmetrically, with a "How to tell it apart" bullet on both files.
