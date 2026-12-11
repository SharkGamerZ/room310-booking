#!/bin/sh
# Installs (or upgrades) the Room 310 display client. One line, nothing to copy:
#
#   curl -fsSL https://room310-booking.room310.workers.dev/tv-pi/install.sh | sudo sh
#
# Options (after "sh -s --"):  --dry-run          print what would be done, change nothing (downloads are still checked)
#                              --volatile-journal logs stay in RAM (changes journald for the whole machine)
#                              --power-udev       let the display user write the monitor-off sysfs files (group video)
# The same switches exist as environment variables: DRY_RUN=1 VOLATILE_JOURNAL=1 POWER_UDEV=1.
#   curl -fsSL .../tv-pi/install.sh | sudo sh -s -- --dry-run
#
# Supported: Rocky Linux / RHEL 9 family (dnf, SELinux enforcing), Debian / Raspberry Pi OS (apt). 64-bit ARM or x86-64.
# What it does: installs a few system packages; creates the room310-tv user; downloads the client files listed in
# /tv-pi/client/manifest.sha256, checks every sha256, puts them in /opt/room310-tv/app/releases/<version>; builds a
# Python environment with the pinned, hash-checked pygame-ce wheel; installs the room310-tv command and the systemd unit.
# Safe to run again: it upgrades in place and keeps the token and the art cache.
#
# The script is wrapped in main() and called on the last line, so a command that reads stdin cannot swallow
# the rest of a piped script.
set -eu

main() {
    BASE=${ROOM310_URL:-https://room310-booking.room310.workers.dev}
    BASE=${BASE%/}
    DRY=${DRY_RUN:-0}
    CODE=
    JOURNAL=${VOLATILE_JOURNAL:-0}
    UDEV=${POWER_UDEV:-0}
    for arg in "$@"; do
        case $arg in
            --dry-run) DRY=1 ;;
            --volatile-journal) JOURNAL=1 ;;
            --power-udev) UDEV=1 ;;
            -*) echo "Unknown option: $arg" >&2; exit 2 ;;
            *) CODE=$arg ;;
        esac
    done

    # INSTALL_ROOT is for tests: every path lands under it, and nothing system-wide (packages, users, systemd) is touched.
    ROOT=${INSTALL_ROOT:-}
    OPT=$ROOT/opt/room310-tv
    APPDIR=$OPT/app
    STATE=$ROOT/var/lib/room310-tv
    SVC_USER=room310-tv

    case $BASE in
        https://*) ;;
        http://127.0.0.1* | http://localhost*) ;;
        *) echo "ROOM310_URL must be an https address (got $BASE)." >&2; exit 1 ;;
    esac
    if [ -z "$ROOT" ] && [ "$DRY" != 1 ] && [ "$(id -u)" -ne 0 ]; then
        echo "Run this with sudo:  curl -fsSL $BASE/tv-pi/install.sh | sudo sh" >&2
        exit 1
    fi
    [ "$DRY" = 1 ] && echo "Dry run: nothing will be changed."

    detect_os
    TMP=$(mktemp -d)
    trap 'rm -rf "$TMP"' EXIT

    echo "1/7 download and check the client files from $BASE"
    fetch_client
    echo "    client version $VERSION, $COUNT files, all sha256 correct"

    echo "2/7 system packages ($FAMILY)"
    install_packages

    echo "3/7 user and folders"
    make_user_and_dirs

    echo "4/7 Python environment (pygame-ce, pinned and hash-checked)"
    PYREQ_HASH=$(sha_of "$TMP/files/requirements.txt")
    PYREQ_HASH=$(printf '%s' "$PYREQ_HASH" | cut -c1-12)
    make_venv

    echo "5/7 program $VERSION in $APPDIR"
    install_release

    echo "6/7 command, settings and service"
    install_system_files

    echo "7/7 finishing"
    finish
}

# ---- helpers ------------------------------------------------------------------------------------
act() {
    if [ "$DRY" = 1 ]; then
        echo "    dry-run: $*"
    else
        "$@"
    fi
}

# put DEST MODE: write stdin to DEST (mode MODE), through a temporary file.
put() {
    if [ "$DRY" = 1 ]; then
        cat >/dev/null
        echo "    dry-run: write $1"
        return 0
    fi
    put_tmp="$1.new.$$"
    cat >"$put_tmp"
    chmod "$2" "$put_tmp"
    mv -f "$put_tmp" "$1"
}

# setlink TARGET LINK: point LINK at TARGET with one atomic rename.
setlink() {
    act ln -sfn "$1" "$2.new"
    act mv -fT "$2.new" "$2"
}

sha_of() {
    sha256sum "$1" | cut -d' ' -f1
}

system_changes() {
    [ -z "$ROOT" ] && [ "$DRY" != 1 ]
}

have_systemd() {
    [ -d /run/systemd/system ]
}

detect_os() {
    # INSTALL_OS (tests) replaces the lookup, e.g. INSTALL_OS='rocky rhel centos fedora'. Read /etc/os-release in a subshell: it defines VERSION and other names this script uses itself.
    OSINFO=${INSTALL_OS:-$(
        ID=
        ID_LIKE=
        # shellcheck disable=SC1091
        [ -r /etc/os-release ] && . /etc/os-release
        echo "${ID:-unknown} ${ID_LIKE:-}"
    )}
    FAMILY=
    case " $OSINFO " in
        *" rhel "* | *" rocky "* | *" centos "* | *" almalinux "* | *" fedora "*) FAMILY=rhel ;;
        *" debian "* | *" raspbian "* | *" ubuntu "*) FAMILY=debian ;;
    esac
    if [ -z "$FAMILY" ]; then
        echo "Unsupported system ($OSINFO). This installer knows Rocky Linux / RHEL 9 (dnf) and Debian / Raspberry Pi OS (apt)." >&2
        exit 1
    fi
}

# ---- 1. download ---------------------------------------------------------------------------------
# The list is "<sha256>  <path>" lines (sha256sum format) with a "# version <12 hex>" header.
fetch() {
    curl -fsSL --retry 3 --connect-timeout 15 --max-time 180 --max-filesize 4000000 -o "$2" "$1" </dev/null
}

path_allowed() {
    case $1 in
        /* | *..* | *\\* | *[!A-Za-z0-9_./-]*) return 1 ;;
        tvpi/*/*) return 1 ;;
        tvpi/*.py | requirements.txt | ctl.py | install.sh | room310-tv.service | room310-tv.sh | README.md | manifest.json) return 0 ;;
    esac
    return 1
}

fetch_client() {
    mkdir -p "$TMP/files"
    fetch "$BASE/tv-pi/client/manifest.sha256" "$TMP/manifest.sha256" || {
        echo "Could not download the client list from $BASE (is the Pi online?)." >&2
        exit 1
    }
    VERSION=
    COUNT=0
    : >"$TMP/list"
    while IFS= read -r line; do
        case $line in
            "# version "*) VERSION=${line#"# version "} ;;
            "#"* | "") ;;
            *)
                want=${line%%  *}
                name=${line#*  }
                if [ "${#want}" -ne 64 ]; then echo "Bad line in the client list: $line" >&2; exit 1; fi
                case $want in *[!0-9a-f]*) echo "Bad sha256 in the client list: $line" >&2; exit 1 ;; esac
                if ! path_allowed "$name"; then
                    case $name in
                        /* | *..* | *\\* | *[!A-Za-z0-9_./-]* | tvpi/*/*) echo "Refused file name in the client list: $name" >&2; exit 1 ;;
                    esac
                    continue # a file this installer does not know (a newer client): ignored
                fi
                mkdir -p "$TMP/files/$(dirname "$name")"
                if [ "$name" = "manifest.json" ]; then
                    fetch "$BASE/tv-pi/client/manifest.json" "$TMP/files/$name" || { echo "Download failed: $name" >&2; exit 1; }
                else
                    fetch "$BASE/tv-pi/client/files/$name" "$TMP/files/$name" || { echo "Download failed: $name" >&2; exit 1; }
                fi
                got=$(sha_of "$TMP/files/$name")
                if [ "$got" != "$want" ]; then
                    echo "sha256 mismatch for $name: expected $want, got $got. Nothing was installed." >&2
                    exit 1
                fi
                echo "$want  $name" >>"$TMP/list"
                COUNT=$((COUNT + 1))
                ;;
        esac
    done <"$TMP/manifest.sha256"
    case $VERSION in
        "" | *[!0-9a-f]*) echo "The client list has no valid version." >&2; exit 1 ;;
    esac
    if [ "${#VERSION}" -ne 12 ]; then echo "The client list has no valid version." >&2; exit 1; fi
    for need in tvpi/__init__.py tvpi/__main__.py requirements.txt ctl.py room310-tv.service room310-tv.sh manifest.json; do
        if [ ! -f "$TMP/files/$need" ]; then
            echo "The client list is incomplete (missing $need). Nothing was installed." >&2
            exit 1
        fi
    done
    if ! grep -q "\"version\": \"$VERSION\"" "$TMP/files/manifest.json"; then
        echo "manifest.json does not match the client list. Nothing was installed." >&2
        exit 1
    fi
}

# ---- 2. packages ---------------------------------------------------------------------------------
install_packages() {
    if ! system_changes; then
        echo "    (skipped)"
        return 0
    fi
    # SDL2 inside the pygame-ce wheel loads libdrm, libgbm, EGL and GLES from the system at run time.
    if [ "$FAMILY" = rhel ]; then
        wanted="python3 python3-pip util-linux fontconfig liberation-sans-fonts libdrm mesa-libgbm mesa-libEGL mesa-libGLES mesa-dri-drivers policycoreutils shadow-utils curl"
        missing=
        for pkg in $wanted; do
            rpm -q "$pkg" >/dev/null 2>&1 || missing="$missing $pkg"
        done
        # shellcheck disable=SC2086
        [ -z "$missing" ] || dnf install -y --setopt=install_weak_deps=False $missing </dev/null
    else
        wanted="python3 python3-venv python3-pip util-linux fontconfig fonts-liberation libdrm2 libgbm1 libegl1 libgles2 libgl1-mesa-dri curl"
        missing=
        for pkg in $wanted; do
            dpkg -s "$pkg" >/dev/null 2>&1 || missing="$missing $pkg"
        done
        if [ -n "$missing" ]; then
            DEBIAN_FRONTEND=noninteractive apt-get update </dev/null
            # shellcheck disable=SC2086
            DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $missing </dev/null
        fi
    fi
    PYTHON=${PYTHON:-python3}
    if ! "$PYTHON" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'; then
        echo "$PYTHON is older than 3.9. Install a newer one and run again with PYTHON=python3.11." >&2
        exit 1
    fi
}

# ---- 3. user and folders -------------------------------------------------------------------------
make_user_and_dirs() {
    if system_changes; then
        if ! id "$SVC_USER" >/dev/null 2>&1; then
            useradd --system --home-dir /var/lib/room310-tv --no-create-home --shell /usr/sbin/nologin "$SVC_USER"
        fi
        for group in video render input tty; do
            if getent group "$group" >/dev/null; then
                usermod -aG "$group" "$SVC_USER"
            fi
        done
        install -d -m 0700 -o "$SVC_USER" -g "$SVC_USER" "$STATE"
        install -d -m 0755 "$OPT"
        install -d -m 0755 -o "$SVC_USER" -g "$SVC_USER" "$APPDIR" "$APPDIR/releases" "$APPDIR/venvs"
    else
        act install -d -m 0700 "$STATE"
        act install -d -m 0755 "$OPT" "$APPDIR" "$APPDIR/releases" "$APPDIR/venvs"
    fi
}

# ---- 4. python environment -----------------------------------------------------------------------
make_venv() {
    VENV=$APPDIR/venvs/$PYREQ_HASH
    if [ -f "$VENV/.room310-ok" ]; then
        echo "    environment $PYREQ_HASH is already built"
        return 0
    fi
    if ! system_changes; then
        act rm -rf "$VENV"
        act mkdir -p "$VENV"
        [ "$DRY" = 1 ] && echo "    dry-run: python3 -m venv $VENV; pip install --require-hashes -r requirements.txt"
        [ "$DRY" != 1 ] && echo "$PYREQ_HASH" >"$VENV/.room310-ok" && echo "    (test mode: environment not built)"
        return 0
    fi
    PYTHON=${PYTHON:-python3}
    rm -rf "$VENV"
    "$PYTHON" -m venv "$VENV"
    "$VENV/bin/python" -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --no-deps --require-hashes \
        -r "$TMP/files/requirements.txt" </dev/null
    "$VENV/bin/python" -c 'import pygame; print("    pygame-ce", pygame.version.ver, "with SDL", ".".join(map(str, pygame.get_sdl_version())))'
    echo "$PYREQ_HASH" >"$VENV/.room310-ok"
    chown -R "$SVC_USER:$SVC_USER" "$VENV"
}

# ---- 5. program ----------------------------------------------------------------------------------
release_complete() {
    # The release folder exists and every program file in it has the right sha256.
    [ -d "$1" ] || return 1
    while IFS= read -r line; do
        want=${line%%  *}
        name=${line#*  }
        case $name in
            tvpi/*.py | requirements.txt | manifest.json) ;;
            *) continue ;;
        esac
        [ -f "$1/$name" ] || return 1
        [ "$(sha_of "$1/$name")" = "$want" ] || return 1
    done <"$TMP/list"
    [ -L "$1/venv" ]
}

install_release() {
    REL=$APPDIR/releases/$VERSION
    if release_complete "$REL"; then
        echo "    release $VERSION is already in place"
    else
        STAGE=$APPDIR/staging.$$
        act rm -rf "$STAGE"
        act mkdir -p "$STAGE/tvpi"
        if [ "$DRY" = 1 ]; then
            echo "    dry-run: copy the program files, requirements.txt and manifest.json into $STAGE"
        else
            while IFS= read -r line; do
                name=${line#*  }
                case $name in
                    tvpi/*.py | requirements.txt | manifest.json) install -m 0644 "$TMP/files/$name" "$STAGE/$name" ;;
                esac
            done <"$TMP/list"
        fi
        act ln -s "../../venvs/$PYREQ_HASH" "$STAGE/venv"
        act rm -rf "$REL"
        act mv "$STAGE" "$REL"
    fi

    OLD=
    if [ -L "$APPDIR/current" ]; then
        OLD=$(readlink "$APPDIR/current")
        OLD=${OLD##*/}
    fi
    if [ -n "$OLD" ] && [ "$OLD" != "$VERSION" ] && [ -d "$APPDIR/releases/$OLD" ]; then
        setlink "releases/$OLD" "$APPDIR/previous"
    fi
    setlink "releases/$VERSION" "$APPDIR/current"
    act rm -f "$STATE/update.json"

    # Keep only the running and the previous release, and the environments they use.
    PREV=
    if [ -L "$APPDIR/previous" ]; then
        PREV=$(readlink "$APPDIR/previous")
        PREV=${PREV##*/}
    fi
    if [ "$DRY" != 1 ]; then
        for dir in "$APPDIR"/releases/*; do
            [ -d "$dir" ] || continue
            base=${dir##*/}
            if [ "$base" != "$VERSION" ] && [ "$base" != "$PREV" ]; then rm -rf "$dir"; fi
        done
        for dir in "$APPDIR"/venvs/*; do
            [ -d "$dir" ] || continue
            keep=0
            for release in "$APPDIR"/releases/*; do
                if [ -L "$release/venv" ] && [ "$(readlink "$release/venv")" = "../../venvs/${dir##*/}" ]; then keep=1; fi
            done
            [ "$keep" = 1 ] || rm -rf "$dir"
        done
    fi
    # The layout of the first version of this installer (/opt/room310-tv/tvpi) is gone.
    act rm -rf "$OPT/tvpi"
    system_changes && chown -R "$SVC_USER:$SVC_USER" "$APPDIR"
    return 0
}

# ---- 6. command, settings, service ---------------------------------------------------------------
install_system_files() {
    act install -m 0644 "$TMP/files/ctl.py" "$OPT/ctl.py"
    if [ -f "$TMP/files/README.md" ]; then act install -m 0644 "$TMP/files/README.md" "$OPT/README.md"; fi
    act install -d -m 0755 "$ROOT/usr/local/bin" "$ROOT/etc/default" "$ROOT/etc/systemd/system"
    act install -m 0755 "$TMP/files/room310-tv.sh" "$ROOT/usr/local/bin/room310-tv"

    if [ ! -f "$ROOT/etc/default/room310-tv" ]; then
        put "$ROOT/etc/default/room310-tv" 0644 <<'SETTINGS'
# Room 310 display settings (read by the service and by the room310-tv command).
# ROOM310_URL=https://room310-booking.room310.workers.dev
# Monitor off method: auto (default), console, fbblank, sysfs, vcgencmd, none (black screen only).
# TVPI_POWER=auto
SETTINGS
    fi

    # Logs stay in RAM: nothing but the token, the art cache and the program is written to the SD card.
    # Volatile journal changes logging for the whole machine, so it is opt-in.
    if [ "$JOURNAL" = 1 ]; then
        act install -d "$ROOT/etc/systemd/journald.conf.d"
        put "$ROOT/etc/systemd/journald.conf.d/room310-tv.conf" 0644 <<'JOURNALCONF'
[Journal]
Storage=volatile
RuntimeMaxUse=16M
JOURNALCONF
        if system_changes && have_systemd; then systemctl restart systemd-journald || true; fi
    fi

    # Opt-in: lets the display user (group video) write the two sysfs files that switch the monitor off,
    # for machines where the console blank alone does not turn the monitor off.
    if [ "$UDEV" = 1 ]; then
        act install -d "$ROOT/etc/udev/rules.d"
        put "$ROOT/etc/udev/rules.d/90-room310-tv.rules" 0644 <<'UDEVRULES'
SUBSYSTEM=="graphics", KERNEL=="fb0", RUN+="/bin/sh -c 'chgrp video /sys%p/blank; chmod g+w /sys%p/blank'"
SUBSYSTEM=="drm", KERNEL=="card*-HDMI-A-*", RUN+="/bin/sh -c 'chgrp video /sys%p/status; chmod g+w /sys%p/status'"
UDEVRULES
        if system_changes && command -v udevadm >/dev/null 2>&1; then udevadm control --reload && udevadm trigger --subsystem-match=graphics --subsystem-match=drm || true; fi
    fi

    act install -m 0644 "$TMP/files/room310-tv.service" "$ROOT/etc/systemd/system/room310-tv.service"

    if system_changes && command -v selinuxenabled >/dev/null 2>&1 && selinuxenabled && command -v restorecon >/dev/null 2>&1; then
        # SELinux stays enforcing: give every file the label its folder's policy says.
        restorecon -RF /opt/room310-tv /var/lib/room310-tv /usr/local/bin/room310-tv /etc/default/room310-tv \
            /etc/systemd/system/room310-tv.service
        [ -e /etc/udev/rules.d/90-room310-tv.rules ] && restorecon -F /etc/udev/rules.d/90-room310-tv.rules
        [ -e /etc/systemd/journald.conf.d/room310-tv.conf ] && restorecon -F /etc/systemd/journald.conf.d/room310-tv.conf
    fi

    if system_changes && have_systemd; then
        systemctl daemon-reload
        # The display owns tty1: the login prompt must not start there. Log in over ssh, or see the README to get it back.
        systemctl disable getty@tty1.service >/dev/null 2>&1 || true
    else
        echo "    dry-run/test: systemd untouched"
    fi
}

# ---- 7. finish -----------------------------------------------------------------------------------
finish() {
    echo
    if [ "$DRY" = 1 ]; then
        echo "Dry run done. Run the command again without --dry-run to install client $VERSION."
        return 0
    fi
    if system_changes && have_systemd && systemctl is-active --quiet room310-tv.service; then
        systemctl restart room310-tv.service
        echo "Upgraded to client $VERSION and restarted the display."
        return 0
    fi
    echo "Installed room310-tv client $VERSION."
    echo
    # Short form: curl -sL <site>/pi | sudo sh -s <display code>  pairs and starts the display in one go.
    if [ -n "$CODE" ] && system_changes && have_systemd; then
        if /usr/local/bin/room310-tv pair --code "$CODE" </dev/null; then
            systemctl enable --now room310-tv.service </dev/null
            echo "Paired and started. The display is on. Check it with:  room310-tv version"
            return 0
        fi
        echo "Pairing failed: check the code on the admin page (\"Office display\") and run:  sudo room310-tv pair" >&2
        return 1
    fi
    echo "Next:"
    echo "  1. Open the admin page of the booking site, section \"Office display\", press \"Generate new code\"."
    echo "  2. Run:  sudo room310-tv pair"
    echo "  3. Run:  sudo systemctl enable --now room310-tv"
    echo
    echo "From then on the Pi updates itself from the site. Check it with:  room310-tv version"
}

main "$@"
