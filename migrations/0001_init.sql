-- Room 310 booking: initial schema and fixed-seat people.

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  fixed_seat INTEGER CHECK (fixed_seat IS NULL OR (fixed_seat >= 1 AND fixed_seat <= 10)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  seat INTEGER NOT NULL CHECK (seat >= 1 AND seat <= 10),
  created_at TEXT NOT NULL,
  UNIQUE (date, seat),
  UNIQUE (person_id, date)
);

CREATE TABLE IF NOT EXISTS releases (
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (person_id, date)
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  person_id TEXT,
  action TEXT NOT NULL,
  seat INTEGER,
  date TEXT,
  detail TEXT
);

CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
CREATE INDEX IF NOT EXISTS idx_bookings_person ON bookings(person_id);
CREATE INDEX IF NOT EXISTS idx_devices_person ON devices(person_id);
CREATE INDEX IF NOT EXISTS idx_releases_date ON releases(date);
CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);
CREATE INDEX IF NOT EXISTS idx_events_person ON events(person_id);

INSERT OR IGNORE INTO people (id, name, name_key, fixed_seat, created_at) VALUES
  ('p-lorenzo', 'Lorenzo', 'lorenzo', 1, '2026-12-03T00:00:00.000Z'),
  ('p-francesco', 'Francesco', 'francesco', 4, '2026-12-03T00:00:00.000Z'),
  ('p-vladimiro', 'Vladimiro', 'vladimiro', 5, '2026-12-03T00:00:00.000Z'),
  ('p-taha', 'Taha', 'taha', 8, '2026-12-03T00:00:00.000Z');
