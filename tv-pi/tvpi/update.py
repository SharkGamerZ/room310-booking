"""Self-update of the program from the site.

The site publishes the client under /tv-pi/client/ (built by scripts/tv-pi/build-client.mjs):
  manifest.json             {"schema": 1, "version": "<12 hex>", "files": {"tvpi/app.py": {"sha256", "size"}, ...}, "install": {...}}
  files/tvpi/<name>.py      the program files (and files/requirements.txt: the pinned pygame-ce wheel hashes)

check() does this, and only this:
  1. GET manifest.json with If-None-Match. Unchanged (304): one tiny request, done.
  2. Same version as the running release, or a version that was rolled back before: done.
  3. Download only the files whose sha256 differs from the running release (the others are copied from it) into a
     staging folder, check every sha256 and size, and check that each file compiles.
  4. Move the staging folder to releases/<version>, set `previous` to the old release and `current` to the new one
     (a symlink renamed over the old symlink: atomic), mark the release "pending" in the state file.
  5. Return "updated": the caller exits and systemd starts the new code. ctl.py (installed by root, not replaced by
     updates) rolls back after 3 failed starts in a row; confirm() after a healthy minute ends the trial.

Safety rules: only https (plain http only for localhost, for tests); a redirect never leaves the host; file names must
match CODE_PATH exactly (tvpi/<name>.py or requirements.txt, no folders, no dots at the start, no ".."), so nothing from the server can
land outside the release folder; only the "files" section of the manifest is ever written, never "install".
The service user owns APP (/opt/room310-tv/app) and nothing else in /opt.
"""
import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Sequence

from . import __version__
from .net import Api

log = logging.getLogger("tvpi.update")

MANIFEST_PATH = "/tv-pi/client/manifest.json"
FILES_PATH = "/tv-pi/client/files/"
CODE_PATH = re.compile(r"^(tvpi/[A-Za-z0-9_][A-Za-z0-9_.-]*\.py|requirements\.txt)$")
VERSION_RE = re.compile(r"^[0-9a-f]{12}$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
MAX_MANIFEST_BYTES = 64 * 1024
MAX_FILE_BYTES = 1024 * 1024
MAX_FILES = 64
KEEP_BAD = 10
VENV_OK = ".room310-ok"  # written last: a virtual environment without it is half built and is rebuilt
VENV_TIMEOUT = 900


class UpdateError(Exception):
    """The update was refused or failed; the running release is untouched."""


@dataclass
class UpdateResult:
    status: str  # "not-modified" | "same" | "skipped" | "updated"
    version: Optional[str] = None
    previous: Optional[str] = None
    downloaded: List[str] = field(default_factory=list)
    reused: int = 0


# ---- manifest -----------------------------------------------------------------------------------
def safe_code_path(name: object) -> str:
    """A program file name from the server: exactly tvpi/<name>.py or requirements.txt. Anything else is refused."""
    if not isinstance(name, str) or not CODE_PATH.match(name) or ".." in name:
        raise UpdateError(f"refused file name in the manifest: {name!r}")
    return name


def code_version(files: Dict[str, dict]) -> str:
    """12 hex digits over the sorted 'path:sha256' lines (same as scripts/tv-pi/build-client.mjs)."""
    lines = [f"{name}:{files[name]['sha256']}" for name in sorted(files)]
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()[:12]


def parse_client_manifest(raw: bytes) -> dict:
    """Checks the manifest and returns it. The version must be the hash of the file list (the manifest agrees with itself)."""
    try:
        manifest = json.loads(raw)
    except ValueError as error:
        raise UpdateError(f"manifest is not JSON: {error}") from error
    if not isinstance(manifest, dict) or manifest.get("schema") != 1:
        raise UpdateError("unknown client manifest")
    version, files = manifest.get("version"), manifest.get("files")
    if not isinstance(version, str) or not VERSION_RE.match(version):
        raise UpdateError("bad version in the manifest")
    if not isinstance(files, dict) or not files or len(files) > MAX_FILES:
        raise UpdateError("bad file list in the manifest")
    for name, info in files.items():
        safe_code_path(name)
        if not isinstance(info, dict) or not SHA_RE.match(str(info.get("sha256", ""))):
            raise UpdateError(f"bad sha256 for {name}")
        size = info.get("size")
        if not isinstance(size, int) or isinstance(size, bool) or not 0 < size <= MAX_FILE_BYTES:
            raise UpdateError(f"bad size for {name}")
    if "tvpi/__init__.py" not in files or "tvpi/__main__.py" not in files:
        raise UpdateError("manifest does not contain the program")
    if code_version(files) != version:
        raise UpdateError("manifest version does not match its file list")
    return manifest


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---- state file (same format as ctl.py) ---------------------------------------------------------
def _ctl_state(path: str) -> dict:
    # Re-use ctl's reader/writer rules without importing it (ctl.py lives outside the replaceable program).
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


def _save_state(path: str, state: dict) -> None:
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    temporary = os.path.join(directory, ".update.json.tmp")
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=1, sort_keys=True)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def _link_version(app: str, name: str) -> Optional[str]:
    try:
        target = os.readlink(os.path.join(app, name))
    except OSError:
        return None
    version = os.path.basename(target.rstrip("/"))
    return version if VERSION_RE.match(version) else None


def _set_link(app: str, name: str, version: str) -> None:
    temporary = os.path.join(app, f".{name}.new")
    try:
        os.remove(temporary)
    except OSError:
        pass
    os.symlink(os.path.join("releases", version), temporary)
    os.replace(temporary, os.path.join(app, name))


def _read_release_manifest(release_dir: str) -> Optional[dict]:
    try:
        with open(os.path.join(release_dir, "manifest.json"), "rb") as handle:
            return json.loads(handle.read())
    except (OSError, ValueError):
        return None


def running_release() -> Optional[str]:
    """The version of the release this process was started from (None when run from a plain checkout)."""
    release_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    manifest = _read_release_manifest(release_dir)
    version = manifest.get("version") if manifest else None
    return version if isinstance(version, str) and VERSION_RE.match(version) else None


# ---- the updater --------------------------------------------------------------------------------
def check_base_url(base_url: str) -> None:
    parts = urllib.parse.urlsplit(base_url)
    if parts.scheme == "https" and parts.hostname:
        return
    if parts.scheme == "http" and parts.hostname in ("127.0.0.1", "localhost", "::1"):
        return  # tests and a local `wrangler dev`
    raise UpdateError("the client is only downloaded over https")


class Updater:
    def __init__(self, api: Api, app_dir: str, state_file: str, runner: Optional[Callable[..., "subprocess.CompletedProcess"]] = None):
        self.api = api
        self.app = app_dir
        self.state_file = state_file
        self._run = runner or subprocess.run

    # -- paths
    def release_dir(self, version: str) -> str:
        return os.path.join(self.app, "releases", version)

    def current_version(self) -> Optional[str]:
        return _link_version(self.app, "current")

    # -- the check
    def check(self, force: bool = False, progress: Optional[Callable[[str], None]] = None) -> UpdateResult:
        check_base_url(self.api.base_url)
        state = _ctl_state(self.state_file)
        current = self.current_version()
        etag = None if force or current is None else state.get("etag")

        body, new_etag = self.api.get_if_changed(MANIFEST_PATH, etag, MAX_MANIFEST_BYTES)
        if body is None:
            log.info("client %s: the site manifest has not changed", current)
            return UpdateResult("not-modified", current)
        manifest = parse_client_manifest(body)
        version = manifest["version"]

        def remember() -> None:
            state["etag"] = new_etag
            _save_state(self.state_file, state)

        if version == current:
            remember()
            return UpdateResult("same", current)
        if version in state["bad"] and not force:
            log.warning("client %s was rolled back before; not installing it again", version)
            remember()
            return UpdateResult("skipped", version)

        previous = current
        downloaded, reused = self._stage_and_install(manifest, current, progress)

        # The trial starts: pending is written before the switch, so a crash in between does no harm
        # (ctl.py ignores a pending version that is not the current one).
        state["pending"] = version
        state["starts"] = 0
        if version in state["bad"]:
            state["bad"].remove(version)
        _save_state(self.state_file, state)
        if previous:
            _set_link(self.app, "previous", previous)
        _set_link(self.app, "current", version)
        state["etag"] = new_etag
        _save_state(self.state_file, state)
        self._prune(keep={version, previous})
        log.info("client %s -> %s (%d downloaded, %d reused)", previous, version, len(downloaded), reused)
        return UpdateResult("updated", version, previous, downloaded, reused)

    def _stage_and_install(self, manifest: dict, current: Optional[str], progress) -> tuple:
        """Builds releases/<version> from the manifest. Returns (downloaded names, reused count)."""
        version = manifest["version"]
        files: Dict[str, dict] = manifest["files"]
        releases = os.path.join(self.app, "releases")
        staging = os.path.join(self.app, "staging")
        os.makedirs(releases, exist_ok=True)
        shutil.rmtree(staging, ignore_errors=True)
        os.makedirs(os.path.join(staging, "tvpi"))
        downloaded: List[str] = []
        reused = 0
        current_dir = self.release_dir(current) if current else None
        try:
            for name in sorted(files):
                safe_code_path(name)
                want = files[name]["sha256"]
                target = os.path.join(staging, name)
                data = None
                if current_dir:
                    try:
                        with open(os.path.join(current_dir, name), "rb") as handle:
                            local = handle.read()
                        if sha256_bytes(local) == want:
                            data = local
                            reused += 1
                    except OSError:
                        pass
                if data is None:
                    data = self.api.get_bytes(FILES_PATH + name, MAX_FILE_BYTES)
                    if sha256_bytes(data) != want or len(data) != files[name]["size"]:
                        raise UpdateError(f"{name}: the downloaded file does not match the manifest")
                    downloaded.append(name)
                    if progress:
                        progress(name)
                with open(target, "wb") as handle:
                    handle.write(data)
                    handle.flush()
                    os.fsync(handle.fileno())
            # A last look at what is on disk, and a syntax check, before anything goes live.
            for name in sorted(files):
                path = os.path.join(staging, name)
                with open(path, "rb") as handle:
                    content = handle.read()
                if sha256_bytes(content) != files[name]["sha256"]:
                    raise UpdateError(f"{name}: staged file does not match the manifest")
                if name.endswith(".py"):
                    try:
                        compile(content, name, "exec")
                    except (SyntaxError, ValueError) as error:
                        self._mark_bad(version)
                        raise UpdateError(f"{name}: does not compile ({error})") from error
            # The pinned wheels: a new virtual environment only when requirements.txt changed.
            venv_name = None
            if "requirements.txt" in files:
                venv_name = files["requirements.txt"]["sha256"][:12]
                self.ensure_venv(venv_name, os.path.join(staging, "requirements.txt"))
            with open(os.path.join(staging, "manifest.json"), "w", encoding="utf-8") as handle:
                json.dump(manifest, handle, indent=1, sort_keys=True)
                handle.write("\n")
            shutil.rmtree(self.release_dir(version), ignore_errors=True)
            os.rename(staging, self.release_dir(version))
            if venv_name:
                os.symlink(os.path.join("..", "..", "venvs", venv_name), os.path.join(self.release_dir(version), "venv"))
        except BaseException:
            shutil.rmtree(staging, ignore_errors=True)
            raise
        return downloaded, reused

    # -- the virtual environment (pygame-ce) --------------------------------------------------------
    def venv_dir(self, name: str) -> str:
        return os.path.join(self.app, "venvs", name)

    def ensure_venv(self, name: str, requirements: str) -> bool:
        """Builds APP/venvs/<name> from the hash-pinned requirements.txt unless it is already there. True when built."""
        target = self.venv_dir(name)
        if os.path.exists(os.path.join(target, VENV_OK)):
            return False
        python = getattr(sys, "_base_executable", None) or sys.executable
        shutil.rmtree(target, ignore_errors=True)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        log.info("building the Python environment %s (pip, hash-checked; this takes a minute)", name)
        env = dict(os.environ, PIP_NO_INPUT="1", PIP_DISABLE_PIP_VERSION_CHECK="1", PYTHONDONTWRITEBYTECODE="1")
        steps: Sequence[Sequence[str]] = (
            [python, "-m", "venv", target],
            [
                os.path.join(target, "bin", "python"), "-m", "pip", "install",
                "--no-cache-dir", "--only-binary=:all:", "--no-deps", "--require-hashes", "-r", requirements,
            ],
            [os.path.join(target, "bin", "python"), "-c", "import pygame"],
        )
        try:
            for args in steps:
                result = self._run(list(args), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=VENV_TIMEOUT)
                if result.returncode != 0:
                    tail = (result.stdout or b"").decode("utf-8", "replace").strip().splitlines()[-3:]
                    raise UpdateError(f"python environment step failed ({args[1] if len(args) > 1 else args[0]}): {' | '.join(tail)}")
            with open(os.path.join(target, VENV_OK), "w", encoding="utf-8") as handle:
                handle.write(name + "\n")
        except (OSError, subprocess.SubprocessError) as error:
            shutil.rmtree(target, ignore_errors=True)
            raise UpdateError(f"python environment: {error}") from error
        except UpdateError:
            shutil.rmtree(target, ignore_errors=True)
            raise
        return True

    def _mark_bad(self, version: str) -> None:
        state = _ctl_state(self.state_file)
        if version not in state["bad"]:
            state["bad"] = (state["bad"] + [version])[-KEEP_BAD:]
            _save_state(self.state_file, state)

    def _prune(self, keep: set) -> None:
        releases = os.path.join(self.app, "releases")
        try:
            names = os.listdir(releases)
        except OSError:
            return
        used = set()
        for name in names:
            if name not in keep:
                shutil.rmtree(os.path.join(releases, name), ignore_errors=True)
            else:
                try:
                    used.add(os.path.basename(os.readlink(os.path.join(releases, name, "venv"))))
                except OSError:
                    pass
        venvs = os.path.join(self.app, "venvs")
        try:
            names = os.listdir(venvs)
        except OSError:
            return
        for name in names:
            if name not in used:
                shutil.rmtree(os.path.join(venvs, name), ignore_errors=True)

    # -- after a healthy minute
    def confirm(self) -> bool:
        """The new release ran well for a minute: the trial is over. Returns True when a trial was open."""
        state = _ctl_state(self.state_file)
        if not state.get("pending") or state["pending"] != self.current_version():
            return False
        state["pending"] = None
        state["starts"] = 0
        _save_state(self.state_file, state)
        log.info("client %s confirmed", self.current_version())
        return True


def describe_version() -> str:
    release = running_release()
    return f"room310-tv client {release or 'unreleased (running from a checkout)'} (program {__version__})"
