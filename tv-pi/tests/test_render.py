"""Drawing and the whole client against a fake server. Needs pygame (python3-pygame on the Pi);
the SDL dummy driver is used, so nothing opens a window."""
import json
import os
import tempfile
import unittest

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

try:
    import pygame
except ImportError:  # pragma: no cover
    pygame = None

from tvpi.layout import Layout

from .helpers import ART_DIR, Served

TOKEN = "b" * 32
ROSTER = [
    {"seat": 1, "name": "Lorenzo", "sprite": "lorenzo", "from": 8, "to": 20},
    {"seat": 3, "name": "Someone New", "sprite": "guest", "from": 8, "to": 20},
    {"seat": 6, "name": "Matteo", "sprite": "matteo", "from": 9, "to": 14},
]


def make_view(**extra):
    from tvpi import summary
    from tvpi.render import View

    present = summary.who_is_in(ROSTER, 11)
    fields = dict(
        date="2026-12-10", hour=11, clock="11:00", long_date="Thursday 10 December", roster=ROSTER, present=present,
        free=summary.free_seat_count(ROSTER, 11), december=True, first_hour=7, end_hour=19,
    )
    fields.update(extra)
    return View(**fields)


@unittest.skipIf(pygame is None, "pygame is not installed")
class RenderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pygame.display.init()
        pygame.font.init()

    def render(self, width, height, **extra):
        from tvpi.render import Scene

        layout = Layout.load(os.path.join(ART_DIR, "layout.json"))
        screen = pygame.display.set_mode((width, height))
        scene = Scene(ART_DIR, layout, (width, height))
        scene.ui.draw_day(screen, make_view(**extra))
        return screen, scene, layout

    def test_the_monitor_sizes_draw_a_full_day_screen(self):
        for size in ((1024, 768), (1280, 1024), (1920, 1080)):
            with self.subTest(size=size):
                screen, scene, _ = self.render(*size)
                self.assertEqual(screen.get_size(), size)
                colours = {tuple(screen.get_at((x, y)))[:3] for x in range(0, size[0], 7) for y in range(0, size[1], 7)}
                self.assertGreater(len(colours), 20)  # a picture, not a flat colour
                names = {name for name, _ in scene.ui.claims}
                self.assertEqual(names, {"clock", "today"})  # exactly two panels

    def test_the_room_is_as_large_as_the_round_two_mockup(self):
        for size, min_share in (((1024, 768), 0.93), ((1280, 1024), 0.88), ((1920, 1080), 0.93)):
            with self.subTest(size=size):
                _, scene, _ = self.render(*size)
                self.assertGreaterEqual(scene.m.box.height / size[1], min_share)
                self.assertLessEqual(scene.m.box.right, size[0])
                self.assertLessEqual(scene.m.box.bottom, size[1])

    def test_full_hd_draws_the_art_pixel_perfect(self):
        _, scene, _ = self.render(1920, 1080)
        self.assertEqual(scene.m.k, 1.0)

    def test_the_panels_never_cover_a_person(self):
        for size in ((1024, 768), (1280, 1024), (1920, 1080)):
            with self.subTest(size=size):
                _, scene, _ = self.render(*size)
                for name, area in scene.ui.claims:
                    for placed in scene.placed:
                        # the sprite rectangle includes some desk; the person is its middle part
                        core = placed.rect.inflate(-placed.rect.width // 3, -placed.rect.height // 3)
                        self.assertFalse(area.colliderect(core), f"{name} covers seat {placed.seat} at {size}")

    def test_offline_mark_changes_the_picture(self):
        online, scene, _ = self.render(1024, 768)
        before = pygame.image.tobytes(online, "RGB")  # the display surface is shared: copy before drawing again
        offline, _, _ = self.render(1024, 768, offline=True)
        self.assertNotEqual(before, pygame.image.tobytes(offline, "RGB"))

    def test_people_are_drawn_on_their_seats(self):
        screen, scene, layout = self.render(1024, 768)
        placed = {p.seat for p in scene.placed}
        self.assertEqual(placed, {1, 3, 6})
        rect = scene.placed[0].rect
        with_people = pygame.image.tobytes(screen.subsurface(rect), "RGB")  # the display surface is shared
        empty, _, _ = self.render(1024, 768, present=[], roster=[], free=10)
        without = pygame.image.tobytes(empty.subsurface(rect), "RGB")
        self.assertNotEqual(with_people, without)

    def test_unknown_look_uses_the_guest_sprite(self):
        _, scene, _ = self.render(1024, 768)
        known = scene.seat_sprite("guest", 3, 11)
        unknown = scene.seat_sprite("nobody-has-this-key", 3, 11)
        self.assertIsNotNone(known)
        self.assertEqual(known[1], unknown[1])
        self.assertEqual(known[0].get_size(), unknown[0].get_size())

    def test_light_changes_with_the_hour(self):
        _, scene, _ = self.render(1024, 768)
        first = pygame.image.tobytes(scene.seat_sprite("lorenzo", 1, 8)[0].copy().convert(), "RGB")
        second = pygame.image.tobytes(scene.seat_sprite("lorenzo", 1, 18)[0].copy().convert(), "RGB")
        self.assertNotEqual(first, second)

    def test_a_walking_visitor_redraws_only_a_small_area_and_goes_away_cleanly(self):
        from tvpi.walk import Visit

        screen, scene, layout = self.render(1024, 768)
        reference = pygame.image.tobytes(screen, "RGB")
        entry = layout.path_for(6)
        visit = Visit("desensi", [(p["x"], p["z"]) for p in entry["path"]], (entry["look"]["x"], entry["look"]["z"]), 20)
        pose = visit.pose(1.0 + visit.walk_in / 2)
        self.assertEqual(pose.state, "walking-in")
        rects = scene.paint(screen, [], [("desensi", "De Sensi", pose)])
        self.assertTrue(rects)
        panel_area = scene.m.panel.width * scene.m.panel.height
        self.assertLess(sum(r.width * r.height for r in rects), panel_area / 4)
        self.assertNotEqual(reference, pygame.image.tobytes(screen, "RGB"))
        scene.paint(screen, [], [])  # he has left: the room is restored exactly
        self.assertEqual(reference, pygame.image.tobytes(screen, "RGB"))


@unittest.skipIf(pygame is None, "pygame is not installed")
class ClosedScreenRenderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pygame.display.init()
        pygame.font.init()

    def draw(self, size, **extra):
        from tvpi.render import DIM_NIGHT, Scene, View

        layout = Layout.load(os.path.join(ART_DIR, "layout.json"))
        screen = pygame.display.set_mode(size)
        scene = Scene(ART_DIR, layout, size)
        fields = dict(
            date="2026-12-10", hour=22, clock="22:00", long_date="Thursday 10 December", roster=ROSTER[:1], present=[], free=0,
            title="FRIDAY 11", pill="next day", ribbon="CLOSED FOR TODAY", dim=DIM_NIGHT, first_hour=7, end_hour=19, show_now=False,
        )
        fields.update(extra)
        scene.ui.draw_day(screen, View(**fields))
        return screen, scene

    def test_a_night_screen_is_dimmer_than_the_day_and_has_no_people(self):
        day = pygame.Surface((1280, 1024))
        screen, scene = self.draw((1280, 1024), dim=None)
        day.blit(screen, (0, 0))
        night, scene = self.draw((1280, 1024))
        room = scene.m.box.inflate(-scene.m.box.width // 2, -scene.m.box.height // 2)

        def brightness(surface):
            return sum(sum(surface.get_at((x, y))[:3]) for x in range(room.x, room.right, 9) for y in range(room.y, room.bottom, 9))

        self.assertLess(brightness(night), brightness(day) * 0.85)
        self.assertEqual(scene.placed, [])

    def test_ribbon_and_empty_day_have_their_own_text(self):
        full, _ = self.draw((1280, 1024))
        before = pygame.image.tobytes(full, "RGB")
        other, _ = self.draw((1280, 1024), ribbon="WEEKEND", roster=[], title="MONDAY 14")
        self.assertNotEqual(before, pygame.image.tobytes(other, "RGB"))

    def test_the_two_panels_stay_off_the_desks_at_night_too(self):
        for size in ((1280, 1024), (1920, 1080)):
            with self.subTest(size=size):
                _, scene = self.draw(size)
                self.assertEqual({name for name, _ in scene.ui.claims}, {"clock", "today"})


@unittest.skipIf(pygame is None, "pygame is not installed")
class ClientEndToEnd(unittest.TestCase):
    def test_pairs_syncs_art_and_draws_the_day(self):
        from tvpi import __main__ as entry

        served = {"/api/version": b'{"v": 7}'}
        served["/api/tv/pi"] = json.dumps(
            {"v": 1, "version": 7, "serverTime": "2026-12-10T10:00:00Z", "date": "2026-12-10", "seconds": 39600, "phase": "open", "open": [8, 20], "next": "2026-12-11",
             "closed": None, "roster": ROSTER, "nextRoster": []}
        ).encode()
        for name in os.listdir(ART_DIR):
            with open(os.path.join(ART_DIR, name), "rb") as handle:
                served[f"/tv-pi/{name}"] = handle.read()
        with tempfile.TemporaryDirectory() as folder, Served(served) as server:
            token = os.path.join(folder, "token")
            with open(token, "w") as handle:
                handle.write(TOKEN + "\n")
            os.chmod(token, 0o600)
            shot = os.path.join(folder, "shot.png")
            code = entry.main(
                ["run", "--url", server.url, "--token", token, "--art", os.path.join(folder, "art"), "--size", "1024x768",
                 "--at", "2026-12-10T11:00", "--snapshot", f"{shot}:3", "--exit-after", "4"]
            )
            self.assertEqual(code, 0)
            self.assertTrue(os.path.exists(os.path.join(folder, "art", "manifest.json")))
            self.assertTrue(os.path.exists(shot))
            image = pygame.image.load(shot)
            self.assertEqual(image.get_size(), (1024, 768))
            self.assertEqual(server.last_headers.get("Cookie") is not None, True)


@unittest.skipIf(pygame is None, "pygame is not installed")
class MonitorStaysOnTests(unittest.TestCase):
    """The owner's decision: nights, weekends and closed days never switch the monitor off."""

    PAYLOAD = {
        "v": 1, "version": 7, "serverTime": "2026-12-10T10:00:00Z", "date": "2026-12-10", "seconds": 11 * 3600, "phase": "open",
        "open": [7, 19], "next": "2026-12-11", "closed": None, "roster": ROSTER, "nextRoster": [ROSTER[0]],
    }

    def make_app(self):
        from tvpi.app import App
        from tvpi.artstore import ArtStore
        from tvpi.net import Api, TokenStore

        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.events = []
        self.flips = 0

        def open_display():
            self.events.append("open")
            return pygame.display.set_mode((1280, 1024))

        def close_display():
            self.events.append("close")

        def flip(rects):
            self.flips += 1

        app = App(
            Api("https://example.org", "t" * 32), TokenStore(os.path.join(self.tmp.name, "token")), ArtStore(ART_DIR),
            open_display, close_display, flip, pinned=True,
        )
        app.request = lambda job: None
        app.payload = dict(self.PAYLOAD)
        app.unpaired = False
        app.reload_art()
        return app

    def run_through(self, app, date, times):
        for seconds in times:
            app.clock.set(date, seconds)
            app.tick()

    def test_the_program_has_no_power_control(self):
        import inspect

        from tvpi import app as app_module

        self.assertNotIn("power", inspect.signature(app_module.App.__init__).parameters)
        self.assertFalse(hasattr(app_module.App, "screen_down"))
        self.assertFalse(hasattr(app_module.App, "go_dark"))

    def test_a_whole_day_never_closes_the_display(self):
        app = self.make_app()
        for seconds in (3 * 3600, 6 * 3600 + 59 * 60, 7 * 3600, 11 * 3600, 18 * 3600 + 59 * 60, 19 * 3600, 22 * 3600, 23 * 3600 + 3599):
            app.clock.set("2026-12-10", seconds)
            app.tick()
            self.assertTrue(app.screen_on, f"screen off at {seconds}")
            self.assertNotEqual(app.drawn_state, "off")
        self.assertEqual(self.events, ["open"])  # opened once, never closed or reopened
        app.shutdown()  # only the program ending gives the display back

    def test_the_screen_kind_follows_the_clock(self):
        app = self.make_app()
        states = {}
        for label, date, seconds in (
            ("night", "2026-12-10", 22 * 3600), ("before", "2026-12-10", 5 * 3600), ("open", "2026-12-10", 11 * 3600),
        ):
            app.clock.set(date, seconds)
            app.tick()
            states[label] = app.drawn_state
        self.assertEqual(states, {"night": "after", "before": "before", "open": "day"})

    def test_a_weekend_and_a_closed_day_draw_their_own_screen(self):
        app = self.make_app()
        app.payload = dict(self.PAYLOAD, date="2026-12-12", phase="closed", roster=[], next="2026-12-14")
        app.clock.set("2026-12-12", 11 * 3600)
        app.tick()
        self.assertEqual(app.drawn_state, "weekend")
        app.payload = dict(self.PAYLOAD, date="2026-12-08", phase="closed", roster=[], closed="Immacolata Concezione", next="2026-12-09")
        app.clock.set("2026-12-08", 11 * 3600)
        app.tick()
        self.assertEqual(app.drawn_state, "closed")
        self.assertEqual(self.events, ["open"])

    def test_the_clock_still_ticks_at_night_and_the_poll_stays_slow(self):
        from tvpi import config

        app = self.make_app()
        app.clock.set("2026-12-10", 22 * 3600)
        app.tick()
        self.assertLessEqual(app.timeout(), 61)  # wakes for the next minute of the clock
        app.next_pi_fetch = app.mono() + 10 ** 6
        app.next_version_poll = app.mono() + 10 ** 6
        self.assertEqual(config.NIGHT_POLL_SECONDS, 900)
        self.assertEqual(app.phase, "after")

    def test_the_minute_redraws_the_clock_on_a_closed_screen(self):
        app = self.make_app()
        app.clock.set("2026-12-10", 22 * 3600)
        app.tick()
        flips = self.flips
        app.clock.set("2026-12-10", 22 * 3600 + 60)
        app.tick()
        self.assertGreater(self.flips, flips)


if __name__ == "__main__":
    unittest.main()
