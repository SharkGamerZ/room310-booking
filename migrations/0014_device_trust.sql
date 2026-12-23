-- Which devices of a member are trusted, and how many new ones one network signed in lately (worker/device-notices.ts).
--
-- device_trust   one row per trusted device. Only a trusted device can confirm or sign out another one; booking and
--                reading never look here. A row counts only while person_id is still the person of the device, so a
--                merge ends it. No foreign key to devices: the row of a device that signed out marks that visit as
--                known. how: 'before' (older than the notices), 'first' (first device ever), 'device' or 'admin'.
-- device_signins sign-ins as an existing member in the last hour, for the limit per member and network. bucket is a
--                keyed hash of both together, never the address; rows are dropped after an hour.
-- Additive only: no existing table is changed, older code ignores both.

CREATE TABLE IF NOT EXISTS device_trust (
  device_id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  how TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_trust_person ON device_trust(person_id);

CREATE TABLE IF NOT EXISTS device_signins (
  device_id TEXT PRIMARY KEY,
  bucket TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_signins_bucket_at ON device_signins(bucket, at);

-- Devices without a notice were there before migration 0013, or are the first device of a new character.
INSERT OR IGNORE INTO device_trust (device_id, person_id, at, how)
  SELECT d.id, d.person_id, d.created_at, 'before' FROM devices d
  WHERE NOT EXISTS (SELECT 1 FROM device_notices n WHERE n.device_id = d.id);

-- Sign-ins one of those has already answered with "That was me".
INSERT OR IGNORE INTO device_trust (device_id, person_id, at, how)
  SELECT n.device_id, n.person_id, n.at, 'device'
  FROM device_notices n
  JOIN device_notice_seen s ON s.notice_id = n.id
  JOIN devices o ON o.id = s.device_id AND o.person_id = n.person_id
  JOIN device_trust t ON t.device_id = o.id AND t.how = 'before'
  WHERE n.removed_at IS NULL AND o.created_at < n.at;

-- The first device a member ever had, when it signed in after 0013.
INSERT OR IGNORE INTO device_trust (device_id, person_id, at, how)
  SELECT n.device_id, n.person_id, n.at, 'first' FROM device_notices n
  WHERE n.removed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM device_notices x WHERE x.person_id = n.person_id AND x.device_id <> n.device_id AND x.at <= n.at)
    AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.person_id = n.person_id AND d.id <> n.device_id AND d.created_at <= n.at)
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.person_id = n.person_id AND e.action IN ('join', 'link') AND e.at < n.at);
