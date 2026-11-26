# Houser

Learn to hear the difference between house subgenres, then know which night out is for you.

A static-first PWA (Astro + React islands on Cloudflare Workers): subgenre pages with a "sound DNA" visual, A/B "hear the difference" pages, and a daily "Name this subgenre" game. Phase 2 adds a Lineup Decoder.

## Develop

```sh
pnpm install
pnpm dev          # http://localhost:4321
pnpm check        # typecheck + lint + format
pnpm test         # unit tests
pnpm test:e2e     # Playwright
```

## Docs

- [Roadmap](docs/roadmap.md): what's being built, status
- [Decisions](docs/decisions.md): ADR log
- [Plan](docs/PLAN.md) · [Brief](docs/BRIEF.md) · [Changelog](docs/changelog.md)

Data from Discogs, MusicBrainz, Deezer and Apple. 30-second previews only; no audio is hosted.
