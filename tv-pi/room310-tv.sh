#!/bin/sh
# room310-tv: the command of the Room 310 display client (installed by install.sh as /usr/local/bin/room310-tv).
#
#   room310-tv pair                 pair with the site (type the display code once)
#   room310-tv version              which program version runs, the previous one, the start-check state
#   room310-tv update [--force]     fetch a new program now (the service also does it by itself)
#   room310-tv rollback             go back to the previous program (then: sudo systemctl restart room310-tv)
#   room310-tv sync-art             download the room pictures now
#   room310-tv power-test           switch the monitor off for 10 s (stop the service first)
#   room310-tv run ...              run the display by hand (tests)
#
# version and rollback live in /opt/room310-tv/ctl.py, which an update never replaces, so they work
# even when the program itself is broken.
APP=/opt/room310-tv
set -a
# shellcheck source=/dev/null
[ -r /etc/default/room310-tv ] && . /etc/default/room310-tv
set +a
export ROOM310_STATE="${ROOM310_STATE:-/var/lib/room310-tv}" ROOM310_APP="$APP/app"

case "${1:-}" in
    version | rollback)
        if [ "$1" = "rollback" ] && [ "$(id -u)" -eq 0 ]; then
            exec runuser -u room310-tv -- /usr/bin/python3 "$APP/ctl.py" "$@"
        fi
        exec /usr/bin/python3 "$APP/ctl.py" "$@"
        ;;
esac

export PYTHONPATH="$APP/app/current" PYTHONDONTWRITEBYTECODE=1
PY="$APP/app/current/venv/bin/python"
if [ ! -x "$PY" ]; then
    echo "room310-tv: no program installed in $APP/app (run the install command again)." >&2
    exit 1
fi
if [ "${1:-}" = "power-test" ]; then
    # Needs the display and tty1 like the service has them: stop the service first, run this as root.
    export SDL_VIDEODRIVER="${SDL_VIDEODRIVER:-kmsdrm}"
    exec "$PY" -m tvpi "$@"
fi
if [ "$(id -u)" -eq 0 ]; then
    exec runuser -u room310-tv -- "$PY" -m tvpi "$@"
fi
exec "$PY" -m tvpi "$@"
