"""Settings, from the environment (set in /etc/default/room310-tv by the install script)."""
import os

DEFAULT_URL = "https://room310-booking.room310.workers.dev"


def base_url() -> str:
    return os.environ.get("ROOM310_URL", DEFAULT_URL).rstrip("/")


def state_dir() -> str:
    """Where the token and the art cache live: the only files this program ever writes."""
    return os.environ.get("ROOM310_STATE", "/var/lib/room310-tv")


def app_dir() -> str:
    """The code folder the service user owns: releases/, current, previous (see tv-pi/ctl.py)."""
    return os.environ.get("ROOM310_APP", "/opt/room310-tv/app")


def update_state_path() -> str:
    """Etag of the last client manifest, the trial counter of a new release, versions rolled back (see ctl.py)."""
    return os.path.join(state_dir(), "update.json")


def token_path() -> str:
    return os.path.join(state_dir(), "token")


def art_dir() -> str:
    return os.path.join(state_dir(), "art")


# Version counter poll, seconds, during office hours.
POLL_SECONDS = 15
# Night, weekends and closed days: one look every quarter of an hour, to know when the office opens.
NIGHT_POLL_SECONDS = 15 * 60
# Full refresh of the day even when the counter did not move (also fixes the clock).
REFRESH_SECONDS = 5 * 60
# Art manifest check: at start and once a day around this Rome hour (office closed by then).
ART_SYNC_HOUR = 3
# Program update check: at start and once a day in this Rome-hour window (office closed, the restart goes unseen).
UPDATE_HOUR_FROM = 3
UPDATE_HOUR_TO = 7
# After a failed check (no network yet at boot, site down): try again after this many seconds, this many times.
UPDATE_RETRY_SECONDS = 600
UPDATE_RETRIES = 6
# A new release that runs this long without crashing counts as good.
CONFIRM_SECONDS = 60
# Animation frame budgets: idle loops and the snow/tree lights never repaint faster than 6 fps, a
# walking visitor at most 12 fps. The loop sleeps until the next real change, so nothing runs between.
IDLE_FPS = 6
AMBIENT_FPS = 6
WALK_FPS = 12
# The hardest cap of all: no animation (idle, snow, lights, walkers) goes above this.
ANIM_FPS = 12
HTTP_TIMEOUT = 8
