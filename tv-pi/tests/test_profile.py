"""The display's cost: frame budgets, small dirty rectangles and the `--profile` meter.

Needs pygame (SDL dummy driver). The busy-day test simulates a whole minute of the worst case:
ten seated people, two visitors walking and the December snow, and counts the pixels the client asks
SDL to push. It must stay far below full-frame updates."""
import os
import tempfile
import unittest
from unittest import mock

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

try:
    import pygame
except ImportError:  # pragma: no cover
    pygame = None

from tvpi.profile import Profile

from .helpers import ART_DIR

PEOPLE = ["andrea", "chiara", "elia", "francesco", "lorenzo", "marco", "matteo", "saverio", "taha", "vladimiro"]
ROSTER = [{"seat": i + 1, "name": p.title(), "sprite": p, "from": 8, "to": 19} for i, p in enumerate(PEOPLE)]
PAYLOAD = {
    "v": 1, "version": 7, "serverTime": "2026-12-10T11:00:00Z", "date": "2026-12-10", "seconds": 11 * 3600,
    "phase": "open", "open": [7, 19], "next": "2026-12-11", "closed": None, "roster": ROSTER,
    "nextRoster": [ROSTER[0]],
}


class _Token:
    def load(self):
        return "t" * 32


@unittest.skipIf(pygame is None, "pygame is not installed")
class CostTests(unittest.TestCase):
    def make_app(self, animate=True, profile=None):
        from tvpi.app import App
        from tvpi.artstore import ArtStore
        from tvpi.net import Api, TokenStore

        if not os.path.exists(os.path.join(ART_DIR, "layout.json")):
            self.skipTest("no art")
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.now = 1000.0
        self.flips = []
        pygame.display.init()
        screen = pygame.display.set_mode((1280, 1024))

        def flip(rects):
            self.flips.append(list(rects))

        app = App(
            Api("https://example.org", "t" * 32), TokenStore(os.path.join(self.tmp.name, "token")), ArtStore(ART_DIR),
            lambda: screen, lambda: None, flip, pinned=True, monotonic=lambda: self.now, animate=animate,
            profile=profile,
        )
        app.request = lambda job: None
        app.payload = dict(PAYLOAD)
        app.unpaired = False
        app.reload_art()
        app.visits_date = "2026-12-10"
        app.visits = []
        app.clock.set("2026-12-10", 11 * 3600)
        app.next_pi_fetch = app.next_version_poll = app.next_unpaired_check = 10 ** 12
        app.tick()
        self.flips.clear()
        return app

    def advance(self, app, seconds):
        start = self.now
        while self.now - start < seconds:
            wait = min(app.timeout(), seconds - (self.now - start))
            self.now += max(0.001, wait)
            app.tick()

    def test_a_busy_minute_pushes_far_less_than_full_frames(self):
        profile = Profile(60)
        app = self.make_app(profile=profile)
        # The two visitors walk in, stand and walk out in the worst case of a December day.
        app.start_visit({"id": "v1", "key": "desensi", "name": "De Sensi", "stay": 8}, 6, [])
        app.start_visit({"id": "v2", "key": "pontarelli", "name": "Pontarelli", "stay": 8}, 9, [])
        profile.frames = profile.pixels = profile.full_frames = 0
        self.advance(app, 60)
        pushed = profile.pixels / 60.0
        budget = 0.08 * 1280 * 1024 * 6
        self.assertLess(pushed, budget, f"{pushed:.0f} px/s is not below {budget:.0f} px/s")
        self.assertGreater(profile.frames, 100)  # the room really moved
        self.assertLess(profile.frames / 60.0, 12.5)  # walkers' budget, never ANIM_FPS or more

    def test_idle_loops_never_go_above_six_frames_a_second(self):
        profile = Profile(20)
        app = self.make_app(profile=profile)
        profile.frames = profile.pixels = profile.full_frames = 0
        self.advance(app, 20)
        fps = profile.frames / 20.0
        self.assertGreater(fps, 0)
        self.assertLessEqual(fps, 6.1)
        self.assertTrue(all(r for r in self.flips))  # only small rectangles, never a full flip

    def test_a_still_room_pushes_nothing(self):
        profile = Profile(20)
        app = self.make_app(animate=False, profile=profile)
        app.clock.set("2026-12-10", 11 * 3600 + 30)  # inside the minute: the clock does not change
        app.tick()
        profile.frames = profile.pixels = profile.full_frames = 0
        self.advance(app, 20)
        self.assertEqual(profile.frames, 0)
        self.assertEqual(self.flips, [])
        self.assertGreaterEqual(app.timeout(), 5)  # it sleeps until the next minute or watchdog

    def test_no_full_screen_surface_is_allocated_per_frame(self):
        app = self.make_app()
        app.start_visit({"id": "v1", "key": "desensi", "name": "De Sensi", "stay": 8}, 6, [])
        made = []
        real = pygame.Surface

        def factory(size, *args, **kwargs):
            made.append(tuple(size))
            return real(size, *args, **kwargs)

        with mock.patch.object(pygame, "Surface", side_effect=factory):
            self.advance(app, 12)
        self.assertTrue(made)  # idle patches and/or scaled walkers were allocated
        self.assertNotIn((1280, 1024), made)


class ProfileMeterTests(unittest.TestCase):
    class Rect:
        def __init__(self, x, y, width, height):
            self.x, self.y, self.width, self.height = x, y, width, height
            self.right, self.bottom = x + width, y + height

    def test_partial_and_full_frames_are_counted(self):
        profile = Profile(1)
        profile.frame([self.Rect(0, 0, 10, 10), self.Rect(5, 5, 10, 10)], (1280, 1024))
        profile.frame([], (1280, 1024))
        self.assertEqual(profile.frames, 2)
        self.assertEqual(profile.full_frames, 1)
        self.assertEqual(profile.pixels, 175 + 1280 * 1024)  # overlapping 5 px counted once

    def test_the_summary_names_every_number(self):
        profile = Profile(1)
        profile.frame([], (1280, 1024))
        text = profile.summary(10.0, 11.0)
        for part in ("fps", "px/s", "cpu", "rss", "peak"):
            self.assertIn(part, text)


if __name__ == "__main__":
    unittest.main()
