-- Admin sessions kept on the server, and the networks that already gave a right code.
--
-- admin_sessions  one row per admin sign-in. session_hash is a SHA-256 over the random cookie token and the admin
--                 code (worker/admin-session.ts): the token is never stored, and changing the code ends every
--                 session. A session is over at expires_at, or when its row is gone (Lock, or Lock everywhere).
-- auth_trusted    networks that gave a right code (office, admin or display) lately. They keep their own limit but
--                 skip the shared one (worker/attempt-limit.ts), so guessing from elsewhere does not stop them.
--                 address_key is a keyed hash of the address, never the address and never a person; rows are
--                 dropped after 30 days.
-- Additive only: no existing table is changed (one more index on auth_attempts). Older code ignores all of it.

CREATE TABLE IF NOT EXISTS admin_sessions (
  session_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS auth_trusted (
  address_key TEXT PRIMARY KEY,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_scope_at ON auth_attempts(scope, at);
