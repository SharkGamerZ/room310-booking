-- Room 310 booking: a full history log.
--
-- Additive only: old rows stay valid (the new columns are NULL on them). The reader (worker/history.ts)
-- fills the gaps for old rows: actor from action and person, name from the people table.
--
--   actor        who did it: a person id, 'admin' or 'system'. NULL on rows from before this migration.
--   person_name  name of the subject at the time (a removed or merged person stays readable).
--   booking_id   the booking row an event is about (a booking id is never reused).
--   device       coarse device hint from the User-Agent, for example 'iPhone, Safari'. No address, no id.
--   quiet        1 for rows that are history only and change nothing the room shows (display pairing,
--                sign-out): they stay out of the live version counter /api/version (MAX rowid of the
--                rows with quiet = 0), so a TV pairing does not make every open page reload.
--
-- events.person_id has no foreign key on purpose: removing or merging a person must never touch the
-- log. The trigger below makes "never delete events" a rule of the database, not just of the code.
-- (To clear the log by hand on purpose: DROP TRIGGER events_no_delete; delete; recreate it.)

ALTER TABLE events ADD COLUMN actor TEXT;
ALTER TABLE events ADD COLUMN person_name TEXT;
ALTER TABLE events ADD COLUMN booking_id TEXT;
ALTER TABLE events ADD COLUMN device TEXT;
ALTER TABLE events ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;

-- 0003 dropped the two old indexes ("nothing reads events"); the history view reads them now.
CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);
CREATE INDEX IF NOT EXISTS idx_events_person_at ON events(person_id, at);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
CREATE INDEX IF NOT EXISTS idx_events_action ON events(action, at);
-- The live version is the newest quiet = 0 row: an index seek, not a scan of the log.
CREATE INDEX IF NOT EXISTS idx_events_quiet ON events(quiet);

CREATE TRIGGER IF NOT EXISTS events_no_delete
BEFORE DELETE ON events
BEGIN
  SELECT RAISE(ABORT, 'events are an append-only log');
END;
