# Room 310 display for the Raspberry Pi 3 (no desktop, no browser)

A small Python 3 program that draws the office display straight to the console of a Raspberry Pi with no desktop
(Rocky Linux 9 on the Pi 3 B; Raspberry Pi OS Lite works too).
It replaces the `/tv` web page on the Pi 3 Model B (1 GB RAM, no WebGL). Same data, same look, but the
room is a set of pictures prepared on a PC instead of a live 3D scene.

Install once with one line, then the Pi updates itself from the site. Nobody copies a folder.

Status: written and tested on a laptop (SDL dummy driver, fake server, piped install into a scratch folder).
**Not yet run on a real Pi.** The kmsdrm start-up, SELinux and the monitor on/off method need a first check on the
hardware (see "First start").


## Shortest install

Generate a display code on the admin page ("Office display"), then on the Pi:

    curl -sL https://room310-booking.room310.workers.dev/pi | sudo sh -s CODE

with CODE replaced by the display code. It installs, pairs and starts the display in one go.

## What is on the screen

- The Habbo room as a picture, as large as the monitor allows (about 95 % of the height at 1024x768), on a deep red
  wallpaper, with the people who have a booking at their seats (name chips).
  Unknown people, guests and people with a saved character look get the neutral guest figure.
  De Sensi and Pontarelli walk in on the same seeded schedule as `src/tv/easter-eggs.ts`.
- Two panels only, over the empty corners (never over people or desks): the clock and date (Rome time) at the top right,
  and the "Who is in today" table (people down, hours across, the current hour marked) at the bottom left, with the free
  seat count in its title bar.
- Before opening time, after closing time, on weekends and on closed days the monitor stays on. The room is dimmed (night
  or day light of the hour), nobody sits in it, the clock panel has a note ("Closed for today", "Weekend", the name of the
  holiday) and the table shows the next working day ("Monday 14") with its bookings. The server sends them as
  `nextRoster` in `/api/tv/pi`.
- Network down: the last data stays on screen with a small "offline" mark.

Designed for 1024x768; 1280x1024 and 1920x1080 work too (everything scales; at 1920x1080 the art is drawn 1:1).

The art is rendered at twice the old resolution (`TV_ART_SCALE`, default 2, in `scripts/tv-pi/build-art.mjs`): about 1.9 MB
to download (40 files), and finer detail at every size.

### Life in the room

Everything moves with pre-rendered pictures; there is no 3D on the Pi. `python3 -m tvpi run --no-anim` keeps the room still
(visitors still walk); `--fps` draws the frame rate and memory in the corner and logs them every 10 s;
`--profile 60` runs a measured minute and prints frames/s, pixels pushed, CPU seconds and RSS.

- People at their desks: breathing, typing hands, a glance to the left or right. The art holds a few body and monitor patches per
  person and seat (`idle-*` layers, rendered by `repose` in `scripts/tv-pi/render.ts`). Each person has their own seeded rhythm
  (`anim.IdleTrack`), so nobody moves in step. The monitors on seats 6-10 scroll (6 frames, one every 0.5 s).
- A booking that starts: the person walks in from the door and sits. One that ends: they get up and leave. Walks of the same moment
  start 1.8 s apart, at most 4 walk at once (the rest appear or vanish), and the first look after a start never animates.
- Daylight: the two nearest hour pictures are blended once a minute, so the light slides instead of jumping on the hour.
- December: snow past the window and twinkling tree lights, the same formulas as `src/lib/room3d/life.ts`
  (`tests/tv-pi-parity.test.ts` compares them with `tv-pi/tests/golden-life.json`).
- Nights, weekends, closed days: no people, only the lit tree, the snow and the clock.
- Budget: the idle loops (breathing, typing, glances, monitors) and the snow/tree lights repaint at most 6 times a
  second, walkers at most 12; nothing runs between frames. Only the merged rectangles that changed are redrawn and
  pushed (`pygame.display.update(rects)`); the whole screen is pushed only on the once-a-minute light crossfade and
  when the layout or the data changes. A room where nothing changed pushes no frame at all.

## How it stays light

- Nothing runs between events: it sleeps on a queue until the next real change. It redraws once a minute (the clock
  and the daylight crossfade), when the data changes, and for the small animations: idle loops and the snow/tree
  lights at most 6 times a second, walkers at most 12. A frame with no change is not drawn and not pushed.
- Only the merged dirty rectangles are redrawn and sent with `pygame.display.update(rects)`. The whole 1280x1024
  frame is pushed only on the minute crossfade and on a layout/data change. The client uses an ordinary SDL window
  surface, not the `pygame.SCALED` renderer, so SDL can update rectangles instead of re-uploading the whole texture.
- The light of the hour is pre-computed once a minute: the two neighbouring hour pictures are blended into the
  reused `base` surface, never per frame. Backgrounds and composites are converted to the display format once;
  the art sheets stay 8-bit palette pictures so a tint is a palette change, and the wallpaper (four colours) is an
  8-bit palette surface. Only the current and next hour backgrounds are kept.
- Art is 8-bit palette pictures. The light of the hour is a palette change, not a re-colouring. Only the current
  seated/visitor sheets are kept (an LRU of 14) and the idle-frame cache has a hard cap, so the memory does not
  grow over a day.
- Network: `/api/version` every 15 s in office hours, every 15 minutes at night and on weekends. The day is fetched
  only when the counter moved (and every 5 minutes to fix the clock).
- Disk writes: the token, the art cache and a tiny `update.json` in `/var/lib/room310-tv`, and the program folder
  `/opt/room310-tv/app` when an update arrives. Logs stay in RAM when you install with `--volatile-journal`.
- Laptop measurement (pygame-ce, dummy driver, 1280x1024, 10 people at their desks, two visitors, December snow;
  `python3 -m tvpi run --profile 60`): 6.6 frames/s, 0.33 full frames/s pushed (about 0.4 Mpx/s), 3 % of one core,
  102 MB peak RSS. Before the dirty-rect work the same run was 16 frames/s and 1.45 Mpx/s. The Pi will be several
  times slower per pixel, and the Mesa/kmsdrm cost is not in these numbers. Measure on the Pi with
  `python3 tv-pi/tools/measure.py` (see below).

## Install on the Pi (once)

Needs Rocky Linux 9 (or Raspberry Pi OS Lite / Debian 12), a network, and ssh or a keyboard.

1. Run the one line, as a user that may use sudo:

       curl -fsSL https://room310-booking.room310.workers.dev/tv-pi/install.sh | sudo sh

   It checks the system (`/etc/os-release`), installs a few packages with `dnf` (or `apt`), downloads the client files
   listed in `/tv-pi/client/manifest.sha256`, checks the sha256 of every file, and installs:
   - user `room310-tv` (in the groups `video`, `render`, `input`, `tty`), state in `/var/lib/room310-tv`;
   - the program in `/opt/room310-tv/app/releases/<version>` with `current` pointing at it, and a Python environment
     with the pinned, hash-checked `pygame-ce` wheel (from PyPI, `pip --require-hashes`; its SDL2 has the kmsdrm driver);
   - the `room310-tv` command, the systemd unit `room310-tv.service`, `/etc/default/room310-tv`.
   It also runs `restorecon` (SELinux stays enforcing, nothing is turned off) and disables `getty@tty1`, because the
   display owns tty1. Log in over ssh.
2. Open the admin page of the booking site, section "Office display", press "Generate new code".
3. `sudo room310-tv pair` and type the code. The token is saved in `/var/lib/room310-tv/token` (mode 600).
4. `sudo systemctl enable --now room310-tv`
5. Watch: `journalctl -u room310-tv -f`.

Options after `sh -s --`: `--dry-run` (print what it would do, change nothing; the downloads are still checked),
`--volatile-journal` (logs in RAM, changes journald for the whole machine), `--power-udev` (lets the display user write the
sysfs files that switch the monitor off, for machines where the console blank is not enough).
Example: `curl -fsSL https://room310-booking.room310.workers.dev/tv-pi/install.sh | sudo sh -s -- --dry-run`.

Packages on Rocky 9: `python3 python3-pip util-linux fontconfig liberation-sans-fonts libdrm mesa-libgbm mesa-libEGL
mesa-libGLES mesa-dri-drivers policycoreutils`. SDL2 inside the pygame-ce wheel loads libdrm, gbm, EGL and GLES from the system
at run time, that is why the Mesa packages are there. The default Python 3.9 works (`pygame-ce 2.5.6` is the last release with a
3.9 wheel); a newer one can be used with `PYTHON=python3.11` in the environment of the installer.

Running the line again upgrades in place and keeps the token and the art cache. The install changes no firewall and no SELinux mode.

## How updates arrive

Every deploy of the site publishes the client under `https://room310-booking.room310.workers.dev/tv-pi/client/`
(`npm run build` runs `scripts/tv-pi/build-client.mjs`): `manifest.json` with a version and a sha256 per file, and the files.
The version is a hash of the program files, so a deploy that does not touch `tv-pi/` changes nothing on the Pi.

The program on the Pi checks the manifest at start and once a day between 03:00 and 07:00 Rome time (the office is closed, so the
restart goes unseen). The check sends `If-None-Match`: when nothing changed it is one tiny request and a 304 answer. When the
version is new it:

1. downloads only the files that differ from the running release (the others are copied), over https only, from the client
   folder only (a file name must be exactly `tvpi/<name>.py` or `requirements.txt`);
2. checks the sha256 and size of every file and that each `.py` compiles, in a staging folder;
3. if `requirements.txt` changed, builds a new Python environment with `pip --require-hashes` first;
4. moves the folder to `releases/<version>`, repoints `previous` and `current` (an atomic symlink swap), and exits, so systemd
   starts the new code after 5 seconds.

A deploy reaches the Pi at the next check: at the latest the next morning at 03:00-07:00 (up to about 24 hours), or right away
after `sudo systemctl restart room310-tv` or `sudo room310-tv update`. A failed check (no network) is retried every 10 minutes, six times.

The service user owns only `/opt/room310-tv/app`; the command, `ctl.py` and the unit are root-owned and change only when you
run the install line again (the updater never touches them).

Art updates are separate and unchanged: the Pi compares `/tv-pi/manifest.json` at start and once a day around 03:00 and downloads
only the files whose hash changed.

## Which version runs, and rolling back

    room310-tv version

shows the running release, the one kept for rollback, and whether a new release is still on trial. The program also logs it at start
(`journalctl -u room310-tv -n 20`).

Automatic rollback: a newly installed release is on trial until it has run for one minute. If it fails to start 3 times in a row
(crash, import error, watchdog), the next start goes back to the previous release (`ctl.py`, run by `ExecStartPre`, which an update
cannot replace), the bad version is remembered and not installed again, and the journal says so.

By hand, also when the program is broken:

    sudo room310-tv rollback
    sudo systemctl restart room310-tv

Run `sudo room310-tv update --force` to try a rolled-back version again. To pin a machine to the current release, run `sudo systemctl edit room310-tv`
and add `ExecStart=` followed by `ExecStart=/opt/room310-tv/app/current/venv/bin/python -m tvpi run --no-update`.

## Rocky Linux 9: what to know

- Package manager `dnf`; no `libraspberrypi-bin`, so no `vcgencmd`. Fonts: `liberation-sans-fonts` (the program falls back to the
  pygame default font if none is found).
- SELinux is enforcing and stays so. The service runs as `unconfined_service_t` (an ordinary service with a `bin_t` executable), and the
  installer runs `restorecon -RF` on `/opt/room310-tv`, `/var/lib/room310-tv`, the command and the unit. If the screen stays dark, look
  for denials: `sudo ausearch -m avc -ts recent`.
- The unit takes tty1: `Conflicts=getty@tty1.service`, and the installer disables `getty@tty1`. To get the login prompt back:
  `sudo systemctl disable --now room310-tv && sudo systemctl enable --now getty@tty1`.
- Only outgoing connections (https to the site and PyPI): firewalld needs nothing.
- `sudo room310-tv power-test` runs the program as root (it needs the console), from a folder the display user can write. Use it
  only for that test.

## The monitor is never switched off

Since the owner's decision of 2026-12 the program does not power the monitor off any more: it keeps the display at night,
on weekends and on closed days (the dimmed room, see above), redraws the clock every minute and asks the server every 15
minutes outside office hours. `TVPI_POWER` is no longer read by the program.

`room310-tv power-test` and `--power-udev` stay in the tree as a manual diagnostic only (the old off methods: `console`,
`fbblank`, `sysfs`, `vcgencmd`), in case the monitor ever has to be switched off again.

    sudo systemctl stop room310-tv
    sudo room310-tv power-test --seconds 10
    sudo systemctl start room310-tv

## First start on the hardware: things to check

1. Is the picture on the screen? Check `journalctl -u room310-tv -n 50`. The unit sets `SDL_VIDEODRIVER=kmsdrm` (SDL2 has no
   fbcon driver). If it says it cannot open the DRM device, check that `ls -l /dev/dri/card0` is group `video` and the
   user is in `video` and `render` (`id room310-tv`), that the vc4 driver is loaded (`lsmod | grep vc4`), and that
   `mesa-dri-drivers`, `mesa-libEGL`, `mesa-libGLES` and `mesa-libgbm` are installed (`rpm -q mesa-libEGL`).
   Test the SDL driver alone, as root with the service stopped:
   `SDL_VIDEODRIVER=kmsdrm /opt/room310-tv/app/current/venv/bin/python -c "import pygame; pygame.display.init(); print(pygame.display.get_driver())"`.
2. SELinux: `sudo ausearch -m avc -ts recent` must show nothing about room310-tv. Never `setenforce 0`; run
   `sudo restorecon -RFv /opt/room310-tv /var/lib/room310-tv` instead.
3. 4:3 monitor through an HDMI to VGA adapter may need a forced mode on the kernel command line
   (Rocky: `sudo grubby --update-kernel=ALL --args="video=HDMI-A-1:1024x768@60"` if the image boots with GRUB, otherwise the
   kernel arguments of its u-boot/extlinux entry; Raspberry Pi OS: `cmdline.txt` on the boot partition), then reboot.
4. Measure memory and CPU on the Pi: `ps -o rss,pcpu -p $(systemctl show -p MainPID --value room310-tv)` while idle
   and while a visit runs (the journal lists each visit at INFO). With the repo on the Pi, `tv-pi/tools/measure.py`
   samples a whole run (see its docstring), or run `python3 -m tvpi run --profile 60`.
5. If the 3D-less look is too heavy for the Pi, the cheapest cuts are 1024x768 (not 1280x1024) and fewer fps
   (`IDLE_FPS`, `AMBIENT_FPS`, `WALK_FPS` in `tvpi/config.py`).

## Day to day

- Pair again after the admin presses "Generate new code" (the old token stops working: the screen says it is not paired).
- Logs: `journalctl -u room310-tv`. Few lines: start, art sync, phase changes, offline/online, visits.
- Crash or hang: systemd restarts it after 5 s (a 3-minute hang trips the watchdog).
- Which version runs: `room310-tv version`. Roll back: `sudo room310-tv rollback`. Update now: `sudo room310-tv update`.
- `room310-tv run --size 1024x768 --at 2026-12-10T11:00 --visit desensi:6@5` on a PC with a window or the dummy driver shows
  the same test switches as the web page (`--snapshot FILE:SECONDS` saves a PNG).

## Tests (on a laptop)

    SDL_VIDEODRIVER=dummy python3 -m unittest discover tv-pi

Covers the seeded schedule and the snow and tree lights against golden files from the TypeScript code, the idle loops (deterministic,
nobody in step), the arrival and leave times with a fake clock, the Rome clock, phases, roster summary, the walking
timeline, the token file (mode 600), the art cache (only changed files, path tricks refused), the monitor power fallbacks, drawing at
both monitor sizes and a whole client run against a fake server, the self-update (manifest rules, sha256, path refusal, atomic swap,
ETag, rollback after 3 failed starts) and the installer run piped into a scratch folder (`INSTALL_ROOT`, no system changes).
The tests that draw are skipped when `pygame` is missing (`pip install pygame-ce`). The worker endpoint and the schedule parity with the TypeScript code are in the
Vitest suite (`npx vitest run`).

## Art

`npm run tv-pi:art` on a PC (needs headless Thorium, see `scripts/tv-pi/build-art.mjs`) renders the room from one fixed camera and writes
`public/tv-pi/` (backgrounds for hours 07-19, a December tree patch, seated sprites per person per seat with their idle patches, walking frames for
everybody, an
occlusion map, `layout.json`, `manifest.json` with hashes). It is deployed with the site; the Pi downloads from `/tv-pi/`.
Add a person or a seat look by extending `PI_SPRITES` in `worker/tv-pi.ts` and `scripts/tv-pi/render.ts`, then rebuild the art.
