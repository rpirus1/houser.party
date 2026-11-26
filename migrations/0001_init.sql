-- 0001_init: Phase 1 + Phase 2 schema (D1 / SQLite). See docs/PLAN.md §2c.
-- content/ stays the source of truth for reviewed text; the DB mirrors runtime-queried fields only.
-- D1 enforces foreign keys by default (no PRAGMA needed).

CREATE TABLE subgenre (
  id TEXT PRIMARY KEY,                         -- slug, e.g. 'afro-house'
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES subgenre(id),
  family TEXT NOT NULL CHECK (family IN ('house','neighbour')),
  bpm_min INTEGER NOT NULL, bpm_max INTEGER NOT NULL,
  era TEXT,
  dna TEXT NOT NULL CHECK (json_valid(dna)),   -- {tempo,groove,percussion,melody,vocals,energy} 0–10
  discogs_styles TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(discogs_styles)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subgenre_relation (
  a_id TEXT NOT NULL REFERENCES subgenre(id),
  b_id TEXT NOT NULL REFERENCES subgenre(id),
  type TEXT NOT NULL CHECK (type IN ('related','often_confused','evolved_from')),
  PRIMARY KEY (a_id, b_id, type),
  CHECK (type = 'evolved_from' OR a_id < b_id)  -- symmetric types stored once
);

CREATE TABLE label (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  discogs_id INTEGER UNIQUE,
  subgenre_mix TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(subgenre_mix))
);

CREATE TABLE artist (
  id TEXT PRIMARY KEY,                         -- slug
  name TEXT NOT NULL, name_norm TEXT NOT NULL,
  country TEXT,
  discogs_id INTEGER UNIQUE, mbid TEXT UNIQUE, deezer_id INTEGER UNIQUE,
  dna TEXT CHECK (dna IS NULL OR json_valid(dna)),
  subgenre_mix TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(subgenre_mix)),
  house_release_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX artist_name_norm ON artist(name_norm);

CREATE TABLE artist_alias (
  artist_id TEXT NOT NULL REFERENCES artist(id) ON DELETE CASCADE,
  alias TEXT NOT NULL, alias_norm TEXT NOT NULL,
  PRIMARY KEY (artist_id, alias_norm)
);
CREATE INDEX artist_alias_norm ON artist_alias(alias_norm);

CREATE TABLE artist_style (                    -- raw Discogs aggregation, explains subgenre_mix
  artist_id TEXT NOT NULL REFERENCES artist(id) ON DELETE CASCADE,
  subgenre_id TEXT NOT NULL REFERENCES subgenre(id),
  release_count INTEGER NOT NULL, share REAL NOT NULL CHECK (share BETWEEN 0 AND 1),
  PRIMARY KEY (artist_id, subgenre_id)
);

CREATE TABLE track (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist_id TEXT REFERENCES artist(id),
  artist_display TEXT NOT NULL,                -- as credited ("A & B feat. C")
  label_id TEXT REFERENCES label(id),
  year INTEGER, isrc TEXT,
  deezer_id INTEGER UNIQUE,
  bpm REAL, preview_duration REAL, preview_checked_at TEXT,
  discogs_release_id INTEGER,
  dna TEXT CHECK (dna IS NULL OR json_valid(dna)),
  buy_url TEXT,
  status TEXT NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','approved','rejected'))
);
CREATE INDEX track_artist ON track(artist_id);

CREATE TABLE track_subgenre (
  track_id TEXT NOT NULL REFERENCES track(id) ON DELETE CASCADE,
  subgenre_id TEXT NOT NULL REFERENCES subgenre(id),
  confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  source TEXT NOT NULL CHECK (source IN ('discogs','curator','community','model')),
  PRIMARY KEY (track_id, subgenre_id, source)
);
CREATE INDEX track_subgenre_by_sub ON track_subgenre(subgenre_id, confidence);

CREATE TABLE comparison (
  id TEXT PRIMARY KEY,                         -- 'afro-house-vs-organic-house'
  subgenre_a TEXT NOT NULL REFERENCES subgenre(id),
  subgenre_b TEXT NOT NULL REFERENCES subgenre(id),
  track_a TEXT REFERENCES track(id), track_b TEXT REFERENCES track(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed'))
);

CREATE TABLE lineup_decode (                   -- Phase 2
  id TEXT PRIMARY KEY,
  public_slug TEXT NOT NULL UNIQUE,
  event_name TEXT, city TEXT, event_date TEXT, ticket_url TEXT,
  raw_input TEXT NOT NULL,
  dna TEXT NOT NULL CHECK (json_valid(dna)),
  subgenre_mix TEXT NOT NULL CHECK (json_valid(subgenre_mix)),
  indexable INTEGER NOT NULL DEFAULT 0,        -- noindex until enough content
  owner_id TEXT,                               -- Phase 3
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE lineup_decode_artist (
  decode_id TEXT NOT NULL REFERENCES lineup_decode(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,                   -- order in lineup (headliner weighting)
  input_name TEXT NOT NULL,
  artist_id TEXT REFERENCES artist(id),        -- NULL = unresolved
  match_confidence REAL,
  PRIMARY KEY (decode_id, position)
);
