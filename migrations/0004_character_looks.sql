-- Character customization: saved looks that override the repo default of a person.
--
-- character_looks: one row per roster slug (not per person id, so a look survives a
--   person signing in again). `rev` counts the saves of that slug, starting at 1; the
--   client sends it back as `If-Match` so two devices cannot overwrite each other.
--   `base_hash` is the hash of the repo default at save time, used to tell a person
--   when the default changed under their override.
-- character_look_history: every save and every reset, so the admin can restore. Its
--   id is the one global counter the API uses as the `looksRev` / ETag of GET /api/looks.
--   A reset row holds the look that was removed. `saved_by` is 'person:<id>', 'admin',
--   or the same with ':reset' on the end.
--   The worker keeps the newest 10 rows per slug, plus anything younger than one hour
--   (the rate limit of 30 saves per hour is counted from these rows).

CREATE TABLE IF NOT EXISTS character_looks (
  slug TEXT PRIMARY KEY,
  look_json TEXT NOT NULL CHECK (length(look_json) <= 4096),
  schema_version INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  base_hash TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS character_look_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  look_json TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  saved_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_look_history_slug ON character_look_history(slug, id);
CREATE INDEX IF NOT EXISTS idx_look_history_by ON character_look_history(saved_by, saved_at);
