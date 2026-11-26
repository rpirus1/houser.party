---
name: draft-subgenre
description: Draft or redraft one Houser subgenre content file (content/subgenres/<slug>.md) following the content rules. Use for "/draft-subgenre afro-house" or when asked to write or rewrite a subgenre page's content.
---

# /draft-subgenre <slug>

1. Read `content/CLAUDE.md` (rules + DNA scale) and the schema in `src/content.config.ts`.
2. Read the front-matter of **already-written** subgenre files (not their bodies) to keep DNA values and relations consistent across styles.
3. Research: use web search for 2+ reliable sources (Wikipedia, Discogs style page, a music publication such as Resident Advisor features, Mixmag or DJ Mag). Note the URLs in `sources`. Don't copy text; write it yourself.
4. Write `content/subgenres/<slug>.md`:
   - front-matter: every schema field, `status: draft`
   - body, in this order: `## What it sounds like` (2 short paragraphs), `## Where it came from` (1 paragraph), `## How to tell it apart` (1 paragraph per `often_confused` neighbour: the single most audible difference)
   - ≤ 350 words of body
5. Run `pnpm validate-content`. Fix until it passes.
6. Add any uncertain claim to `docs/content-review.md` under the slug.
