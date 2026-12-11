-- Phase 2: hour ranges, guest seats, Taha's fixed seat moves from 8 to 10.
--
-- Existing rows stay: every old booking and every old away day becomes 08-20.
-- SQLite cannot drop the old UNIQUE(date, seat) / UNIQUE(person_id, date)
-- constraints, so bookings and releases are rebuilt with copy.

CREATE TABLE bookings_new (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  seat INTEGER NOT NULL CHECK (seat >= 1 AND seat <= 10),
  start_hour INTEGER NOT NULL CHECK (start_hour >= 8 AND start_hour < 20),
  end_hour INTEGER NOT NULL CHECK (end_hour > start_hour AND end_hour <= 20),
  is_guest INTEGER NOT NULL DEFAULT 0 CHECK (is_guest IN (0, 1)),
  guest_name TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO bookings_new (
  id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at
)
SELECT id, person_id, date, seat, 8, 20, 0, NULL, created_at
FROM bookings;

DROP TABLE bookings;
ALTER TABLE bookings_new RENAME TO bookings;

CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
CREATE INDEX IF NOT EXISTS idx_bookings_person ON bookings(person_id);
CREATE INDEX IF NOT EXISTS idx_bookings_seat_date ON bookings(date, seat, start_hour);

CREATE TABLE releases_new (
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  hour INTEGER NOT NULL CHECK (hour >= 8 AND hour < 20),
  created_at TEXT NOT NULL,
  PRIMARY KEY (person_id, date, hour)
);

WITH RECURSIVE hours(hour) AS (
  SELECT 8
  UNION ALL
  SELECT hour + 1 FROM hours WHERE hour + 1 < 20
)
INSERT INTO releases_new (person_id, date, hour, created_at)
SELECT releases.person_id, releases.date, hours.hour, releases.created_at
FROM releases
CROSS JOIN hours;

DROP TABLE releases;
ALTER TABLE releases_new RENAME TO releases;

CREATE INDEX IF NOT EXISTS idx_releases_date ON releases(date);

ALTER TABLE events ADD COLUMN start_hour INTEGER;
ALTER TABLE events ADD COLUMN end_hour INTEGER;
ALTER TABLE events ADD COLUMN guest TEXT;

UPDATE people SET fixed_seat = 10 WHERE name_key = 'taha';
