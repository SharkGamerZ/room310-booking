"""Self-update: manifest parsing, sha256 checks, path refusal, atomic swap, ETag, rollback after 3 failed starts.
No network: a local fake server over a dict, a fake runner for pip."""
import hashlib
import json
import os
import subprocess
import tempfile
import unittest

import ctl
from tvpi import update
from tvpi.net import Api, NetworkError
from tvpi.update import UpdateError, Updater, code_version, parse_client_manifest

from .helpers import Served

INIT = b'__version__ = "1"\n'
MAIN = b"import sys\n"
REQ = b"pygame-ce==2.5.6 --hash=sha256:" + b"0" * 64 + b"\n"


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def make_manifest(files: dict) -> dict:
    entries = {name: {"sha256": sha(data), "size": len(data)} for name, data in files.items()}
    return {"schema": 1, "version": code_version(entries), "files": entries, "install": {}}


def site(files: dict, etag: str = '"m1"') -> tuple:
    """(served dict, etags dict, manifest) for a set of program files."""
    manifest = make_manifest(files)
    served = {update.MANIFEST_PATH: json.dumps(manifest).encode()}
    for name, data in files.items():
        served[update.FILES_PATH + name] = data
    return served, {update.MANIFEST_PATH: etag}, manifest


def program(app_text: bytes = b"x = 1\n", req: bytes = REQ) -> dict:
    return {"tvpi/__init__.py": INIT, "tvpi/__main__.py": MAIN, "tvpi/app.py": app_text, "requirements.txt": req}


class FakeRunner:
    """Stands in for `python -m venv` and pip."""

    def __init__(self, fail_on=None):
        self.calls = []
        self.fail_on = fail_on

    def __call__(self, args, **kwargs):
        self.calls.append(list(args))
        if self.fail_on and self.fail_on in args:
            return subprocess.CompletedProcess(args, 1, stdout=b"ERROR: THESE PACKAGES DO NOT MATCH THE HASHES\n")
        if args[1:3] == ["-m", "venv"]:
            os.makedirs(os.path.join(args[3], "bin"))
        return subprocess.CompletedProcess(args, 0, stdout=b"")


def install_initial(app: str, files: dict) -> str:
    """What install.sh leaves behind: releases/<v>, the venv it uses, current."""
    manifest = make_manifest(files)
    version = manifest["version"]
    release = os.path.join(app, "releases", version)
    for name, data in files.items():
        os.makedirs(os.path.dirname(os.path.join(release, name)), exist_ok=True)
        with open(os.path.join(release, name), "wb") as handle:
            handle.write(data)
    with open(os.path.join(release, "manifest.json"), "w") as handle:
        json.dump(manifest, handle)
    venv_name = manifest["files"]["requirements.txt"]["sha256"][:12]
    venv = os.path.join(app, "venvs", venv_name)
    os.makedirs(venv, exist_ok=True)
    with open(os.path.join(venv, update.VENV_OK), "w") as handle:
        handle.write(venv_name)
    os.symlink(os.path.join("..", "..", "venvs", venv_name), os.path.join(release, "venv"))
    ctl.set_link(app, "current", version)
    return version


class ManifestTests(unittest.TestCase):
    def good(self):
        return make_manifest(program())

    def parse(self, manifest):
        return parse_client_manifest(json.dumps(manifest).encode())

    def test_good_manifest_parses(self):
        manifest = self.good()
        self.assertEqual(self.parse(manifest)["version"], manifest["version"])

    def test_version_is_twelve_hex_of_the_file_list(self):
        manifest = self.good()
        self.assertRegex(manifest["version"], r"^[0-9a-f]{12}$")
        manifest["version"] = "0" * 12
        with self.assertRaisesRegex(UpdateError, "does not match"):
            self.parse(manifest)

    def test_refuses_names_outside_the_program_folder(self):
        for bad in ("../evil.py", "/etc/passwd", "tvpi/../x.py", "tvpi/sub/x.py", "tvpi/x.sh", "tvpi/.hidden.py", "tvpi\\x.py", "other/x.py", "tvpi/a..py", "ctl.py", ""):
            with self.subTest(name=bad):
                manifest = self.good()
                manifest["files"][bad] = {"sha256": "a" * 64, "size": 3}
                with self.assertRaises(UpdateError):
                    self.parse(manifest)

    def test_refuses_bad_shapes(self):
        cases = {
            "schema": lambda m: m.update(schema=2),
            "version": lambda m: m.update(version="nothex"),
            "no files": lambda m: m.update(files={}),
            "sha": lambda m: m["files"]["tvpi/app.py"].update(sha256="zz"),
            "size zero": lambda m: m["files"]["tvpi/app.py"].update(size=0),
            "size text": lambda m: m["files"]["tvpi/app.py"].update(size="9"),
            "size huge": lambda m: m["files"]["tvpi/app.py"].update(size=10**9),
        }
        for label, change in cases.items():
            with self.subTest(label):
                manifest = self.good()
                change(manifest)
                with self.assertRaises(UpdateError):
                    self.parse(manifest)

    def test_needs_the_program_itself(self):
        files = program()
        del files["tvpi/__main__.py"]
        with self.assertRaisesRegex(UpdateError, "does not contain the program"):
            self.parse(make_manifest(files))

    def test_not_json(self):
        with self.assertRaises(UpdateError):
            parse_client_manifest(b"<html>")

    def test_the_manifest_the_node_script_writes_passes_the_python_rules(self):
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "scripts", "tv-pi", "build-client.mjs")
        if not os.path.exists(path) or subprocess.run(["node", "--version"], capture_output=True).returncode != 0:
            self.skipTest("node not available")
        with tempfile.TemporaryDirectory() as out:
            subprocess.run(["node", path, "--out", out], check=True, capture_output=True)
            with open(os.path.join(out, "tv-pi", "client", "manifest.json"), "rb") as handle:
                manifest = parse_client_manifest(handle.read())
        self.assertIn("tvpi/update.py", manifest["files"])
        self.assertIn("requirements.txt", manifest["files"])


class UpdaterTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.app = os.path.join(self._tmp.name, "app")
        self.state = os.path.join(self._tmp.name, "state", "update.json")
        os.makedirs(self.app)
        self.old_files = program(b"x = 1\n")
        self.old = install_initial(self.app, self.old_files)

    def updater(self, server, runner=None):
        return Updater(Api(server.url), self.app, self.state, runner=runner or FakeRunner())

    def state_data(self):
        return ctl.load_state(self.state)

    def test_downloads_only_changed_files_and_switches_atomically(self):
        new_files = program(b"x = 2\n")
        served, etags, manifest = site(new_files)
        with Served(served, etags=etags) as server:
            result = self.updater(server).check()
            hits = dict(server.hits)
        self.assertEqual(result.status, "updated")
        self.assertEqual(result.version, manifest["version"])
        self.assertEqual(result.previous, self.old)
        self.assertEqual(result.downloaded, ["tvpi/app.py"])  # the other three are copied from the running release
        self.assertEqual(result.reused, 3)
        self.assertEqual(hits.get(update.FILES_PATH + "tvpi/app.py"), 1)
        self.assertNotIn(update.FILES_PATH + "tvpi/__init__.py", hits)
        self.assertEqual(ctl.link_version(self.app, "current"), manifest["version"])
        self.assertEqual(ctl.link_version(self.app, "previous"), self.old)
        self.assertTrue(os.path.islink(os.path.join(self.app, "current")))
        self.assertEqual(sorted(name for name in os.listdir(self.app) if name.startswith(".") or name == "staging"), [])  # no temp link, no staging
        with open(os.path.join(self.app, "current", "tvpi", "app.py"), "rb") as handle:
            self.assertEqual(handle.read(), b"x = 2\n")
        self.assertEqual(os.path.realpath(os.path.join(self.app, "current", "venv")), os.path.realpath(os.path.join(self.app, "venvs", sha(REQ)[:12])))
        state = self.state_data()
        self.assertEqual(state["pending"], manifest["version"])
        self.assertEqual(state["starts"], 0)
        self.assertEqual(state["etag"], '"m1"')

    def test_etag_no_change_costs_one_small_request(self):
        served, etags, manifest = site(program(b"x = 2\n"))
        with Served(served, etags=etags) as server:
            updater = self.updater(server)
            self.assertEqual(updater.check().status, "updated")
            server.hits.clear()
            result = updater.check()
            self.assertEqual(result.status, "not-modified")
            self.assertEqual(server.hits, {update.MANIFEST_PATH: 1})  # one request, no file
            self.assertEqual(server.last_headers.get("If-None-Match"), '"m1"')
        self.assertEqual(ctl.link_version(self.app, "current"), manifest["version"])

    def test_same_version_is_remembered_without_downloads(self):
        served, etags, _ = site(self.old_files)
        with Served(served, etags=etags) as server:
            result = self.updater(server).check()
            self.assertEqual(result.status, "same")
            self.assertEqual(list(server.hits), [update.MANIFEST_PATH])
        self.assertEqual(self.state_data()["etag"], '"m1"')

    def test_changed_manifest_after_etag_is_fetched_again(self):
        served, etags, _ = site(program(b"x = 2\n"), etag='"m1"')
        with Served(served, etags=etags) as server:
            updater = self.updater(server)
            updater.check()
            second, _, manifest2 = site(program(b"x = 3\n"), etag='"m2"')
            server.files.update(second)
            server.etags[update.MANIFEST_PATH] = '"m2"'
            result = updater.check()
        self.assertEqual(result.status, "updated")
        self.assertEqual(result.version, manifest2["version"])

    def test_wrong_sha256_is_refused_and_nothing_changes(self):
        served, etags, manifest = site(program(b"x = 2\n"))
        served[update.FILES_PATH + "tvpi/app.py"] = b"x = 666  # tampered\n"
        with Served(served, etags=etags) as server:
            with self.assertRaisesRegex(UpdateError, "does not match"):
                self.updater(server).check()
        self.assertEqual(ctl.link_version(self.app, "current"), self.old)
        self.assertFalse(os.path.exists(os.path.join(self.app, "staging")))
        self.assertFalse(os.path.exists(os.path.join(self.app, "releases", manifest["version"])))
        self.assertNotIn("etag", self.state_data())  # a failed update is retried, not cached

    def test_wrong_size_is_refused(self):
        files = program(b"x = 2\n")
        served, etags, manifest = site(files)
        manifest["files"]["tvpi/app.py"]["size"] += 1
        manifest["version"] = code_version(manifest["files"])
        served[update.MANIFEST_PATH] = json.dumps(manifest).encode()
        with Served(served, etags=etags) as server:
            with self.assertRaisesRegex(UpdateError, "does not match"):
                self.updater(server).check()
        self.assertEqual(ctl.link_version(self.app, "current"), self.old)

    def test_a_file_that_does_not_compile_is_refused_and_not_tried_again(self):
        broken = program(b"def broken(:\n")
        served, etags, manifest = site(broken)
        with Served(served, etags=etags) as server:
            with self.assertRaisesRegex(UpdateError, "does not compile"):
                self.updater(server).check()
            self.assertEqual(ctl.link_version(self.app, "current"), self.old)
            self.assertIn(manifest["version"], self.state_data()["bad"])
            result = self.updater(server).check(force=False)
        self.assertEqual(result.status, "skipped")

    def test_a_manifest_with_a_path_outside_the_folder_is_refused_before_any_download(self):
        evil = make_manifest(program())
        evil["files"]["tvpi/../../etc/cron.py"] = {"sha256": "a" * 64, "size": 3}
        served = {update.MANIFEST_PATH: json.dumps(evil).encode()}
        with Served(served) as server:
            with self.assertRaisesRegex(UpdateError, "refused file name"):
                self.updater(server).check()
            self.assertEqual(list(server.hits), [update.MANIFEST_PATH])
        self.assertEqual(os.listdir(os.path.join(self.app, "releases")), [self.old])

    def test_only_https_except_for_localhost(self):
        for url in ("http://example.com", "ftp://example.com", "file:///etc", "http://192.168.1.5"):
            with self.subTest(url=url):
                with self.assertRaisesRegex(UpdateError, "https"):
                    Updater(Api(url), self.app, self.state).check()
        update.check_base_url("https://room310-booking.room310.workers.dev")
        update.check_base_url("http://127.0.0.1:8787")

    def test_a_redirect_to_another_host_is_refused(self):
        with Served({}, redirects={update.MANIFEST_PATH: "http://example.org/tv-pi/client/manifest.json"}) as server:
            with self.assertRaises(NetworkError):
                self.updater(server).check()
        self.assertEqual(ctl.link_version(self.app, "current"), self.old)

    def test_a_site_error_leaves_everything_alone(self):
        with Served({}, statuses={update.MANIFEST_PATH: 500}) as server:
            with self.assertRaises(NetworkError):
                self.updater(server).check()
        self.assertEqual(ctl.link_version(self.app, "current"), self.old)

    def test_old_releases_are_pruned_to_current_and_previous(self):
        with Served({}) as server:
            for number in range(2, 5):
                served, _, manifest = site(program(f"x = {number}\n".encode()), etag=f'"m{number}"')
                server.files.clear()
                server.files.update(served)
                server.etags[update.MANIFEST_PATH] = f'"m{number}"'
                self.updater(server).check()
        releases = sorted(os.listdir(os.path.join(self.app, "releases")))
        self.assertEqual(len(releases), 2)
        self.assertEqual(sorted([ctl.link_version(self.app, "current"), ctl.link_version(self.app, "previous")]), releases)

    def test_changed_requirements_build_a_new_environment_before_the_switch(self):
        runner = FakeRunner()
        new_req = b"pygame-ce==2.5.7 --hash=sha256:" + b"1" * 64 + b"\n"
        served, etags, manifest = site(program(b"x = 2\n", req=new_req))
        with Served(served, etags=etags) as server:
            self.updater(server, runner).check()
        flat = [" ".join(call) for call in runner.calls]
        self.assertTrue(any("-m venv" in line for line in flat))
        pip = next(line for line in flat if "pip install" in line)
        for flag in ("--require-hashes", "--only-binary=:all:", "--no-deps", "--no-cache-dir"):
            self.assertIn(flag, pip)
        self.assertTrue(any(line.endswith("-c import pygame") for line in flat))
        new_name = sha(new_req)[:12]
        self.assertTrue(os.path.exists(os.path.join(self.app, "venvs", new_name, update.VENV_OK)))
        self.assertEqual(os.path.basename(os.readlink(os.path.join(self.app, "current", "venv"))), new_name)
        # the previous release still has its own environment (rollback needs it)
        self.assertTrue(os.path.exists(os.path.join(self.app, "previous", "venv", update.VENV_OK)))

    def test_unchanged_requirements_build_nothing(self):
        runner = FakeRunner()
        served, etags, _ = site(program(b"x = 2\n"))
        with Served(served, etags=etags) as server:
            self.updater(server, runner).check()
        self.assertEqual(runner.calls, [])

    def test_a_failed_pip_run_aborts_the_update_and_removes_the_half_built_environment(self):
        runner = FakeRunner(fail_on="pip")
        new_req = b"pygame-ce==2.5.7 --hash=sha256:" + b"1" * 64 + b"\n"
        served, etags, manifest = site(program(b"x = 2\n", req=new_req))
        with Served(served, etags=etags) as server:
            with self.assertRaisesRegex(UpdateError, "python environment"):
                self.updater(server, runner).check()
        self.assertEqual(ctl.link_version(self.app, "current"), self.old)
        self.assertEqual(os.listdir(os.path.join(self.app, "venvs")), [sha(REQ)[:12]])
        self.assertFalse(os.path.exists(os.path.join(self.app, "releases", manifest["version"])))

    def test_confirm_ends_the_trial(self):
        served, etags, manifest = site(program(b"x = 2\n"))
        with Served(served, etags=etags) as server:
            updater = self.updater(server)
            updater.check()
        self.assertEqual(self.state_data()["pending"], manifest["version"])
        self.assertTrue(updater.confirm())
        self.assertIsNone(self.state_data()["pending"])
        self.assertFalse(updater.confirm())

    def test_force_installs_a_version_that_was_rolled_back(self):
        served, etags, manifest = site(program(b"x = 2\n"))
        ctl.save_state(self.state, {"bad": [manifest["version"]], "starts": 0})
        with Served(served, etags=etags) as server:
            self.assertEqual(self.updater(server).check().status, "skipped")
            self.assertEqual(self.updater(server).check(force=True).status, "updated")
        self.assertNotIn(manifest["version"], self.state_data()["bad"])


class CtlTests(unittest.TestCase):
    """The rollback logic that survives a broken program (tv-pi/ctl.py)."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.app = os.path.join(self._tmp.name, "app")
        self.state = os.path.join(self._tmp.name, "state", "update.json")
        os.makedirs(self.app)
        self.v1 = install_initial(self.app, program(b"x = 1\n"))
        self.v2 = install_initial(self.app, program(b"x = 2\n"))  # current now points at v2
        ctl.set_link(self.app, "previous", self.v1)

    def new_release_pending(self):
        ctl.save_state(self.state, {"pending": self.v2, "starts": 0, "bad": []})

    def test_a_normal_start_changes_nothing(self):
        self.assertEqual(ctl.before_start(self.app, self.state), "normal start")
        self.assertFalse(os.path.exists(self.state))

    def test_three_failed_starts_in_a_row_roll_back_on_the_fourth(self):
        self.new_release_pending()
        for expected in (1, 2, 3):
            ctl.before_start(self.app, self.state)  # the new release is started and crashes
            self.assertEqual(ctl.load_state(self.state)["starts"], expected)
            self.assertEqual(ctl.link_version(self.app, "current"), self.v2)
        message = ctl.before_start(self.app, self.state)  # systemd tries again: ctl goes back first
        self.assertIn("rolled back", message)
        self.assertEqual(ctl.link_version(self.app, "current"), self.v1)
        self.assertEqual(ctl.link_version(self.app, "previous"), self.v2)
        state = ctl.load_state(self.state)
        self.assertIsNone(state["pending"])
        self.assertEqual(state["starts"], 0)
        self.assertEqual(state["bad"], [self.v2])
        self.assertEqual(ctl.before_start(self.app, self.state), "normal start")

    def test_a_healthy_minute_confirms_and_cancels_the_count(self):
        self.new_release_pending()
        ctl.before_start(self.app, self.state)
        ctl.before_start(self.app, self.state)
        updater = Updater(Api("https://example.org"), self.app, self.state)
        self.assertTrue(updater.confirm())
        for _ in range(10):  # later crashes, hangs and reboots never roll back a confirmed release
            self.assertEqual(ctl.before_start(self.app, self.state), "normal start")
        self.assertEqual(ctl.link_version(self.app, "current"), self.v2)

    def test_pending_for_another_release_is_ignored(self):
        ctl.save_state(self.state, {"pending": "f" * 12, "starts": 9, "bad": []})
        self.assertEqual(ctl.before_start(self.app, self.state), "normal start")
        self.assertEqual(ctl.link_version(self.app, "current"), self.v2)

    def test_no_previous_release_means_no_rollback_and_the_count_resets(self):
        os.remove(os.path.join(self.app, "previous"))
        self.new_release_pending()
        for _ in range(3):
            ctl.before_start(self.app, self.state)
        message = ctl.before_start(self.app, self.state)
        self.assertIn("no previous release", message)
        self.assertEqual(ctl.link_version(self.app, "current"), self.v2)
        self.assertIsNone(ctl.load_state(self.state)["pending"])

    def test_rollback_by_hand(self):
        old, new = ctl.rollback(self.app, self.state)
        self.assertEqual((old, new), (self.v2, self.v1))
        self.assertEqual(ctl.link_version(self.app, "current"), self.v1)
        self.assertEqual(ctl.link_version(self.app, "previous"), self.v2)
        self.assertIn(self.v2, ctl.load_state(self.state)["bad"])
        old, new = ctl.rollback(self.app, self.state)  # and forward again
        self.assertEqual(ctl.link_version(self.app, "current"), self.v2)

    def test_rollback_without_previous_says_so(self):
        os.remove(os.path.join(self.app, "previous"))
        with self.assertRaisesRegex(RuntimeError, "no previous"):
            ctl.rollback(self.app, self.state)

    def test_version_text_names_both_releases_and_the_trial(self):
        self.new_release_pending()
        ctl.before_start(self.app, self.state)
        text = ctl.describe(self.app, self.state)
        self.assertIn(self.v2, text)
        self.assertIn(self.v1, text)
        self.assertIn("1 of 3", text)
        self.assertIn("(program 1)", text)

    def test_version_says_so_when_the_private_state_folder_cannot_be_read(self):
        self.new_release_pending()
        folder = os.path.dirname(self.state)
        os.chmod(folder, 0)
        self.addCleanup(os.chmod, folder, 0o700)
        if os.access(folder, os.R_OK | os.X_OK):
            self.skipTest("running as root: the folder stays readable")
        text = ctl.describe(self.app, self.state)
        self.assertIn("state     unknown", text)
        self.assertIn(self.v2, text)

    def test_state_written_by_the_updater_is_what_ctl_reads(self):
        served, etags, manifest = site(program(b"x = 3\n"))
        with Served(served, etags=etags) as server:
            Updater(Api(server.url), self.app, self.state, runner=FakeRunner()).check()
        self.assertEqual(ctl.load_state(self.state)["pending"], manifest["version"])
        self.assertIn("first checks", ctl.before_start(self.app, self.state))


class AppUpdateTests(unittest.TestCase):
    """How the display loop uses the updater (no display needed)."""

    def make_app(self):
        from tvpi.app import App
        from tvpi.artstore import ArtStore
        from tvpi.net import TokenStore

        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.now = 1000.0

        class FakeUpdater:
            confirmed = 0

            def confirm(self_inner):
                self_inner.confirmed += 1
                return True

        self.updater = FakeUpdater()
        app = App(
            Api("https://example.org", "t" * 32), TokenStore(os.path.join(self.tmp.name, "token")), ArtStore(os.path.join(self.tmp.name, "art")),
            lambda: None, lambda: None, lambda rects: None, monotonic=lambda: self.now, updater=self.updater,
        )
        self.requests = []
        app.request = lambda job: self.requests.append(job)
        return app

    def test_a_new_program_stops_the_loop_so_systemd_starts_it(self):
        app = self.make_app()
        app.clock.set("2026-12-10", 4 * 3600)
        app.on_update(True, update.UpdateResult("updated", "a" * 12, "b" * 12))
        self.assertTrue(app.stop_flag)
        self.assertTrue(app.exit_for_update)

    def test_an_unchanged_site_keeps_running(self):
        app = self.make_app()
        app.clock.set("2026-12-10", 4 * 3600)
        app.on_update(True, update.UpdateResult("not-modified", "a" * 12))
        self.assertFalse(app.stop_flag)
        self.assertEqual(app.update_checked_on, "2026-12-10")

    def test_daily_check_happens_once_between_03_and_07_rome(self):
        app = self.make_app()
        app.clock.set("2026-12-10", 2 * 3600 + 59 * 60)
        app.maybe_update()
        self.assertEqual(self.requests, [])  # before 03:00
        app.clock.set("2026-12-10", 4 * 3600)
        app.maybe_update()
        self.assertEqual(self.requests, ["update"])
        app.on_update(True, update.UpdateResult("not-modified", "a" * 12))
        app.maybe_update()
        self.assertEqual(self.requests, ["update"])  # done for today
        app.clock.set("2026-12-10", 8 * 3600)
        app.update_checked_on = None
        app.maybe_update()
        self.assertEqual(self.requests, ["update"])  # office hours: never
        app.clock.set("2026-12-11", 3 * 3600)
        app.update_checked_on = "2026-12-10"
        app.maybe_update()
        self.assertEqual(self.requests, ["update", "update"])  # next morning

    def test_a_failed_check_is_retried_a_few_times_then_waits_for_the_next_day(self):
        from tvpi import config

        app = self.make_app()
        app.clock.set("2026-12-10", 4 * 3600)
        for attempt in range(1, config.UPDATE_RETRIES + 1):
            app.on_update(False, NetworkError("offline"))
            if attempt < config.UPDATE_RETRIES:
                self.assertEqual(app.next_update_attempt, self.now + config.UPDATE_RETRY_SECONDS)
        self.assertEqual(app.next_update_attempt, 0.0)
        self.assertEqual(app.update_checked_on, "2026-12-10")
        self.assertFalse(app.stop_flag)

    def test_a_new_program_is_confirmed_after_a_minute_of_running(self):
        from tvpi import config

        app = self.make_app()
        app.clock.set("2026-12-10", 12 * 3600)
        app.tick()
        self.assertEqual(self.updater.confirmed, 0)
        self.now += config.CONFIRM_SECONDS + 1
        app.tick()
        app.tick()
        self.assertEqual(self.updater.confirmed, 1)

    def test_a_pinned_clock_never_updates(self):
        from tvpi.app import App
        from tvpi.artstore import ArtStore
        from tvpi.net import TokenStore

        with tempfile.TemporaryDirectory() as folder:
            app = App(Api("https://example.org"), TokenStore(os.path.join(folder, "t")), ArtStore(folder), lambda: None, lambda: None, lambda r: None, pinned=True, updater=object())
        self.assertIsNone(app.updater)


if __name__ == "__main__":
    unittest.main()
