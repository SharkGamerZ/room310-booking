"""Talking to the Worker: pairing, the version counter, the compact payload. urllib only."""
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Optional, Tuple

from . import __version__
from .config import HTTP_TIMEOUT

COOKIE = "room310_display"


class NetworkError(Exception):
    """No answer (offline, DNS, timeout) or a server error: keep the last data and try again."""


class NotPaired(Exception):
    """The server does not accept the token (never paired, or the code was changed)."""


class PairingRefused(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class TokenStore:
    """The token file: the only secret on the Pi. Mode 600, written whole and renamed into place."""

    def __init__(self, path: str):
        self.path = path

    def load(self) -> Optional[str]:
        try:
            with open(self.path, "r", encoding="utf-8") as handle:
                token = handle.read().strip()
        except OSError:
            return None
        return token if re.fullmatch(r"[A-Za-z0-9_\-]{16,200}", token) else None

    def save(self, token: str) -> None:
        directory = os.path.dirname(self.path) or "."
        os.makedirs(directory, exist_ok=True)
        temporary = f"{self.path}.tmp"
        descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(token + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, 0o600)
        os.replace(temporary, self.path)


class _SameHostRedirect(urllib.request.HTTPRedirectHandler):
    """Follow a redirect only within the same scheme and host: the display cookie and the code downloads never
    leave the site, and an https site cannot send us to plain http."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        old = urllib.parse.urlsplit(req.full_url)
        new = urllib.parse.urlsplit(urllib.parse.urljoin(req.full_url, newurl))
        if (old.scheme, old.netloc) != (new.scheme, new.netloc):
            raise urllib.error.HTTPError(req.full_url, code, "redirect to another host refused", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_OPENER = urllib.request.build_opener(_SameHostRedirect)


class Api:
    def __init__(self, base_url: str, token: Optional[str] = None, timeout: float = HTTP_TIMEOUT):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout

    def _open(self, request: urllib.request.Request, max_bytes: Optional[int] = None) -> bytes:
        request.add_header("User-Agent", f"room310-tv/{__version__}")
        try:
            with _OPENER.open(request, timeout=self.timeout) as response:
                if max_bytes is None:
                    return response.read()
                body = response.read(max_bytes + 1)
                if len(body) > max_bytes:
                    raise NetworkError(f"reply larger than {max_bytes} bytes")
                return body
        except urllib.error.HTTPError as error:
            error.close()
            if error.code == 401:
                raise NotPaired("display token refused") from error
            raise NetworkError(f"HTTP {error.code}") from error
        except (urllib.error.URLError, OSError, ValueError) as error:
            raise NetworkError(str(error)) from error

    def _get(self, path: str, auth: bool = False) -> bytes:
        request = urllib.request.Request(self.base_url + path)
        request.add_header("Accept-Encoding", "identity")
        if auth:
            if not self.token:
                raise NotPaired("no token")
            request.add_header("Cookie", f"{COOKIE}={self.token}")
        return self._open(request)

    def get_if_changed(self, path: str, etag: Optional[str], max_bytes: int) -> Tuple[Optional[bytes], Optional[str]]:
        """GET with If-None-Match. Returns (None, etag) on 304 (nothing changed), else (body, new etag or None)."""
        request = urllib.request.Request(self.base_url + path)
        request.add_header("Accept-Encoding", "identity")
        if etag:
            request.add_header("If-None-Match", etag)
        request.add_header("User-Agent", f"room310-tv/{__version__}")
        try:
            with _OPENER.open(request, timeout=self.timeout) as response:
                body = response.read(max_bytes + 1)
                if len(body) > max_bytes:
                    raise NetworkError(f"reply larger than {max_bytes} bytes")
                return body, response.headers.get("ETag")
        except urllib.error.HTTPError as error:
            error.close()
            if error.code == 304:
                return None, etag
            raise NetworkError(f"HTTP {error.code}") from error
        except (urllib.error.URLError, OSError, ValueError) as error:
            raise NetworkError(str(error)) from error

    def get_bytes(self, path: str, max_bytes: int) -> bytes:
        """A public file by site path, with a size limit."""
        request = urllib.request.Request(self.base_url + path)
        request.add_header("Accept-Encoding", "identity")
        return self._open(request, max_bytes)

    def version(self) -> int:
        """The live data counter (public, one cheap row)."""
        try:
            return int(json.loads(self._get("/api/version"))["v"])
        except (ValueError, KeyError, TypeError) as error:
            raise NetworkError(f"bad /api/version reply: {error}") from error

    def pi(self) -> dict:
        """The compact roster payload (needs the token)."""
        try:
            body = json.loads(self._get("/api/tv/pi", auth=True))
        except ValueError as error:
            raise NetworkError(f"bad /api/tv/pi reply: {error}") from error
        if not isinstance(body, dict) or body.get("v") != 1:
            raise NetworkError("unknown /api/tv/pi payload version")
        return body

    def asset(self, name: str) -> bytes:
        """A public art file or the manifest under /tv-pi/."""
        return self._get(f"/tv-pi/{name}")

    def login(self, code: str) -> str:
        """Pair with the display code (typed once on the console); returns the token."""
        payload = json.dumps({"code": code}).encode()
        request = urllib.request.Request(self.base_url + "/api/tv/login", data=payload, method="POST")
        request.add_header("Content-Type", "application/json")
        request.add_header("User-Agent", f"room310-tv/{__version__}")
        try:
            with _OPENER.open(request, timeout=self.timeout) as response:
                cookies = response.headers.get_all("Set-Cookie") or []
        except urllib.error.HTTPError as error:
            try:
                message = json.loads(error.read()).get("message", "")
            except (ValueError, OSError):
                message = ""
            raise PairingRefused(error.code, message or f"HTTP {error.code}") from error
        except (urllib.error.URLError, OSError) as error:
            raise NetworkError(str(error)) from error
        for line in cookies:
            match = re.match(rf"{COOKIE}=([^;]+)", line)
            if match:
                return match.group(1)
        raise NetworkError("the server did not send a display token")
