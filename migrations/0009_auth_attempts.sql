-- Wrong office codes and wrong admin codes, to slow down guessing.
--
-- auth_attempts  one row per wrong code. scope is 'join' (office code: /api/join and /api/characters)
--                or 'admin' (/api/admin/login). ip_hash is the SHA-256 of the caller's address (an IPv6
--                address is cut to its /64), never the address itself. The worker refuses with 429 once an
--                address has 10 rows of one scope in the last ten minutes. Successes are never counted.
-- Additive only: no existing table is touched. The worker works without this table (it skips the limit),
-- so the migration can be applied before or after the deploy.

CREATE TABLE IF NOT EXISTS auth_attempts (
  scope TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_lookup ON auth_attempts(scope, ip_hash, at);
