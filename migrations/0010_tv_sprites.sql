-- Baked sprites for the office screen (/tv2d): the look a person's site shows, drawn once in a browser that has
-- WebGL, as two PNG atlases (src/lib/tvbake, worker/tv-sprites.ts).
--
-- tv_sprites  one row per look hash (a hash of what the site draws: body, face, wear, tattoos, mug, and the bake
--             version). `slug` is the roster slug the look belongs to. seat_png and walk_png are the two atlases;
--             a row is usable once both are set, and a column is written once (first upload wins). `uploaded_by`
--             is the person id that created the row, `created_at` an ISO time: together they rate-limit uploads.
-- Additive only: no existing table is touched. The worker works without this table (the office screen then keeps
-- the repainted pre-rendered art), so the migration can be applied before or after the deploy.

CREATE TABLE IF NOT EXISTS tv_sprites (
  look_hash TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  seat_png BLOB,
  walk_png BLOB,
  created_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tv_sprites_by ON tv_sprites(uploaded_by, created_at);
