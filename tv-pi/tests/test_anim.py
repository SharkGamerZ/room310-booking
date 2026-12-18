"""The animation logic: idle loops, arrivals and leaves, daylight, snow and tree lights (pure code, no pygame)
and the client's use of it (a fake clock, the SDL dummy driver)."""
import json
import os
import tempfile
import unittest

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

from tvpi import anim

from .helpers import ART_DIR

HERE = os.path.dirname(os.path.abspath(__file__))

PEOPLE = [
    ("lorenzo", 1), ("lorenzo", 2), ("matteo", 6), ("chiara", 7), ("francesco", 8), ("guest", 3), ("guest", 4), ("matteo", 9),
]


def sig(track, frames=6, step=0.5, seconds=120, dt=0.05):
    """The (body, screen) frame of a track sampled every dt seconds."""
    return [(track.body_at(i * dt), track.screen_at(i * dt, frames, step)) for i in range(int(seconds / dt))]


class IdleSchedulerTests(unittest.TestCase):
    def test_the_same_seed_always_gives_the_same_loop(self):
        a, b = anim.track_for("matteo", 6), anim.track_for("matteo", 6)
        self.assertEqual(sig(a), sig(b))
        self.assertEqual(a.next_change(3.3), b.next_change(3.3))

    def test_no_two_people_move_in_sync(self):
        tracks = [anim.track_for(key, seat) for key, seat in PEOPLE]
        sigs = [sig(t) for t in tracks]
        for i in range(len(sigs)):
            for j in range(i + 1, len(sigs)):
                same = sum(1 for x, y in zip(sigs[i], sigs[j]) if x == y)
                self.assertLess(same / len(sigs[i]), 0.6, f"{PEOPLE[i]} and {PEOPLE[j]} move in step")
                self.assertNotEqual(sigs[i], sigs[j])

    def test_nobody_changes_frame_at_the_same_moment_as_everybody(self):
        # The moments of change differ: the first change of each person is not one shared instant.
        firsts = {round(anim.track_for(k, s).next_change(0.0), 3) for k, s in PEOPLE}
        self.assertGreater(len(firsts), len(PEOPLE) // 2)

    def test_a_person_shows_every_kind_of_movement_in_a_minute(self):
        bodies = set()
        for key, seat in PEOPLE:
            track = anim.track_for(key, seat)
            bodies |= {track.body_at(i * 0.1) for i in range(600)}
        self.assertEqual(bodies, {"rest", "in", "ta", "tb", "hl", "hr"})

    def test_the_screens_scroll(self):
        track = anim.track_for("matteo", 6)
        frames = {track.screen_at(i * 0.25, 6, 0.5) for i in range(40)}
        self.assertEqual(frames, set(range(6)))
        self.assertEqual(track.screen_at(5, 1, 0.5), 0)

    def test_next_change_is_the_next_real_change(self):
        track = anim.track_for("chiara", 7)
        for start in (0.0, 1.37, 9.9, 33.3):
            wait = track.next_change(start)
            self.assertGreater(wait, 0)
            before = (track.body_at(start), track.screen_at(start, 6, 0.5))
            # Just before the announced moment nothing changed; the frames really differ somewhere soon after.
            self.assertEqual((track.body_at(start + wait - 0.001), track.screen_at(start + wait - 0.001, 6, 0.5)), before)
            moved = any((track.body_at(start + wait + i * 0.01), track.screen_at(start + wait + i * 0.01, 6, 0.5)) != before for i in range(200))
            self.assertTrue(moved)


class TransitionTests(unittest.TestCase):
    def entry(self, seat, name="P"):
        return {"seat": seat, "name": name, "sprite": "guest", "from": 9, "to": 14}

    def test_nothing_changes_nothing_walks(self):
        old = anim.present_map([self.entry(1, "A")])
        self.assertEqual(anim.plan_transitions(old, dict(old)), [])

    def test_an_arrival_walks_in_at_once(self):
        plan = anim.plan_transitions({}, anim.present_map([self.entry(6, "Matteo")]))
        self.assertEqual([(t.kind, t.seat, t.delay, t.animated) for t in plan], [("arrive", 6, 0.0, True)])

    def test_a_leave_walks_out_at_once(self):
        plan = anim.plan_transitions(anim.present_map([self.entry(6, "Matteo")]), {})
        self.assertEqual([(t.kind, t.seat, t.delay, t.animated) for t in plan], [("leave", 6, 0.0, True)])

    def test_walks_of_one_moment_are_staggered(self):
        new = anim.present_map([self.entry(s, f"P{s}") for s in (2, 4, 6)])
        plan = anim.plan_transitions({}, new)
        self.assertEqual([t.delay for t in plan], [0.0, anim.STAGGER_SECONDS, 2 * anim.STAGGER_SECONDS])

    def test_a_seat_swap_lets_the_first_person_get_up_first(self):
        old = anim.present_map([self.entry(6, "Old")])
        new = anim.present_map([self.entry(6, "New")])
        plan = {t.kind: t for t in anim.plan_transitions(old, new)}
        self.assertEqual(plan["leave"].delay, 0.0)
        self.assertGreaterEqual(plan["arrive"].delay, anim.SEAT_SWAP_SECONDS)

    def test_a_crowd_does_not_all_walk(self):
        new = anim.present_map([self.entry(s, f"P{s}") for s in range(1, 11)])
        plan = anim.plan_transitions({}, new)
        self.assertEqual(sum(1 for t in plan if t.animated), anim.MAX_WALKS)
        self.assertEqual(len(plan), 10)


class EntranceTests(unittest.TestCase):
    PATH = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0)]

    def make(self, kind):
        from tvpi.layout import Layout

        if not os.path.exists(os.path.join(ART_DIR, "layout.json")):
            self.skipTest("no art")
        return anim.Entrance(kind, "guest", self.PATH, (1.0, 2.0))

    def test_an_arrival_and_a_leave_last_a_walk_each_way(self):
        arrive, leave = self.make("arrive"), self.make("leave")
        self.assertGreater(arrive.duration, 1.0)
        self.assertGreater(leave.duration, 1.0)
        self.assertEqual(arrive.next_change(0.0, 15), 1 / 15)
        self.assertIsNone(arrive.next_change(arrive.duration + 0.1, 15))

    def test_the_arrival_ends_at_the_seat_and_the_leave_starts_there(self):
        arrive, leave = self.make("arrive"), self.make("leave")
        end = arrive.pose(arrive.duration - 0.01)
        start = leave.pose(0.0)
        self.assertAlmostEqual(end.x, start.x, delta=0.25)
        self.assertAlmostEqual(end.z, start.z, delta=0.25)


class DaylightTests(unittest.TestCase):
    def test_the_picture_slides_with_the_minutes(self):
        self.assertAlmostEqual(anim.light_hour(11 * 3600), 11.0)
        self.assertAlmostEqual(anim.light_hour(11 * 3600 + 1800), 11.5)
        steps = [anim.light_hour(11 * 3600 + m * 60) for m in range(61)]
        self.assertTrue(all(b > a for a, b in zip(steps, steps[1:])))
        self.assertLess(max(b - a for a, b in zip(steps, steps[1:])), 0.02)  # no jump on the hour

    def test_it_holds_still_outside_the_art_hours(self):
        self.assertEqual(anim.light_hour(3 * 3600), 7.0)
        self.assertEqual(anim.light_hour(23 * 3600), 19.0)

    def test_the_lamps_glow_at_night_and_fade_smoothly(self):
        self.assertEqual(anim.glow_at(3), 1.0)
        self.assertEqual(anim.glow_at(12), 0.0)
        values = [anim.glow_at(15 + i / 60) for i in range(181)]
        self.assertTrue(all(b >= a for a, b in zip(values, values[1:])))


class LifeParityTests(unittest.TestCase):
    """Snow and tree lights follow the web room's formulas: the web's numbers are the golden file."""

    def golden(self):
        path = os.path.join(HERE, "golden-life.json")
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)

    def test_snow_matches_the_web_room(self):
        golden = self.golden()
        for case in golden["flakes"]:
            x, y = anim.flake_position(case["index"], case["seconds"])
            self.assertAlmostEqual(x, case["x"], places=5)
            self.assertAlmostEqual(y, case["y"], places=5)

    def test_tree_lights_match_the_web_room(self):
        golden = self.golden()
        for case in golden["lights"]:
            self.assertEqual(anim.light_is_on(case["index"], case["seconds"]), case["on"])
            x, y, z = anim.tree_light_position(case["index"], *golden["tree"])
            for got, want in zip((x, y, z), case["position"]):
                self.assertAlmostEqual(got, want, places=5)

    def test_the_steps_are_the_web_rates(self):
        self.assertEqual(anim.snow_step(0.0), anim.snow_step(0.159))
        self.assertNotEqual(anim.snow_step(0.0), anim.snow_step(0.161))
        self.assertEqual(anim.twinkle_step(0.0), anim.twinkle_step(0.399))
        self.assertNotEqual(anim.twinkle_step(0.0), anim.twinkle_step(0.401))


try:
    import pygame
except ImportError:  # pragma: no cover
    pygame = None

ROSTER = [
    {"seat": 1, "name": "Lorenzo", "sprite": "lorenzo", "from": 8, "to": 20},
    {"seat": 6, "name": "Matteo", "sprite": "matteo", "from": 10, "to": 14},
]
PAYLOAD = {
    "v": 1, "version": 7, "serverTime": "2026-12-10T10:00:00Z", "date": "2026-12-10", "seconds": 11 * 3600, "phase": "open",
    "open": [7, 19], "next": "2026-12-11", "closed": None, "roster": ROSTER, "nextRoster": [ROSTER[0]],
}


@unittest.skipIf(pygame is None, "pygame is not installed")
class AppAnimationTests(unittest.TestCase):
    """The client with a fake clock: when people walk in and out, and what a still room does."""

    def make_app(self, animate=True):
        from tvpi.app import App
        from tvpi.artstore import ArtStore
        from tvpi.net import Api, TokenStore

        if not os.path.exists(os.path.join(ART_DIR, "layout.json")):
            self.skipTest("no art")
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.now = 1000.0
        self.flips = []

        def open_display():
            return pygame.display.set_mode((1280, 1024))

        app = App(
            Api("https://example.org", "t" * 32), TokenStore(os.path.join(self.tmp.name, "token")), ArtStore(ART_DIR),
            open_display, lambda: None, lambda rects: self.flips.append(list(rects)), pinned=True,
            monotonic=lambda: self.now, animate=animate,
        )
        app.request = lambda job: None
        app.payload = dict(PAYLOAD)
        app.unpaired = False
        app.reload_art()
        app.visits_date = "2026-12-10"
        app.visits = []  # no visitors: only the bookings walk
        return app

    def at(self, app, seconds, advance=0.0):
        self.now += advance
        app.clock.set("2026-12-10", seconds)
        app.tick()

    def test_the_first_look_sits_everybody_down_without_walking(self):
        app = self.make_app()
        self.at(app, 11 * 3600)
        self.assertEqual(sorted(app.shown), [1, 6])
        self.assertEqual(app.walkers, [])
        self.assertEqual(app.queue, [])

    def test_nobody_walks_before_the_booking_starts(self):
        app = self.make_app()
        self.at(app, 9 * 3600 + 59 * 60 + 59)  # 09:59:59, Matteo starts at 10:00
        self.assertEqual(sorted(app.shown), [1])
        self.at(app, 9 * 3600 + 59 * 60 + 59, advance=0.5)
        self.assertEqual(app.walkers, [])
        self.assertEqual(app.queue, [])

    def test_a_booking_that_starts_walks_in_from_the_door_and_sits(self):
        app = self.make_app()
        self.at(app, 9 * 3600 + 59 * 60 + 59)
        self.at(app, 10 * 3600, advance=1.0)  # the hour strikes
        self.assertEqual([w["name"] for w in app.walkers], ["Matteo"])
        self.assertEqual(app.walkers[0]["move"].kind, "arrive")
        self.assertNotIn(6, app.shown)  # still on the way
        run = app.walkers[0]["visit"]
        self.at(app, 10 * 3600, advance=run.duration + 0.5)
        self.assertEqual(app.walkers, [])
        self.assertIn(6, app.shown)  # and now sitting

    def test_a_booking_that_ends_walks_out(self):
        app = self.make_app()
        self.at(app, 13 * 3600 + 59 * 60 + 59)
        self.assertIn(6, app.shown)
        self.at(app, 14 * 3600, advance=1.0)
        self.assertEqual([w["move"].kind for w in app.walkers], ["leave"])
        self.assertNotIn(6, app.shown)  # got up
        self.at(app, 14 * 3600, advance=app.walkers[0]["visit"].duration + 0.5)
        self.assertEqual(app.walkers, [])
        self.assertEqual(sorted(app.shown), [1])

    def test_closing_time_empties_the_room_without_a_parade(self):
        app = self.make_app()
        self.at(app, 11 * 3600)
        self.at(app, 22 * 3600, advance=1.0)
        self.assertEqual(app.shown, {})
        self.assertEqual(app.walkers, [])

    def test_no_anim_keeps_the_room_still(self):
        app = self.make_app(animate=False)
        self.at(app, 9 * 3600 + 59 * 60 + 59)
        self.at(app, 10 * 3600, advance=1.0)
        self.assertEqual(app.walkers, [])
        self.assertIn(6, app.shown)  # simply there
        self.flips.clear()
        self.at(app, 10 * 3600, advance=5.0)
        self.assertEqual(self.flips, [])  # nothing moves, nothing is redrawn

    def test_an_idle_room_redraws_only_small_areas(self):
        app = self.make_app()
        self.at(app, 11 * 3600)
        self.flips.clear()
        for _ in range(40):
            self.now += 0.25
            app.tick()
        self.assertTrue(self.flips)
        screen = app.screen.get_width() * app.screen.get_height()
        for rects in self.flips:
            self.assertTrue(rects, "a full flip while only the idle loops run")
            self.assertLess(sum(r.width * r.height for r in rects), screen * 0.3)

    def test_the_animation_never_asks_for_more_than_the_frame_budget(self):
        from tvpi import config

        app = self.make_app()
        self.at(app, 11 * 3600)
        for _ in range(30):
            wait = app.timeout()
            self.assertGreaterEqual(wait, 0.02)
            self.now += wait
            app.tick()
        times = app.frame_times
        self.assertLessEqual(app.fps(), config.ANIM_FPS + 1)

    def test_the_fps_overlay_is_drawn_and_logged(self):
        app = self.make_app()
        app.show_fps = True
        self.at(app, 11 * 3600)
        self.now += 0.3
        app.tick()
        self.assertGreater(app.fps(), 0)
        with self.assertLogs("tvpi", level="INFO") as logs:
            self.now += 11
            app.tick()
        self.assertTrue(any("fps" in line and "rss" in line for line in logs.output))


if __name__ == "__main__":
    unittest.main()
