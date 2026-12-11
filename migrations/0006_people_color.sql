-- "Choose your fighter" sign-in: personal colour and the default-look marker.
-- Additive: two new nullable columns on people, no table is rebuilt.
--
-- people.color: the person's own colour, a slot 0..10 of the 11-hue palette in
--   src/lib/people-colors.ts (--pc0 .. --pc10 in app.css). NULL means the automatic
--   colour (the roster slot or the name hash), so nothing changes for anybody until
--   they pick one. Two people may share a slot.
--
-- people.default_look: marker for a character made with "Add character" before the
--   character editor can give them a real look. 'berlusconi' = the cartoon default
--   (dark suit, white shirt, tie, swept-back hair, big smile). NULL for everybody
--   else. The client shows a fallback portrait for a marked person who has no
--   saved look; the marker is ignored as soon as a look exists.

ALTER TABLE people ADD COLUMN color INTEGER CHECK (color IS NULL OR (color >= 0 AND color <= 10));

ALTER TABLE people ADD COLUMN default_look TEXT CHECK (default_look IS NULL OR default_look IN ('berlusconi'));
