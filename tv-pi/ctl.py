#!/usr/bin/python3
"""room310-tv ctl: the small part of the client that must work even when the program itself is broken.

Installed by install.sh as /opt/room310-tv/ctl.py, owned by root. The self-update (tvpi/update.py) can replace the
program but never this file, so a bad update cannot take the rollback away with it. Python standard library only.

  ctl.py version        which release runs, the one kept for rollback, and the start-check state
  ctl.py rollback       switch back to the previous release by hand (then: sudo systemctl restart room310-tv)
  ctl.py before-start   run by systemd (ExecStartPre) before every start: after 3 failed starts of a freshly
                        updated release in a row it switches back to the previous one

Folder layout (APP = /opt/room310-tv/app, owned by the service user, the only code folder it may write):
  APP/releases/<version>/tvpi/*.py + manifest.json     one folder per release
  APP/current  -> releases/<version>                    what runs (PYTHONPATH=APP/current)
  APP/previous -> releases/<version>                    kept for rollback
State file (STATE/update.json, same format as tvpi/update.py):
  {"etag": ..., "pending": <version or null>, "starts": N, "bad": [<version>, ...]}
  pending = a release the updater just installed that has not run healthy for a minute yet;
  starts  = how many times it was started since.
"""
import json
import os
import re
import sys
import tempfile
from typing import Optional

MAX_FAILED_STARTS = 3
VERSION_RE = re.compile(r"^[0-9a-f]{12}$")


def app_dir() -> str:
    return os.environ.get("ROOM310_APP", "/opt/room310-tv/app")


def state_path() -> str:
    return os.path.join(os.environ.get("ROOM310_STATE", "/var/lib/room310-tv"), "update.json")


# ---- state file ---------------------------------------------------------------------------------
def load_state(path: str) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            state = json.load(handle)
    except (OSError, ValueError):
        state = {}
    if not isinstance(state, dict):
        state = {}
    if not isinstance(state.get("bad"), list):
        state["bad"] = []
    if not isinstance(state.get("starts"), int):
        state["starts"] = 0
    return state


def save_state(path: str, state: dict) -> None:
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(dir=directory, prefix=".update.", suffix=".tmp")
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            json.dump(state, handle, indent=1, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        try:
            os.remove(temporary)
        except OSError:
            pass
        raise


# ---- releases -----------------------------------------------------------------------------------
def link_version(app: str, name: str) -> Optional[str]:
    """The release version a link (current or previous) points at, or None."""
    try:
        target = os.readlink(os.path.join(app, name))
    except OSError:
        return None
    version = os.path.basename(target.rstrip("/"))
    return version if VERSION_RE.match(version) else None


def set_link(app: str, name: str, version: str) -> None:
    """Point APP/<name> at releases/<version>, atomically (a new link renamed over the old one)."""
    if not VERSION_RE.match(version):
        raise ValueError(f"bad version {version!r}")
    temporary = os.path.join(app, f".{name}.new")
    try:
        os.remove(temporary)
    except OSError:
        pass
    os.symlink(os.path.join("releases", version), temporary)
    os.replace(temporary, os.path.join(app, name))


def rollback(app: str, state_file: str, reason: str = "by hand") -> tuple:
    """Make the previous release the current one. Returns (from_version, to_version)."""
    current = link_version(app, "current")
    previous = link_version(app, "previous")
    if previous is None or not os.path.isdir(os.path.join(app, "releases", previous)):
        raise RuntimeError("there is no previous release to go back to")
    state = load_state(state_file)
    if current and current not in state["bad"]:
        state["bad"].append(current)
        state["bad"] = state["bad"][-10:]
    state["pending"] = None
    state["starts"] = 0
    save_state(state_file, state)
    set_link(app, "current", previous)
    if current:
        set_link(app, "previous", current)
    return current, previous


def before_start(app: str, state_file: str, max_failed: int = MAX_FAILED_STARTS) -> str:
    """Count this start of a freshly updated release; after max_failed failed starts in a row, roll back."""
    state = load_state(state_file)
    current = link_version(app, "current")
    pending = state.get("pending")
    if not pending or pending != current:
        return "normal start"
    if state["starts"] >= max_failed:
        try:
            old, new = rollback(app, state_file, "failed starts")
        except RuntimeError as error:
            state["pending"] = None
            state["starts"] = 0
            save_state(state_file, state)
            return f"release {pending} failed {max_failed} starts, no previous release to go back to ({error})"
        return f"release {old} failed {max_failed} starts in a row: rolled back to {new}"
    state["starts"] += 1
    save_state(state_file, state)
    return f"first checks of the new release {pending}: start {state['starts']} of {max_failed}"


# ---- text ---------------------------------------------------------------------------------------
def program_number(app: str, version: Optional[str]) -> Optional[str]:
    if not version:
        return None
    try:
        with open(os.path.join(app, "releases", version, "tvpi", "__init__.py"), "r", encoding="utf-8") as handle:
            match = re.search(r'__version__\s*=\s*"([^"]+)"', handle.read())
    except OSError:
        return None
    return match.group(1) if match else None


def describe(app: str, state_file: str) -> str:
    current = link_version(app, "current")
    previous = link_version(app, "previous")
    state = load_state(state_file)
    if current is None:
        return f"room310-tv: no release installed in {app}. Run the install command again."
    number = program_number(app, current)
    lines = [
        f"room310-tv client {current}" + (f" (program {number})" if number else ""),
        f"  folder    {os.path.join(app, 'releases', current)}",
        f"  previous  {previous or 'none'}",
    ]
    state_dir = os.path.dirname(state_file)
    if os.path.isdir(state_dir) and not os.access(state_dir, os.R_OK | os.X_OK):
        lines.append("  state     unknown: the state folder is private, run `sudo room310-tv version` to see the trial state")
    elif state.get("pending") == current:
        lines.append(f"  state     new release, still being checked: {state['starts']} of {MAX_FAILED_STARTS} starts used")
    else:
        lines.append("  state     running normally")
    if state["bad"]:
        lines.append(f"  skipped   {', '.join(state['bad'])} (rolled back; the updater will not install them again)")
    return "\n".join(lines)


def main(argv=None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    command = args[0] if args else "version"
    app, state_file = app_dir(), state_path()
    if command == "version":
        print(describe(app, state_file))
        return 0
    if command == "rollback":
        try:
            old, new = rollback(app, state_file)
        except RuntimeError as error:
            print(f"Cannot roll back: {error}", file=sys.stderr)
            return 1
        print(f"Rolled back from {old} to {new}. Restart the display: sudo systemctl restart room310-tv")
        return 0
    if command == "before-start":
        print(f"room310-tv ctl: {before_start(app, state_file)}", flush=True)
        return 0
    print("usage: ctl.py version | rollback | before-start", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
