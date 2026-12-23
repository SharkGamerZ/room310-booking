-- "A new device signed in as you": one row per sign-in as an existing member, told to the devices that were there first.
--
-- device_notices      written in the same batch as the new row in `devices` (worker/device-notices.ts). device_id is that
--                     row's id, without a foreign key: the notice has to outlive a device that signs out again.
--                     hint is the coarse label of the history log ("iPhone, Safari"), never an address. removed_at is
--                     set when an older device answered "that wasn't me". Rows are dropped after 400 days.
-- device_notice_seen  which device has already answered "that was me": each older device is told once.
-- Additive only: no existing table is changed, older code ignores both.

CREATE TABLE IF NOT EXISTS device_notices (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  at TEXT NOT NULL,
  hint TEXT,
  removed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_device_notices_person_at ON device_notices(person_id, at);

CREATE TABLE IF NOT EXISTS device_notice_seen (
  notice_id TEXT NOT NULL REFERENCES device_notices(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  PRIMARY KEY (notice_id, device_id)
);
