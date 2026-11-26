# Content rules (loaded only when working in `content/`)

Audience: 20–40, goes out occasionally, not a DJ. English, global.

## Voice

- Answer-first. The `summary` (≤ 60 words) says what it is, its BPM range, how to recognise it and 3 artists. AI answers will quote it, so make it factual and self-contained.
- Show, don't define: concrete listening cues ("hand drums and shakers carry the groove from the first bar") beat genre history.
- Plain words. Explain any jargon (e.g. "four-on-the-floor") once, inline. No hype ("banger", "the best").
- British or US spelling: US.

## Facts

- Every factual claim (origin city, era, key artists/labels) must be backed by `sources` (≥ 2; Wikipedia + one music publication or Discogs style page). If unsure, write it in `docs/content-review.md`; don't guess.
- BPM ranges are typical ranges, not hard rules. Say "usually".
- Anchor artists must be strongly associated with the style (several releases tagged with the matching Discogs style), not just famous.
- DNA values are "Houser's take", relative across the 17 styles. Keep them consistent: compare against the already-written files before setting values.

## DNA dimensions (0–10)

| Dim        | 0                      | 10                           |
| ---------- | ---------------------- | ---------------------------- |
| tempo      | 110 BPM                | 135 BPM (mapped from BPM)    |
| groove     | straight, quantised    | swung, shuffled, broken      |
| percussion | synthetic drum machine | organic, hand drums          |
| melody     | loop-based, minimal    | melodic, harmonic, chord-led |
| vocals     | none                   | vocal-led                    |
| energy     | laid-back              | peak-time                    |

## Cues

- 3–5 per subgenre. Each one is a single listenable feature. `at` (seconds into the 30 s preview) only on comparison pages and only when verified against the actual preview. Phrase loosely ("from ~0:10").

## Status

- Everything you write is `status: draft`. Only Ruslan flips it to `reviewed`.
