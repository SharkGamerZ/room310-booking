"""The art cache: the manifest at /tv-pi/manifest.json lists every file with its sha256; only files
that are missing or changed are downloaded, and the cache on disk is the only thing (besides the
token) this program writes."""
import hashlib
import json
import logging
import os
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional

from .net import Api

log = logging.getLogger("tvpi.art")

REQUIRED = ("layout.json", "occ.png")


@dataclass
class SyncResult:
    version: Optional[str]
    downloaded: List[str] = field(default_factory=list)
    removed: List[str] = field(default_factory=list)
    unchanged: int = 0


def sha256_file(path: str) -> Optional[str]:
    try:
        with open(path, "rb") as handle:
            return hashlib.sha256(handle.read()).hexdigest()
    except OSError:
        return None


def parse_manifest(raw: bytes) -> dict:
    manifest = json.loads(raw)
    if manifest.get("schema") != 1 or not isinstance(manifest.get("files"), dict):
        raise ValueError("unknown manifest")
    for name in manifest["files"]:
        # File names are plain names: nothing from the server may point outside the cache folder.
        if os.path.basename(name) != name or name.startswith("."):
            raise ValueError(f"bad file name in manifest: {name!r}")
    return manifest


class ArtStore:
    def __init__(self, directory: str):
        self.directory = directory

    def path(self, name: str) -> str:
        return os.path.join(self.directory, name)

    def local_manifest(self) -> Optional[dict]:
        try:
            with open(self.path("manifest.json"), "rb") as handle:
                return parse_manifest(handle.read())
        except (OSError, ValueError):
            return None

    def version(self) -> Optional[str]:
        manifest = self.local_manifest()
        return manifest.get("version") if manifest else None

    def complete(self) -> bool:
        """True when the manifest and every file it lists are on disk (the display can run)."""
        manifest = self.local_manifest()
        if manifest is None:
            return False
        return all(os.path.exists(self.path(name)) for name in manifest["files"]) and all(
            name in manifest["files"] for name in REQUIRED
        )

    def sync(self, api: Api, progress: Optional[Callable[[str], None]] = None) -> SyncResult:
        raw = api.asset("manifest.json")
        manifest = parse_manifest(raw)
        files: Dict[str, dict] = manifest["files"]
        os.makedirs(self.directory, exist_ok=True)

        wanted: List[str] = []
        for name, info in sorted(files.items()):
            if sha256_file(self.path(name)) != info["sha256"]:
                wanted.append(name)

        # Download everything that changed first, then move the files into place together.
        staged: Dict[str, str] = {}
        try:
            for name in wanted:
                data = api.asset(name)
                if hashlib.sha256(data).hexdigest() != files[name]["sha256"]:
                    raise ValueError(f"{name}: downloaded file does not match the manifest")
                temporary = self.path(name + ".part")
                with open(temporary, "wb") as handle:
                    handle.write(data)
                staged[name] = temporary
                if progress:
                    progress(name)
        except BaseException:
            for temporary in staged.values():
                try:
                    os.remove(temporary)
                except OSError:
                    pass
            raise
        for name, temporary in staged.items():
            os.replace(temporary, self.path(name))

        removed: List[str] = []
        for name in sorted(os.listdir(self.directory)):
            if name == "manifest.json" or name in files:
                continue
            if name.endswith((".png", ".json", ".part")):
                try:
                    os.remove(self.path(name))
                    removed.append(name)
                except OSError:
                    pass

        # The manifest goes last: a crash before this line leaves a cache the next start repairs.
        if not os.path.exists(self.path("manifest.json")) or self._read(self.path("manifest.json")) != raw:
            temporary = self.path("manifest.json.part")
            with open(temporary, "wb") as handle:
                handle.write(raw)
            os.replace(temporary, self.path("manifest.json"))
        return SyncResult(
            version=manifest.get("version"),
            downloaded=wanted,
            removed=removed,
            unchanged=len(files) - len(wanted),
        )

    @staticmethod
    def _read(path: str) -> Optional[bytes]:
        try:
            with open(path, "rb") as handle:
                return handle.read()
        except OSError:
            return None
