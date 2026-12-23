# Office display (/tv)

A read-only dashboard for the old 4:3 monitor. Two clients: the web page below (Orange Pi 5+, Chromium kiosk) and the
minimal native client for a Raspberry Pi 3 without desktop (see "Raspberry Pi 3 client" at the end).
Designed for 1024x768 and 1280x1024. It shows the Habbo room with today's bookings, a big
clock, who is in now, the next arrivals and leaves, and the free seat count. From 19:00 to
07:00, on weekends and on closed days it shows a dim night screen with the next open day.

## Set up

1. Open the admin page, section "Office display". Press "Generate new code" (or type your own,
   6-32 letters and digits). Pressing it again revokes every paired display.
2. On the Pi, open `https://<host>/tv` and type the code once. The page stores a read-only
   cookie (`room310_display`, about 400 days). The cookie only reads the current day and week,
   the live version counter and the whiteboard drawing that is on the wall now. It cannot book anything and it is useless on the admin API.
3. "Turn off" in the admin page removes the code and every paired display.

Wrong codes are rate limited: 8 failures in 10 minutes answer 429.

Migration: `migrations/0007_display_code.sql` (`npx wrangler d1 migrations apply room310 --remote`).

## Behaviour

- Time follows Europe/Rome. The clock syncs to the server clock on every data fetch.
- Bookings refresh within about 10 s by day (60 s at night) through `/api/version`, plus a full
  refresh every 5 minutes.
- Easter eggs (`src/tv/easter-eggs.ts`): De Sensi and Pontarelli walk in through the door 2-3 times
  a day each, on a schedule seeded from the date (08:15-17:30). Add an entry to `EASTER_EGGS` for
  more visitors (the person needs `visitor=1` in the people table).
- Performance: pixel ratio 1, low quality tier, 30 fps cap (the room idles at a few fps when
  nothing moves). The room is unmounted at night. A lost WebGL context remounts the room, and
  three losses in a minute switch to the 2D floor plan. The page reloads itself once a day around
  04:00 Rome time.

## Test parameters

| Parameter | Effect |
|---|---|
| `?at=2026-12-10T11:00` | Pin the clock (Rome wall time) |
| `?visit=desensi` or `?visit=pontarelli:6` | Start a visit now, optionally at seat 6 |
| `?fallback=1` | Force the 2D floor plan |
| `?lite=1` | Draw people on the room grid only (cheaper on a weak GPU) |

## Chromium kiosk command line (Orange Pi 5+)

```
chromium --kiosk --noerrdialogs --disable-infobars --no-first-run --disable-session-crashed-bubble --disable-pinch --overscroll-history-navigation=0 --autoplay-policy=no-user-gesture-required --ignore-gpu-blocklist --enable-gpu-rasterization --enable-zero-copy --use-gl=angle --use-angle=gles --disable-features=Translate,TranslateUI --check-for-update-interval=31536000 --user-data-dir=$HOME/.config/room310-tv https://room310-booking.room310.workers.dev/tv
```

If the GPU is slow, append `?lite=1` to the URL. If WebGL fails entirely the page falls back to
the 2D plan by itself.

## Screenshots

`npm run build`, apply local migrations, load `scripts/tv/seed.sql`, start `wrangler dev`, then
`TV_BASE=http://127.0.0.1:8791 node scripts/tv/capture.mjs`. Output goes to `design-shots/tv/`.

## Monitor off at night and on weekends

The page already shows a dim night screen; this switches the monitor itself off. On the Orange Pi, as the desktop
user, run `crontab -e` and add the two lines that match the session type (`echo $XDG_SESSION_TYPE`).

X11:

    0 7  * * 1-5  DISPLAY=:0 xset dpms force on; DISPLAY=:0 xset s off -dpms
    0 19 * * 1-5  DISPLAY=:0 xset +dpms; DISPLAY=:0 xset dpms force off

Wayland (wlroots compositor; find the output name with `wlr-randr`, e.g. HDMI-A-1):

    0 7  * * 1-5  WAYLAND_DISPLAY=wayland-1 XDG_RUNTIME_DIR=/run/user/1000 wlr-randr --output HDMI-A-1 --on
    0 19 * * 1-5  WAYLAND_DISPLAY=wayland-1 XDG_RUNTIME_DIR=/run/user/1000 wlr-randr --output HDMI-A-1 --off

The monitor stays off from Friday 19:00 to Monday 07:00. Office closed days still show the night screen.

## Raspberry Pi 3 client (no desktop, no WebGL)

`tv-pi/` is a Python 3 + pygame program that draws the same screen straight to the console (SDL2 kmsdrm), with a
pre-rendered room instead of three.js. It runs on the Pi 3 B with Rocky Linux 9 (Raspberry Pi OS Lite also works).
Full notes (install options, SELinux, monitor power, first start on the hardware): `tv-pi/README.md`.

**Install once, on the Pi** (the owner never copies a folder):

    curl -fsSL https://room310-booking.room310.workers.dev/tv-pi/install.sh | sudo sh

Then press "Generate new code" in the admin page, run `sudo room310-tv pair`, type the code, and run
`sudo systemctl enable --now room310-tv`. `sh -s -- --dry-run` after the pipe prints what would be done and changes nothing.

**Updates arrive by themselves.** Every `npm run build` publishes the client (`dist/tv-pi/install.sh`, `dist/tv-pi/client/`:
`manifest.json` with a version and sha256 per file, `manifest.sha256` for the installer, the files) through
`scripts/tv-pi/build-client.mjs`, called from `vite.config.ts` before `version.json` is hashed. Nothing is written to the
working tree, so the deploy script's clean-tree check still holds. The output is deterministic: a deploy that does not touch
`tv-pi/` keeps the same client version and the Pi does nothing. The Pi checks `/tv-pi/client/manifest.json` (with `If-None-Match`)
at start and once a day between 03:00 and 07:00 Rome time, downloads only changed files, checks every sha256, switches
`/opt/room310-tv/app/current` atomically and restarts (systemd). A deploy therefore reaches the Pi within about 24 hours, or at once
after `sudo systemctl restart room310-tv`. A release that fails to start 3 times in a row is rolled back to the previous one by
`ctl.py`. Changing `tv-pi/requirements.txt` (the pinned, hash-checked pygame-ce wheel) makes the Pi build a new Python
environment before it switches.

**Which version runs:** `room310-tv version` (shows the current and the previous release and any trial in progress).
**Roll back by hand:** `sudo room310-tv rollback`, then `sudo systemctl restart room310-tv`.

Parts:

- `scripts/tv-pi/build-art.mjs` (`npm run tv-pi:art`): renders the room once from one isometric camera in headless
  Thorium and packs palette PNGs into `public/tv-pi/` (backgrounds per hour, seated sprites per person and seat, walking
  frames of De Sensi and Pontarelli, December tree patch, occlusion map, `layout.json`, `manifest.json` with sha256).
  The Pi downloads the manifest at start and once a day and fetches only changed files (separate from the program update).
- `GET /api/tv/pi` (`worker/tv-pi.ts`): compact JSON for the Pi, same display cookie as `/tv`, no extra data model:
  Rome date and seconds, phase, next open day and today's seat stretches with a sprite key: the pre-rendered look closest
  to the look the site shows for that person (`guest` only for guests and names with no look at all). When the person's
  look has colours the art lacks, the stretch also has a `skin` id and the payload a `skins` map of colour pairs
  (`worker/tv-skin.ts`). `/tv2d` repaints the two atlases of that pre-rendered look with the pairs once per skin
  (`src/tv2d/skin.ts`, `skin-book.ts`), so a changed look shows within one poll (15 s) without a reload. Colours of the
  parts both looks share are exact; a part the art does not have (another hair style, a hat) is not drawn. The Pi
  console client ignores `skin` and draws the pre-rendered art as it is.
- **Baked sprites (exactly the look the site shows).** A repaint cannot add parts the art lacks (a crop top, a bob, cat
  ears, a backpack). So a browser WITH WebGL draws the person once and uploads the picture; `/tv2d` then shows it.
  - `src/lib/tvbake/stage.ts` is the render of `npm run tv-pi:art` (the room at the fixed view, one still at a time),
    shared by `scripts/tv-pi/render.ts` and the website. `bake.ts` draws one look: the person seated on each of the 10
    seats and a walker in 8 headings x 4 poses, cut out of the empty room (`cut.ts`, a port of `pack_art.py`).
    The result is two RGBA PNG atlases with a fixed layout (`geometry.ts`; `geometry.data.ts` is generated from
    `public/tv-pi/layout.json` by `node scripts/tv-pi/bake-geometry.mjs`, a test fails when it is stale).
  - The key is `bakeHash(look)`: a hash of what the site draws (body, face, wear, tattoos, mug) and `BAKE_VERSION`.
    Bump `BAKE_VERSION` when the room art or the camera changes: every sprite is then drawn again.
  - Worker (`worker/tv-sprites.ts`, migration `0010_tv_sprites.sql`): `GET /api/tv/sprites/missing` lists the current looks
    without a complete sprite (empty unless signed in), `GET /api/tv/sprite/<hash>/seat|walk` serves a PNG (public, cached
    a year), `PUT` stores one. A PUT needs a signed-in person (the device cookie), a real 8-bit RGBA PNG of exactly the
    atlas size (at most 600 KB seat, 300 KB walk, pixel data inflated and measured), and a hash that a look has right now
    (the defaults with the saved looks laid over them, minus the looks the pre-rendered art already is). The first upload
    of an atlas wins; a person may start 12 new rows an hour; rows of looks nobody wears are dropped after 30 days.
  - When it runs: the room page, 6 s after it is drawn and when the browser is idle (at most every 10 minutes per browser,
    not on a metered connection), asks `missing` and bakes up to 2 looks per visit; and right after someone saves their own
    look in the editor. Each bake is about 45 renders (10 seats + 32 walker frames + the empty room) of a hidden canvas at
    1292 x 1120: a few seconds on a GPU. The code is a lazy chunk (`tvbake/run`); the main chunk only holds `schedule.ts`.
  - `/api/tv/pi` gives a stretch `bake` (the hash) once both atlases are stored. `/tv2d` (`src/tv2d/bake-book.ts`) downloads
    them (cached by hash), registers a person and a walker for the hash and draws them in place of the repaint. The order is:
    baked sprite, else the repaint (`skin`), else the pre-rendered look, else the guest. A new sprite shows within the 15 s
    poll, no reload. A baked person is drawn still (no idle breathing, head turns or live monitor frames).
  - `scripts/tv-pi/build-art.mjs` renders the people by their roster name (`francesco` is drawn as "Francesco").
- Visitors use the same seeded schedule as `src/tv/easter-eggs.ts`, ported to `tv-pi/tvpi/eggs.py`. Parity is tested
  (`tests/tv-pi-parity.test.ts` against `tv-pi/tests/golden-visits.json`; regenerate with `npm run tv-pi:golden` after
  changing the TypeScript schedule).
- `npm run tv-pi:test` runs the Python tests (self-update, installer into a scratch folder, drawing with the SDL dummy driver);
  `tests/tv-pi-client.test.ts` covers the build script.
