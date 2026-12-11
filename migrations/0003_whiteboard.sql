-- Shared whiteboard: one drawing for the whole room, with a short history.
--
-- Every save inserts a row; the newest row is the board everyone sees (no row
-- yet = nobody has drawn, the room keeps its painted board). The image is
-- stored as base64 text (PNG or WebP, at most 256 KB before encoding) and the
-- worker keeps only the latest 20 rows. `restored_from` is set when the admin
-- copies an older save back to the top.

CREATE TABLE IF NOT EXISTS whiteboard_saves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  saved_at TEXT NOT NULL,
  mime TEXT NOT NULL CHECK (mime IN ('image/png', 'image/webp')),
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  image_base64 TEXT NOT NULL,
  restored_from INTEGER
);
