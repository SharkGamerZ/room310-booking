"""Network, token file, art cache and monitor power, against a local server and a fake runner."""
import hashlib
import json
import os
import stat
import subprocess
import tempfile
import unittest

from tvpi.artstore import ArtStore, parse_manifest
from tvpi.net import Api, NetworkError, NotPaired, TokenStore
from tvpi.power import Power, mode_from_env

from .helpers import Served

TOKEN = "a" * 32


def manifest_for(files):
    return json.dumps(
        {
            "schema": 1,
            "version": "v1",
            "files": {name: {"sha256": hashlib.sha256(data).hexdigest(), "size": len(data)} for name, data in files.items()},
        }
    ).encode()


class TokenTests(unittest.TestCase):
    def test_saved_with_mode_600_and_read_back(self):
        with tempfile.TemporaryDirectory() as folder:
            store = TokenStore(os.path.join(folder, "state", "token"))
            self.assertIsNone(store.load())
            store.save(TOKEN)
            mode = stat.S_IMODE(os.stat(store.path).st_mode)
            self.assertEqual(mode, 0o600)
            self.assertEqual(store.load(), TOKEN)
            self.assertEqual(os.listdir(os.path.dirname(store.path)), ["token"])  # no temp file left

    def test_rejects_junk(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "token")
            with open(path, "w") as handle:
                handle.write("short\n")
            self.assertIsNone(TokenStore(path).load())


class ApiTests(unittest.TestCase):
    def test_version_and_pi_with_cookie(self):
        files = {"/api/version": b'{"v": 42}', "/api/tv/pi": json.dumps({"v": 1, "date": "2026-12-10"}).encode()}
        with Served(files) as server:
            api = Api(server.url, TOKEN)
            self.assertEqual(api.version(), 42)
            self.assertEqual(api.pi()["date"], "2026-12-10")
            self.assertEqual(server.last_headers.get("Cookie"), f"room310_display={TOKEN}")

    def test_pi_without_token_is_not_paired(self):
        with Served({}) as server:
            with self.assertRaises(NotPaired):
                Api(server.url).pi()

    def test_401_is_not_paired_and_500_is_network_error(self):
        with Served({}, statuses={"/api/tv/pi": 401, "/api/version": 500}) as server:
            api = Api(server.url, TOKEN)
            with self.assertRaises(NotPaired):
                api.pi()
            with self.assertRaises(NetworkError):
                api.version()

    def test_unreachable_server_is_a_network_error(self):
        with Served({}) as server:
            url = server.url
        with self.assertRaises(NetworkError):
            Api(url, TOKEN, timeout=1).version()

    def test_unknown_payload_version_is_refused(self):
        with Served({"/api/tv/pi": b'{"v": 2}'}) as server:
            with self.assertRaises(NetworkError):
                Api(server.url, TOKEN).pi()


class ArtStoreTests(unittest.TestCase):
    def test_downloads_only_what_changed(self):
        files = {"layout.json": b"{}", "occ.png": b"occ", "bg-h12.png": b"one"}
        served = {f"/tv-pi/{n}": d for n, d in files.items()}
        served["/tv-pi/manifest.json"] = manifest_for(files)
        with tempfile.TemporaryDirectory() as folder, Served(served) as server:
            store = ArtStore(os.path.join(folder, "art"))
            api = Api(server.url, TOKEN)
            first = store.sync(api)
            self.assertEqual(sorted(first.downloaded), sorted(files))
            self.assertTrue(store.complete())
            self.assertEqual(store.version(), "v1")

            server.hits.clear()
            second = store.sync(api)
            self.assertEqual(second.downloaded, [])
            self.assertEqual(second.unchanged, 3)
            self.assertEqual(list(server.hits), ["/tv-pi/manifest.json"])  # one small request, no files

            files["bg-h12.png"] = b"two"  # the server changes one file
            served["/tv-pi/bg-h12.png"] = b"two"
            served["/tv-pi/manifest.json"] = manifest_for(files)
            server.hits.clear()
            third = store.sync(api)
            self.assertEqual(third.downloaded, ["bg-h12.png"])
            with open(store.path("bg-h12.png"), "rb") as handle:
                self.assertEqual(handle.read(), b"two")

    def test_removes_files_the_manifest_dropped_and_repairs_damage(self):
        files = {"layout.json": b"{}", "occ.png": b"occ"}
        served = {f"/tv-pi/{n}": d for n, d in files.items()}
        served["/tv-pi/manifest.json"] = manifest_for(files)
        with tempfile.TemporaryDirectory() as folder, Served(served) as server:
            store = ArtStore(folder)
            with open(store.path("old.png"), "wb") as handle:
                handle.write(b"x")
            with open(store.path("notes.txt"), "wb") as handle:
                handle.write(b"keep")
            store.sync(Api(server.url, TOKEN))
            self.assertFalse(os.path.exists(store.path("old.png")))
            self.assertTrue(os.path.exists(store.path("notes.txt")))  # only art files are managed
            with open(store.path("occ.png"), "wb") as handle:
                handle.write(b"damaged")
            result = store.sync(Api(server.url, TOKEN))
            self.assertEqual(result.downloaded, ["occ.png"])

    def test_bad_download_keeps_the_old_cache(self):
        files = {"layout.json": b"{}", "occ.png": b"occ"}
        served = {f"/tv-pi/{n}": d for n, d in files.items()}
        served["/tv-pi/manifest.json"] = manifest_for(files)
        with tempfile.TemporaryDirectory() as folder, Served(served) as server:
            store = ArtStore(folder)
            store.sync(Api(server.url, TOKEN))
            files["occ.png"] = b"new"
            served["/tv-pi/manifest.json"] = manifest_for(files)  # but the file served is still the old one
            with self.assertRaises(ValueError):
                store.sync(Api(server.url, TOKEN))
            with open(store.path("occ.png"), "rb") as handle:
                self.assertEqual(handle.read(), b"occ")
            self.assertFalse([n for n in os.listdir(folder) if n.endswith(".part")])

    def test_manifest_rejects_path_tricks(self):
        for bad in ("../x.png", "a/b.png", ".hidden", "/etc/passwd"):
            with self.subTest(name=bad):
                raw = json.dumps({"schema": 1, "files": {bad: {"sha256": "0" * 64}}}).encode()
                with self.assertRaises(ValueError):
                    parse_manifest(raw)
        with self.assertRaises(ValueError):
            parse_manifest(b'{"schema": 9, "files": {}}')


class FakeRunner:
    def __init__(self, failing=()):
        self.calls = []
        self.failing = failing

    def __call__(self, args, **kwargs):
        self.calls.append(list(args))
        code = 1 if args[0] in self.failing else 0
        return subprocess.CompletedProcess(args, code)


class PowerTests(unittest.TestCase):
    def setUp(self):
        self.tty = tempfile.NamedTemporaryFile()  # stands in for /dev/tty1
        self.addCleanup(self.tty.close)

    def make(self, mode="console", failing=()):
        self.events = []
        power = Power(mode, tty=self.tty.name, runner=FakeRunner(failing))
        return power, power._run

    def off(self, power):
        return power.off(lambda: self.events.append("release"), lambda: self.events.append("reopen"))

    def test_console_method_releases_the_display_then_blanks(self):
        power, runner = self.make("console")
        self.assertEqual(self.off(power), "console")
        self.assertEqual(self.events, ["release"])
        self.assertIn("--blank", runner.calls[0])
        self.assertIn("force", runner.calls[0])
        self.assertTrue(power.released)
        power.on()
        self.assertIn("poke", runner.calls[-1])
        self.assertFalse(power.released)

    def test_failed_console_blank_reopens_the_display_so_it_stays_black(self):
        power, _ = self.make("console", failing=("setterm",))
        self.assertIsNone(self.off(power))
        self.assertEqual(self.events, ["release", "reopen"])
        self.assertFalse(power.released)

    def test_auto_falls_back_to_vcgencmd(self):
        power, runner = self.make("auto", failing=("setterm",))
        power.fb_blank = "/nonexistent/fb0/blank"
        power._connector_status_files = lambda: []
        self.assertEqual(self.off(power), "vcgencmd")
        self.assertEqual(self.events, ["release", "reopen", "release", "reopen"])  # console, then fbblank, both let go and take back
        self.assertEqual(runner.calls[-1], ["vcgencmd", "display_power", "0"])
        power.on()
        self.assertEqual(runner.calls[-1], ["vcgencmd", "display_power", "1"])

    def test_framebuffer_blank_is_the_fallback_when_there_is_no_vcgencmd(self):
        # Rocky Linux has no vcgencmd: console, then the fb0 blank file, then the DRM connector files.
        with tempfile.TemporaryDirectory() as folder:
            blank = os.path.join(folder, "blank")
            with open(blank, "w") as handle:
                handle.write("0")
            power, runner = self.make("auto", failing=("setterm", "vcgencmd"))
            power.fb_blank = blank
            self.assertEqual(self.off(power), "fbblank")
            with open(blank) as handle:
                self.assertEqual(handle.read(), "4")
            self.assertTrue(power.released)
            power.on()
            with open(blank) as handle:
                self.assertEqual(handle.read(), "0")
            self.assertNotIn(["vcgencmd", "display_power", "0"], runner.calls)

    def test_nothing_works_leaves_the_display_black_not_off(self):
        power, _ = self.make("auto", failing=("setterm", "vcgencmd"))
        power.fb_blank = "/nonexistent/fb0/blank"
        power._connector_status_files = lambda: []
        self.assertIsNone(self.off(power))
        self.assertFalse(power.released)

    def test_sysfs_method_writes_off_then_detect(self):
        with tempfile.TemporaryDirectory() as folder:
            status = os.path.join(folder, "status")
            with open(status, "w") as handle:
                handle.write("connected")
            power, _ = self.make("sysfs")
            power._connector_status_files = lambda: [status]
            self.assertEqual(self.off(power), "sysfs")
            with open(status) as handle:
                self.assertEqual(handle.read(), "off")
            power.on()
            with open(status) as handle:
                self.assertEqual(handle.read(), "detect")

    def test_none_mode_never_runs_anything(self):
        power, runner = self.make("none")
        self.assertIsNone(self.off(power))
        self.assertEqual(runner.calls, [])
        self.assertEqual(self.events, [])

    def test_mode_from_env(self):
        old = os.environ.get("TVPI_POWER")
        self.addCleanup(lambda: os.environ.__setitem__("TVPI_POWER", old) if old else os.environ.pop("TVPI_POWER", None))
        os.environ["TVPI_POWER"] = "SYSFS"
        self.assertEqual(mode_from_env(), "sysfs")
        os.environ["TVPI_POWER"] = "nonsense"
        self.assertEqual(mode_from_env(), "auto")


if __name__ == "__main__":
    unittest.main()
