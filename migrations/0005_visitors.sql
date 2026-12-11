-- Visitors: De Sensi and Pontarelli are not office members. They never book
-- seats; the 3D room shows them now and then as an easter egg. Everything that
-- lists people, counts them or books a seat leaves visitors out
-- (people.visitor = 1). Additive: one new column, no table is rebuilt.
--
-- name_key is the lower-cased name (see nameKey in worker/rules.ts). "desensi"
-- is accepted too, like in src/lib/people-colors.ts.

ALTER TABLE people ADD COLUMN visitor INTEGER NOT NULL DEFAULT 0 CHECK (visitor IN (0, 1));

UPDATE people SET visitor = 1 WHERE name_key IN ('de sensi', 'desensi', 'pontarelli');

-- Demo bookings and away hours that the demo seed gave them earlier.
DELETE FROM bookings WHERE demo = 1 AND person_id IN (SELECT id FROM people WHERE visitor = 1);
DELETE FROM releases WHERE demo = 1 AND person_id IN (SELECT id FROM people WHERE visitor = 1);
