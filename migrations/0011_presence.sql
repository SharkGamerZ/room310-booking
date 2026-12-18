-- Office presence (opt-in): enrolled laptops seen on the office cable network by the Orange Pi (docs/presence.md).
--
-- presence_devices   one row per enrolled laptop. mac_hmac is HMAC-SHA256 of the normalised cable MAC under a key
--                    derived from the worker secret PRESENCE_SECRET: the MAC itself is never stored. `tail` is the
--                    last two bytes ("..:ee:ff") for the person's own list, `label` a name the person chose.
-- presence_days      per person and Rome calendar day: first_seen and last_seen (ISO UTC). No minute-by-minute trail.
-- presence_enroll_codes  a short code a signed-in person starts, valid ten minutes, used once by the Pi.
-- presence_pairings  a Pi asking for access (code shown in the Pi log, approved by the admin). The token is never
--                    stored: it is derived from PRESENCE_SECRET and the pairing id when it is handed over.
-- presence_tokens    approved Pi tokens, as SHA-256 only; revoked_at set when the admin revokes one.
-- presence_status    the last report of each token (diagnostics line in the admin page).
-- presence_limits    one row per rate-limited request (scope + hashed key + time), pruned after ten minutes.
--
-- Additive only: no existing table is touched. The worker answers 503 on the presence endpoints without
-- PRESENCE_SECRET or without these tables, and everything else works as before, so this migration can be applied
-- before or after the deploy.

CREATE TABLE IF NOT EXISTS presence_devices (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  mac_hmac TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  tail TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_presence_devices_person ON presence_devices(person_id);

CREATE TABLE IF NOT EXISTS presence_days (
  person_id TEXT NOT NULL,
  date TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  PRIMARY KEY (person_id, date)
);

CREATE INDEX IF NOT EXISTS idx_presence_days_date ON presence_days(date);

CREATE TABLE IF NOT EXISTS presence_enroll_codes (
  code TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_presence_codes_person ON presence_enroll_codes(person_id);

CREATE TABLE IF NOT EXISTS presence_pairings (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  device_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  -- pending | approved | collected | rejected
  status TEXT NOT NULL DEFAULT 'pending',
  token_id TEXT
);

CREATE TABLE IF NOT EXISTS presence_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS presence_status (
  token_id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  iface_name TEXT NOT NULL,
  iface_cidr TEXT NOT NULL,
  iface_mac TEXT NOT NULL,
  neighbours INTEGER NOT NULL,
  matched INTEGER NOT NULL,
  version TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS presence_limits (
  scope TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_presence_limits_lookup ON presence_limits(scope, key_hash, at);
