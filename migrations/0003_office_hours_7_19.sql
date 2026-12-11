-- Office hours become 07:00-19:00 (12 slots, the last one is 18-19).
--
-- The CHECK constraints of bookings and releases (08-20) cannot be changed in
-- place in SQLite, so these two LEAF tables are rebuilt with copy, the same
-- way 0002 did. Nothing references bookings or releases, so dropping them can
-- not cascade anywhere. people and devices are NOT touched (rebuilding people
-- would cascade-delete devices, bookings and releases).
--
-- Existing data:
--   bookings  end_hour > 19 is clipped to 19; a booking that starts at 19 or
--             later would become empty and is dropped. All other rows are
--             copied unchanged.
--   releases  the 19-20 slot (hour 19) no longer exists and is dropped. All
--             other rows are copied unchanged.
-- New column demo (0 = real, 1 = created by the admin demo seed). Existing
-- rows get 0, so the demo "clear" button can never touch them.
--
-- Indexes: drops the ones nothing reads (events) or that are a prefix of
-- another (bookings.date) and adds (person_id, date) for the own-booking
-- checks and people.fixed_seat for the fixed-seat checks.

PRAGMA defer_foreign_keys = true;

DROP TABLE IF EXISTS bookings_v3;
CREATE TABLE bookings_v3 (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  seat INTEGER NOT NULL CHECK (seat >= 1 AND seat <= 10),
  start_hour INTEGER NOT NULL CHECK (start_hour >= 7 AND start_hour < 19),
  end_hour INTEGER NOT NULL CHECK (end_hour > start_hour AND end_hour <= 19),
  is_guest INTEGER NOT NULL DEFAULT 0 CHECK (is_guest IN (0, 1)),
  guest_name TEXT,
  created_at TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1))
);

INSERT INTO bookings_v3 (
  id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name,
  created_at, demo
)
SELECT
  id, person_id, date, seat, start_hour,
  CASE WHEN end_hour > 19 THEN 19 ELSE end_hour END,
  is_guest, guest_name, created_at, 0
FROM bookings
WHERE start_hour >= 7 AND start_hour < 19;

DROP TABLE bookings;
ALTER TABLE bookings_v3 RENAME TO bookings;

CREATE INDEX IF NOT EXISTS idx_bookings_seat_date ON bookings(date, seat, start_hour);
CREATE INDEX IF NOT EXISTS idx_bookings_person_date ON bookings(person_id, date);

DROP TABLE IF EXISTS releases_v3;
CREATE TABLE releases_v3 (
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  hour INTEGER NOT NULL CHECK (hour >= 7 AND hour < 19),
  created_at TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1)),
  PRIMARY KEY (person_id, date, hour)
);

INSERT INTO releases_v3 (person_id, date, hour, created_at, demo)
SELECT person_id, date, hour, created_at, 0
FROM releases
WHERE hour >= 7 AND hour < 19;

DROP TABLE releases;
ALTER TABLE releases_v3 RENAME TO releases;

CREATE INDEX IF NOT EXISTS idx_releases_date ON releases(date);

DROP INDEX IF EXISTS idx_bookings_date;
DROP INDEX IF EXISTS idx_bookings_person;
DROP INDEX IF EXISTS idx_events_at;
DROP INDEX IF EXISTS idx_events_person;

CREATE INDEX IF NOT EXISTS idx_people_fixed_seat ON people(fixed_seat);
