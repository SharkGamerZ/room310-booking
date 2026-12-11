-- Closed days (holidays and office closures).
--
-- Italian national holidays and the Rome patron day are computed in code for
-- any year (worker/holidays.ts), they are NOT stored here. This table holds:
--   source 'admin'  the office is closed that day (label shown to everyone)
--   source 'open'   override: a built-in holiday is hidden, the office is open
--   source 'national' reserved: a stored copy of a built-in holiday
-- Additive only: no existing table is touched.

CREATE TABLE IF NOT EXISTS closed_days (
  date TEXT PRIMARY KEY,
  label TEXT,
  source TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('national', 'admin', 'open'))
);

-- Christmas closure. 25 and 26 December are national holidays (in code).
-- 28, 29 and 30 December stay open.
INSERT OR IGNORE INTO closed_days (date, label, source) VALUES
  ('2026-12-07', 'Office closed', 'admin'),
  ('2026-12-24', 'Christmas closure', 'admin'),
  ('2026-12-27', 'Christmas closure', 'admin'),
  ('2026-12-31', 'New Year''s Eve closure', 'admin'),
  ('2027-06-28', 'Bridge before Saints Peter and Paul', 'admin');
