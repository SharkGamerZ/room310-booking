-- Office dashboard (/tv): a read-only display that is paired once with a
-- "display code" and then keeps a long-lived display token.
--
-- display_settings  one row per setting. key 'code' holds the current display
--                   code (the admin sets or generates it; the admin page shows it).
-- display_tokens    one row per paired display. Only the SHA-256 of the token is
--                   stored. Changing or regenerating the code deletes every row,
--                   which signs all displays out at their next request.
-- display_attempts  one row per wrong code typed at /tv, to slow down guessing
--                   (the worker refuses after a handful in ten minutes).
-- Additive only: no existing table is touched.

CREATE TABLE IF NOT EXISTS display_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS display_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS display_attempts (
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_display_attempts_at ON display_attempts(at);
