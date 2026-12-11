-- Local screenshot data for the office display (/tv): a believable Thursday and Friday.
-- Run: npx wrangler d1 migrations apply room310 --local
--      npx wrangler d1 execute room310 --local --file=scripts/tv/seed.sql
-- Fixed seats (migrations): 1 Lorenzo, 4 Francesco, 5 Vladimiro, 10 Taha.
INSERT OR IGNORE INTO people (id, name, name_key, fixed_seat, created_at, visitor) VALUES
  ('p-andrea', 'Andrea', 'andrea', NULL, '2026-12-01T00:00:00.000Z', 0),
  ('p-marco', 'Marco', 'marco', NULL, '2026-12-01T00:00:00.000Z', 0),
  ('p-matteo', 'Matteo', 'matteo', NULL, '2026-12-01T00:00:00.000Z', 0),
  ('p-elia', 'Elia', 'elia', NULL, '2026-12-01T00:00:00.000Z', 0),
  ('p-chiara', 'Chiara', 'chiara', NULL, '2026-12-01T00:00:00.000Z', 0),
  ('p-saverio', 'Saverio', 'saverio', NULL, '2026-12-01T00:00:00.000Z', 0);

DELETE FROM bookings WHERE id LIKE 'tv-%';
INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at) VALUES
  ('tv-a1', 'p-andrea', '2026-12-10', 2, 9, 17, 0, NULL, 'x'),
  ('tv-m1', 'p-marco', '2026-12-10', 3, 8, 18, 0, NULL, 'x'),
  ('tv-t1', 'p-matteo', '2026-12-10', 6, 7, 13, 0, NULL, 'x'),
  ('tv-e1', 'p-elia', '2026-12-10', 7, 12, 19, 0, NULL, 'x'),
  ('tv-c1', 'p-chiara', '2026-12-10', 8, 10, 16, 0, NULL, 'x'),
  ('tv-s1', 'p-saverio', '2026-12-10', 9, 14, 18, 0, NULL, 'x'),
  ('tv-a2', 'p-andrea', '2026-12-11', 2, 9, 15, 0, NULL, 'x'),
  ('tv-m2', 'p-marco', '2026-12-11', 3, 10, 17, 0, NULL, 'x'),
  ('tv-t2', 'p-matteo', '2026-12-11', 6, 8, 18, 0, NULL, 'x'),
  ('tv-c2', 'p-chiara', '2026-12-11', 8, 9, 13, 0, NULL, 'x'),
  ('tv-e2', 'p-elia', '2026-12-14', 7, 9, 17, 0, NULL, 'x'),
  ('tv-m3', 'p-marco', '2026-12-14', 3, 9, 18, 0, NULL, 'x');
