-- 0002_track_flag: "Wrong subgenre?" flags from the daily game and practice (G-01, D65).
-- One row per flag. Nothing identifying is stored: no IP, no user agent, no id.
-- `suggested` is a subgenre slug, or 'other' for "not sure, just not <labelled>".

CREATE TABLE track_flag (
  id INTEGER PRIMARY KEY,
  track_id TEXT NOT NULL,
  labelled TEXT NOT NULL,
  suggested TEXT NOT NULL,
  source TEXT NOT NULL,                        -- 'daily' | 'practice'
  game_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT                             -- set by "Mark handled" in /admin/flags
);
CREATE INDEX track_flag_open ON track_flag(resolved_at, track_id);
