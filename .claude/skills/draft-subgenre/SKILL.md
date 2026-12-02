---
name: draft-subgenre
description: Draft or redraft one Houser subgenre content file (content/subgenres/<slug>.md) following the content rules. Use for "/draft-subgenre afro-house" or when asked to write or rewrite a subgenre page's content.
---

# /draft-subgenre <slug>

1. Read `docs/voice.md` (voice, slop list, field rules), `content/CLAUDE.md` (facts + DNA scale) and the schema in `src/content.config.ts`. Use `content/subgenres/organic-house.md` as the voice exemplar.
2. Read the front-matter of **already-written** subgenre files (not their bodies) to keep DNA values and relations consistent across styles.
3. Research: use web search for 2+ reliable sources (Wikipedia, Discogs style page, a music publication such as Resident Advisor features, Mixmag or DJ Mag). Note the URLs in `sources`. Don't copy text; write it yourself.
4. Write `content/subgenres/<slug>.md`:
   - front-matter: every schema field including `tagline`, `status: draft`
   - body, in this order: `## What it sounds like` (2 short paragraphs, the page's one sensory image), `## Where it came from` (1 paragraph), `## How to tell it apart` (1 paragraph per `often_confused` neighbour: the single most audible difference)
   - ≤ 250 words of body
   - check the slop list in `docs/voice.md` before saving
5. Run `pnpm validate-content`. Fix until it passes.
6. Add any uncertain claim to `docs/content-review.md` under the slug.
