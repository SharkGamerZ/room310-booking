"""Switching the monitor off and on from the client, on a console without a desktop.

On a console-only system with the vc4-kms driver (Rocky Linux 9, Raspberry Pi OS Lite) there is no X, so
xset and vcgencmd display_power do not apply (Rocky has no vcgencmd at all). What works is the kernel console
blank: when no program holds the display (the client lets go of it first), `setterm --blank force` blanks the
console and the driver turns the HDMI signal off (DPMS), and `setterm --blank poke` brings it back. The
fallbacks, in order: the framebuffer blank file /sys/class/graphics/fb0/blank (4 = power down), the DRM
connector `status` file, and vcgencmd where it exists. The two sysfs files are root-only unless the udev
rule installed by install.sh (group video, mode g+w) is in place. Whatever happens, the screen is painted black first, so the
worst case is a black screen, never a stale picture.

Modes (TVPI_POWER): auto (try the methods in order), console, fbblank, sysfs, vcgencmd, none (black only).
"""
import glob
import logging
import os
import subprocess
from typing import Callable, List, Optional

log = logging.getLogger("tvpi.power")

FB_BLANK = "/sys/class/graphics/fb0/blank"

Runner = Callable[..., subprocess.CompletedProcess]


class Power:
    def __init__(self, mode: str = "auto", tty: str = "/dev/tty1", runner: Optional[Runner] = None):
        self.mode = mode
        self.tty = tty
        self._run = runner or subprocess.run
        self.fb_blank = FB_BLANK
        self.method_in_use: Optional[str] = None
        self.released = False  # True while the display is let go of (console method)

    # ---- helpers ------------------------------------------------------------------------------
    def _methods(self) -> List[str]:
        if self.mode == "none":
            return []
        if self.mode == "auto":
            return ["console", "fbblank", "sysfs", "vcgencmd"]
        return [self.mode]

    def _command(self, args: List[str], stdin_tty: bool = False) -> bool:
        try:
            if stdin_tty:
                with open(self.tty, "r+b", buffering=0) as handle:
                    result = self._run(args, stdin=handle, stdout=handle, stderr=subprocess.DEVNULL, timeout=10)
            else:
                result = self._run(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            return result.returncode == 0
        except (OSError, subprocess.SubprocessError) as error:
            log.debug("%s failed: %s", args[0], error)
            return False

    def _connector_status_files(self) -> List[str]:
        return sorted(glob.glob("/sys/class/drm/card*-HDMI-A-*/status"))

    def _write(self, path: str, text: str) -> bool:
        try:
            with open(path, "w", encoding="ascii") as handle:
                handle.write(text)
            return True
        except OSError as error:
            log.debug("cannot write %s: %s", path, error)
            return False

    # ---- off / on -----------------------------------------------------------------------------
    def off(self, release: Callable[[], None], reopen: Callable[[], None]) -> Optional[str]:
        """Turn the monitor off. `release` lets go of the display (the console blank needs that);
        `reopen` takes it back when that method did not work, so the screen is never left on the
        text console. Returns the method used, or None (the display is then open and black)."""
        self.released = False
        for method in self._methods():
            if method == "console":
                release()
                if self._command(["setterm", "--term", "linux", "--blank", "force"], stdin_tty=True):
                    self.released = True
                    self.method_in_use = method
                    return method
                reopen()
                continue
            if method == "fbblank":
                release()
                if self._write(self.fb_blank, "4"):
                    self.released = True
                    self.method_in_use = method
                    return method
                reopen()
                continue
            if method == "sysfs":
                files = self._connector_status_files()
                if files and all([self._write(path, "off") for path in files]):
                    self.method_in_use = method
                    return method
            if method == "vcgencmd" and self._command(["vcgencmd", "display_power", "0"]):
                self.method_in_use = method
                return method
        self.method_in_use = None
        return None

    def on(self) -> None:
        """Bring the monitor back; the caller opens the display afterwards."""
        method = self.method_in_use
        if method in (None, "console"):
            self._command(["setterm", "--term", "linux", "--blank", "poke"], stdin_tty=True)
        if method in (None, "fbblank") and os.path.exists(self.fb_blank):
            self._write(self.fb_blank, "0")
        if method in (None, "sysfs"):
            for path in self._connector_status_files():
                self._write(path, "detect")
        if method in (None, "vcgencmd") and self.mode in ("auto", "vcgencmd"):
            self._command(["vcgencmd", "display_power", "1"])
        self.method_in_use = None
        self.released = False


def mode_from_env() -> str:
    mode = os.environ.get("TVPI_POWER", "auto").strip().lower()
    return mode if mode in ("auto", "console", "fbblank", "sysfs", "vcgencmd", "none") else "auto"
