# `src/core`: DNA math

Pure TypeScript shared by the app and `scripts/`. No I/O, no framework imports, no randomness.
Every function is deterministic: ties are broken by slug (`compareSlugs`, locale-independent) or
by the fixed `DIMENSIONS` order.

| Module           | What it does                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `types.ts`       | `Dna` (6 dims, 0–10), `SubgenreMix`, guards, clamping, `normalizeMix`, `roundDna`             |
| `tempo.ts`       | `bpmToTempo`: 110–135 BPM → 0–10, clamped; missing BPM → `null`                               |
| `dna.ts`         | `labelsToMix`, `primarySubgenre`, `mixToDna`, `trackDna`, `averageDna`, `averageMix`          |
| `match.ts`       | `dnaSimilarity` (cosine on DNA centred at 5), `mixOverlap` (Σ min), `matchScore` with reasons |
| `profile.ts`     | Taste DNA (decayed running mean of likes / "I'd go") and ear profile (accuracy per subgenre)  |
| `eligibility.ts` | `gameEligibility` (D17)                                                                       |

## Rounding

Nothing in `src/core` rounds intermediate values. Round only at an API boundary:

- **`matchScore().score`**: integer 0–100 (`Math.round`). Its `dnaScore`, `mixOverlap` and the
  `share`, `a`, `b` fields in reasons stay unrounded.
- **Reason texts**: DNA values are shown with one decimal (`toFixed(1)`).
- **Storage and display of DNA**: call `roundDna(dna)` (one decimal by default) when writing to
  D1 / JSON or rendering. Don't feed rounded values back into the math if you can avoid it.

## Missing data

Functions return `null` (DNA) or `{}` (mix) instead of inventing values: an empty mix, only
unknown subgenres, or no usable weights. A BPM alone never makes a track DNA. Callers decide the
fallback.

## Match score

`score = round(100 · (0.6 · dnaScore + 0.4 · mixOverlap))` when both sides have a mix, otherwise
`round(100 · dnaScore)` (e.g. a taste DNA without mix). `dnaScore = (cosine + 1) / 2`. An
all-midpoint DNA (all 5s) has no direction: cosine 1 against itself, 0 against anything else.

Reasons, in this order: one `summary`; up to 2 `shared-subgenre` (shared share ≥ 0.15); up to 2
`shared-trait` (both ≥ 2 from the midpoint on the same side, ≤ 2 apart); one `main-difference`
(largest gap, ≥ 3).

## Taste vs ear (D14)

Taste DNA and the ear profile are separate state with separate functions. Neither reads the other.
