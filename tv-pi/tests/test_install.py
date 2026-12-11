"""The one-line installer, run piped (`curl ... | sh`) against a local fake site, into a throw-away root folder
(INSTALL_ROOT), as an ordinary user: no packages, users or systemd are touched. The client files come from the real
build script (scripts/tv-pi/build-client.mjs), so this also checks the node and the sh sides agree."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest

import ctl

from .helpers import Served

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BUILD = os.path.join(REPO, "scripts", "tv-pi", "build-client.mjs")


def read(path: str, mode: str = "r"):
    with open(path, mode) as handle:
        return handle.read()


def have(command: str) -> bool:
    return shutil.which(command) is not None


def build_site(root: str, out: str) -> dict:
    """Run the real build script for the sources under `root`; returns {url path: bytes} of the published folder."""
    code = (
        "import {buildClient} from %s; buildClient({root: %s, outDir: %s});"
        % (json.dumps("file://" + BUILD), json.dumps(root), json.dumps(out))
    )
    subprocess.run(["node", "--input-type=module", "-e", code], check=True, capture_output=True)
    served = {}
    for folder, _, names in os.walk(out):
        for name in names:
            path = os.path.join(folder, name)
            with open(path, "rb") as handle:
                served["/" + os.path.relpath(path, out).replace(os.sep, "/")] = handle.read()
    return served


def copy_sources(target: str, app_edit: bytes = None) -> None:
    os.makedirs(os.path.join(target, "tv-pi"))
    shutil.copytree(os.path.join(REPO, "tv-pi", "tvpi"), os.path.join(target, "tv-pi", "tvpi"), ignore=shutil.ignore_patterns("__pycache__"))
    for name in ("ctl.py", "install.sh", "room310-tv.service", "room310-tv.sh", "README.md", "requirements.txt"):
        shutil.copy(os.path.join(REPO, "tv-pi", name), os.path.join(target, "tv-pi", name))
    if app_edit is not None:
        with open(os.path.join(target, "tv-pi", "tvpi", "app.py"), "ab") as handle:
            handle.write(app_edit)


@unittest.skipUnless(have("node") and have("curl") and have("sha256sum"), "node, curl and sha256sum are needed")
class PipedInstall(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = self._tmp.name
        self.root = os.path.join(self.tmp, "root")
        os.makedirs(self.root)
        self.src = os.path.join(self.tmp, "src1")
        copy_sources(self.src)
        self.served = build_site(self.src, os.path.join(self.tmp, "site1"))

    def install(self, served, args=(), family="rocky rhel centos fedora", root=None):
        """curl <site>/tv-pi/install.sh | sh -s -- <args>, the way the one-liner runs it."""
        with Served(served) as server:
            env = dict(os.environ, INSTALL_ROOT=root or self.root, INSTALL_OS=family, ROOM310_URL=server.url)
            script = subprocess.run(["curl", "-fsS", server.url + "/tv-pi/install.sh"], capture_output=True, check=True).stdout
            return subprocess.run(["sh", "-s", "--", *args], input=script, env=env, capture_output=True, timeout=120)

    def p(self, *parts):
        return os.path.join(self.root, *parts)

    def test_the_script_is_posix_sh(self):
        for name in ("install.sh", "room310-tv.sh"):
            result = subprocess.run(["sh", "-n", os.path.join(REPO, "tv-pi", name)], capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
        if have("shellcheck"):
            result = subprocess.run(["shellcheck", "-s", "sh", os.path.join(REPO, "tv-pi", "install.sh"), os.path.join(REPO, "tv-pi", "room310-tv.sh")], capture_output=True)
            self.assertEqual(result.returncode, 0, result.stdout.decode())

    def test_installs_the_client_from_the_site_even_when_piped(self):
        result = self.install(self.served)
        self.assertEqual(result.returncode, 0, result.stderr.decode() + result.stdout.decode())
        out = result.stdout.decode()
        self.assertIn("sudo room310-tv pair", out)
        self.assertIn("sudo systemctl enable --now room310-tv", out)
        manifest = json.loads(self.served["/tv-pi/client/manifest.json"])
        version = manifest["version"]
        app = self.p("opt", "room310-tv", "app")
        self.assertEqual(ctl.link_version(app, "current"), version)
        for name, info in manifest["files"].items():
            if name == "requirements.txt" or name.startswith("tvpi/"):
                with open(os.path.join(app, "current", name), "rb") as handle:
                    import hashlib

                    self.assertEqual(hashlib.sha256(handle.read()).hexdigest(), info["sha256"])
        self.assertTrue(os.path.islink(os.path.join(app, "current", "venv")))
        self.assertTrue(os.path.exists(self.p("opt", "room310-tv", "ctl.py")))
        wrapper = self.p("usr", "local", "bin", "room310-tv")
        self.assertTrue(os.access(wrapper, os.X_OK))
        unit = read(self.p("etc", "systemd", "system", "room310-tv.service"))
        self.assertIn("ExecStartPre=-/usr/bin/python3 /opt/room310-tv/ctl.py before-start", unit)
        self.assertIn("/opt/room310-tv/app/current/venv/bin/python", unit)
        self.assertTrue(os.path.exists(self.p("etc", "default", "room310-tv")))
        self.assertFalse(os.path.exists(self.p("etc", "systemd", "journald.conf.d")))  # volatile journal stays opt-in
        self.assertFalse(os.path.exists(self.p("etc", "udev")))
        # the version command works straight away
        env = dict(os.environ, ROOM310_APP=app, ROOM310_STATE=self.p("var", "lib", "room310-tv"))
        text = subprocess.run(["python3", self.p("opt", "room310-tv", "ctl.py"), "version"], env=env, capture_output=True).stdout.decode()
        self.assertIn(version, text)

    def test_installs_on_debian_too(self):
        result = self.install(self.served, family="debian")
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertIn("(debian)", result.stdout.decode())

    def test_refuses_an_unknown_system(self):
        result = self.install(self.served, family="arch")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Unsupported system", result.stderr.decode())
        self.assertFalse(os.path.exists(self.p("opt")))

    def test_running_it_again_changes_nothing(self):
        self.install(self.served)
        result = self.install(self.served)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertIn("already in place", result.stdout.decode())
        app = self.p("opt", "room310-tv", "app")
        self.assertEqual(os.listdir(os.path.join(app, "releases")), [ctl.link_version(app, "current")])
        self.assertIsNone(ctl.link_version(app, "previous"))

    def test_upgrade_in_place_keeps_token_and_art_and_the_old_release_for_rollback(self):
        self.install(self.served)
        token = self.p("var", "lib", "room310-tv", "token")
        os.makedirs(self.p("var", "lib", "room310-tv", "art"))
        with open(token, "w") as handle:
            handle.write("t" * 32)
        old = ctl.link_version(self.p("opt", "room310-tv", "app"), "current")
        # legacy layout of the first installer
        os.makedirs(self.p("opt", "room310-tv", "tvpi"))
        src2 = os.path.join(self.tmp, "src2")
        copy_sources(src2, app_edit=b"\n# a newer program\n")
        served2 = build_site(src2, os.path.join(self.tmp, "site2"))
        result = self.install(served2)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        app = self.p("opt", "room310-tv", "app")
        new = ctl.link_version(app, "current")
        self.assertNotEqual(new, old)
        self.assertEqual(ctl.link_version(app, "previous"), old)
        self.assertTrue(os.path.exists(token))
        self.assertTrue(os.path.isdir(self.p("var", "lib", "room310-tv", "art")))
        self.assertFalse(os.path.exists(self.p("opt", "room310-tv", "tvpi")))
        self.assertEqual(sorted(os.listdir(os.path.join(app, "releases"))), sorted([old, new]))
        # and a by-hand rollback goes back to the first release
        ctl.rollback(app, self.p("var", "lib", "room310-tv", "update.json"))
        self.assertEqual(ctl.link_version(app, "current"), old)

    def test_a_wrong_sha256_stops_the_install_before_anything_is_written(self):
        tampered = dict(self.served)
        tampered["/tv-pi/client/files/tvpi/app.py"] = b"print('owned')\n"
        result = self.install(tampered)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("sha256 mismatch for tvpi/app.py", result.stderr.decode())
        self.assertFalse(os.path.exists(self.p("opt")))
        self.assertFalse(os.path.exists(self.p("usr")))

    def test_a_path_outside_the_client_folder_in_the_list_is_refused(self):
        for bad in ("../../etc/passwd", "/etc/passwd", "tvpi/../../x.py", "tvpi/sub/x.py"):
            with self.subTest(path=bad):
                served = dict(self.served)
                lines = served["/tv-pi/client/manifest.sha256"].decode().splitlines()
                lines.insert(2, "a" * 64 + "  " + bad)
                served["/tv-pi/client/manifest.sha256"] = ("\n".join(lines) + "\n").encode()
                result = self.install(served)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Refused file name", result.stderr.decode())
                self.assertFalse(os.path.exists(self.p("opt")))

    def test_an_incomplete_list_is_refused(self):
        served = dict(self.served)
        lines = [line for line in served["/tv-pi/client/manifest.sha256"].decode().splitlines() if "ctl.py" not in line]
        served["/tv-pi/client/manifest.sha256"] = ("\n".join(lines) + "\n").encode()
        result = self.install(served)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("incomplete", result.stderr.decode())

    def test_plain_http_is_refused_except_for_localhost(self):
        env = dict(os.environ, INSTALL_ROOT=self.root, INSTALL_OS="rocky rhel", ROOM310_URL="http://example.com")
        script = read(os.path.join(REPO, "tv-pi", "install.sh"), "rb")
        result = subprocess.run(["sh", "-s"], input=script, env=env, capture_output=True, timeout=60)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("https", result.stderr.decode())

    def test_dry_run_prints_the_actions_and_changes_nothing(self):
        result = self.install(self.served, args=("--dry-run",))
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        out = result.stdout.decode()
        self.assertIn("Dry run: nothing will be changed.", out)
        self.assertIn("dry-run: ", out)
        self.assertIn("all sha256 correct", out)  # the downloads are still checked
        self.assertEqual(os.listdir(self.root), [])

    def test_opt_in_switches(self):
        result = self.install(self.served, args=("--volatile-journal", "--power-udev"))
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertIn("Storage=volatile", read(self.p("etc", "systemd", "journald.conf.d", "room310-tv.conf")))
        self.assertIn("chmod g+w", read(self.p("etc", "udev", "rules.d", "90-room310-tv.rules")))

    def test_unknown_option_is_an_error(self):
        result = self.install(self.served, args=("--nope",))
        self.assertEqual(result.returncode, 2)


if __name__ == "__main__":
    unittest.main()
