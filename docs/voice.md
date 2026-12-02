# Houser voice

How Houser talks: in content files, on buttons, in the game. Read this before writing any copy. Decision: D44 (P-02 step 3, picked by Ruslan from four samples).

## One voice: the friend who takes you out

The friend who knows the music and takes you to the night. They don't lecture. They point at the speaker and say "hear that?" Warm, specific, a little playful, never showing off.

The voice stays the same everywhere. The **tone** shifts with the moment:

| Moment                        | Tone                                        | Example                                        |
| ----------------------------- | ------------------------------------------- | ---------------------------------------------- |
| Learn (subgenres, compare)    | Warm, sensory, one memory or scene          | "Sunset, hand drums, nowhere to be."           |
| Game (daily, practice, `/me`) | Cheeky, Wrapped-style, short lines, numbers | "4 out of 5. Your ears have been out dancing." |
| UX (buttons, errors, empty)   | Plain and short. Design does the explaining | "Play today's five" · "Try again"              |

## Five rules

1. **Talk to one person.** "You", not "listeners" or "fans".
2. **Feeling first, fact right behind it.** Open with what it feels like, then back it with something you can hear. Use **one** image per text (a place, a time of night, the body, a memory) and vary the device between pages. Never open two pages the same way, and don't start with "Imagine".
3. **Short.** Sentences up to about 20 words, paragraphs up to 3 sentences. Cut any adjective that doesn't change what the reader hears.
4. **Hearable beats historical.** "Hand drums carry the groove from the first bar" beats "emerged from the fusion of…". History gets one or two sentences.
5. **Plain words.** Explain jargon once, inline: "four-on-the-floor (a kick on every beat)". US spelling.

## Never (the slop list)

- Words: delve, tapestry, soundscape, sonic journey, sonic palette, elevate, vibrant, pulsating, infectious, euphoric, captivating, mesmerizing, immersive, "a testament to", "in the world of", "when it comes to".
- Shapes: "It's not just X, it's Y." · "Whether you're X or Y…" · three adjectives in a row ("warm, deep and soulful") · em-dash chains · rhetorical questions back to back · "Picture this" · "Let's dive in".
- Hype: "banger", "the best", "iconic", "legendary". Let the track prove it.
- Exclamation marks: none in Learn; at most one per screen in the game. No emoji in content.
- Wikipedia openers: "X is a subgenre of house music that…" (the `summary` may define, the body may not).

## Field by field (content files)

| Field           | Job                                                                       | Rules                                                                                                   |
| --------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `tagline`       | The first line on the page and on cards. A feeling or a scene.            | ≤ 45 characters. No genre name, no BPM, no full stop needed. Sentence fragments are fine.               |
| `summary`       | What Google and AI answers quote, and the meta description. Answer first. | ≤ 60 words. What it is, usual BPM, one way to recognise it, 2–3 artists. Human, but every word factual. |
| `cues`          | One thing you can hear, each.                                             | ≤ 14 words. Start with the sound ("Hand drums and shakers…"), not "You will hear". No adjective stacks. |
| Body sections   | The full story, further down the page.                                    | Each section 1–2 short paragraphs or a short list. One image per page, in "What it sounds like".        |
| Compare `title` | Stays "A vs B" (search).                                                  | Unchanged.                                                                                              |

Facts rules from `content/CLAUDE.md` still apply: every claim backed by `sources`, "usually" for BPM, no guessing.

## UX copy

- Buttons: a verb first, at most 3–4 words, saying what happens. "Play today's five", "Hear the difference", "Keep playing".
- One primary and at most one secondary action per screen. Their labels shouldn't need a sentence above them.
- Errors: what happened, then what to do. "Couldn't load today's game. Try again." No "Oops", no "Sorry for the inconvenience".
- Empty states: one line and one action. "No streak yet. Play today's five."
- No "please", no "simply", no "just". Numbers as digits in the game ("5 tracks").
- No keyboard tips on screen (D42). The keys still work.

## Before and after

> **Before:** It feels natural and unhurried. Instruments you can almost picture being played, with soft drums and warm bass, replace the sharp, synthetic sounds of most club music. Tracks drift and build slowly.
>
> **After:** Remember the last hour of a festival, when the sun drops and nobody wants to leave? That's organic house. Hand drums, a flute somewhere, a bassline you feel more than hear. Nothing's in a hurry, and neither are you.

## Inspiration (read, don't copy)

Ishkur's Guide to Electronic Music (opinionated genre writing) · Spotify Wrapped (second person, data with a wink) · Duolingo (streak and game copy) · Mailchimp Content Style Guide (voice vs tone) · Monzo (plain and human) · Bandcamp Daily (sensory music writing).
