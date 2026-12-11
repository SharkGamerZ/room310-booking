"""Pure logic: seeded visits, Rome clock, roster summaries, phases, walking timeline."""
import json
import os
import unittest

from tvpi import eggs, romeclock, schedule, summary, walk
from tvpi.layout import Layout

from .helpers import ART_DIR, HERE


class SeededVisits(unittest.TestCase):
    def test_matches_the_typescript_schedule(self):
        with open(os.path.join(HERE, "golden-visits.json"), encoding="utf-8") as handle:
            golden = json.load(handle)
        self.assertGreaterEqual(len(golden["dates"]), 10)
        got = eggs.visits_json(golden["dates"])
        for date in golden["dates"]:
            with self.subTest(date=date):
                self.assertEqual(got[date], golden["visits"][date])

    def test_hash_and_random_known_values(self):
        self.assertEqual(eggs.hash_text(""), 2166136261)  # FNV-1a offset basis
        first = eggs.seeded_random(12345)
        second = eggs.seeded_random(12345)
        self.assertEqual([first() for _ in range(5)], [second() for _ in range(5)])
        self.assertTrue(all(0 <= eggs.seeded_random(n)() < 1 for n in range(50)))

    def test_js_round_rounds_half_up(self):
        self.assertEqual(eggs.js_round(2.5), 3)
        self.assertEqual(eggs.js_round(-2.5), -2)
        self.assertEqual(eggs.js_round(2.4), 2)

    def test_visits_are_spaced_and_sorted(self):
        visits = eggs.visits_for_date("2026-12-10")
        starts = [v["start_minute"] for v in visits]
        self.assertEqual(starts, sorted(starts))
        for a, b in zip(starts, starts[1:]):
            self.assertGreaterEqual(b - a, eggs.VISIT_GAP_MINUTES - 0.25)

    def test_due_visit_and_choose_seat(self):
        visits = eggs.visits_for_date("2026-12-10")
        first = visits[0]
        self.assertIsNone(eggs.due_visit(visits, first["start_minute"] - 1, set()))
        self.assertEqual(eggs.due_visit(visits, first["start_minute"] + 0.5, set())["id"], first["id"])
        self.assertIsNone(eggs.due_visit(visits, first["start_minute"] + 0.5, {first["id"]}))
        desk = dict(first, kind="desk", seat_pick=0.99)
        self.assertEqual(eggs.choose_seat(desk, [5, 1, 3]), 5)
        self.assertIsNone(eggs.choose_seat(desk, []))
        self.assertIsNone(eggs.choose_seat(dict(desk, kind="chat"), [1, 2]))


class RomeClockTests(unittest.TestCase):
    def test_runs_on_the_monotonic_timer(self):
        now = [100.0]
        clock = romeclock.RomeClock(monotonic=lambda: now[0])
        self.assertFalse(clock.known)
        clock.set("2026-12-10", 10 * 3600 + 59 * 60 + 30)
        self.assertEqual(clock.now(), ("2026-12-10", 10 * 3600 + 59 * 60 + 30))
        now[0] += 45
        self.assertEqual(clock.hour(), 11)
        self.assertEqual(clock.text(), "11:00")

    def test_rolls_over_midnight(self):
        now = [0.0]
        clock = romeclock.RomeClock(monotonic=lambda: now[0])
        clock.set("2026-12-31", 86400 - 10)
        now[0] += 20
        date, seconds = clock.now()
        self.assertEqual(date, "2027-01-01")
        self.assertAlmostEqual(seconds, 10, places=3)

    def test_dates(self):
        self.assertEqual(romeclock.long_date("2026-12-10"), "Thursday 10 December")
        self.assertEqual(romeclock.add_days("2026-12-31", 1), "2027-01-01")
        self.assertEqual(romeclock.weekday_index("2026-12-13"), 6)
        self.assertEqual(romeclock.parse_at("2026-12-10T10:30"), ("2026-12-10", 37800))
        self.assertIsNone(romeclock.parse_at("tomorrow"))


ROSTER = [
    {"seat": 1, "name": "Lorenzo", "sprite": "lorenzo", "from": 8, "to": 20},
    {"seat": 2, "name": "Andrea", "sprite": "andrea", "from": 9, "to": 12},
    {"seat": 2, "name": "Elia", "sprite": "elia", "from": 12, "to": 14},
    {"seat": 6, "name": "Matteo", "sprite": "guest", "from": 8, "to": 13},
]


class SummaryTests(unittest.TestCase):
    def test_who_is_in_and_free_seats(self):
        self.assertEqual([e["name"] for e in summary.who_is_in(ROSTER, 8)], ["Lorenzo", "Matteo"])
        self.assertEqual(summary.free_seat_count(ROSTER, 8), 8)
        self.assertEqual(summary.free_seat_count(ROSTER, 10), 7)
        self.assertEqual(summary.free_seat_count([], 10), 10)

    def test_day_events(self):
        events = summary.day_events(ROSTER, 8, 8, 20)
        got = [(e["hour"], e["kind"], e["name"]) for e in events]
        self.assertIn((9, "arrives", "Andrea"), got)
        self.assertIn((12, "arrives", "Elia"), got)
        self.assertLess(got.index((12, "arrives", "Elia")), got.index((12, "leaves", "Andrea")))
        self.assertNotIn((20, "leaves", "Lorenzo"), got)  # leaving at closing time is not listed
        self.assertTrue(all(e["hour"] > 8 for e in events))

    def test_sprite_for_falls_back_to_guest(self):
        self.assertEqual(summary.sprite_for(None), "guest")
        self.assertEqual(summary.sprite_for(ROSTER[0]), "lorenzo")


NEXT_ROSTER = [{"seat": 4, "name": "Marco", "sprite": "marco", "from": 9, "to": 17}]
PAYLOAD = {"v": 1, "date": "2026-12-10", "phase": "open", "open": [8, 20], "next": "2026-12-11", "roster": ROSTER}


class ScheduleTests(unittest.TestCase):
    def test_phases_of_a_day(self):
        self.assertEqual(schedule.phase_at(PAYLOAD, "2026-12-10", 6), "before")
        self.assertEqual(schedule.phase_at(PAYLOAD, "2026-12-10", 8), "open")
        self.assertEqual(schedule.phase_at(PAYLOAD, "2026-12-10", 19), "open")
        self.assertEqual(schedule.phase_at(PAYLOAD, "2026-12-10", 20), "after")

    def test_closed_days_and_unknown_days(self):
        closed = dict(PAYLOAD, phase="closed", next="2026-12-14")
        self.assertEqual(schedule.phase_at(closed, "2026-12-10", 12), "closed")
        self.assertEqual(schedule.phase_at(closed, "2026-12-14", 12), "open")  # the next open day
        self.assertEqual(schedule.phase_at(PAYLOAD, "2026-12-12", 12), "closed")  # weekend, unknown
        self.assertEqual(schedule.phase_at(None, "2026-12-10", 12), "closed")

    def test_roster_only_for_its_own_day(self):
        self.assertEqual(schedule.roster_for(PAYLOAD, "2026-12-10"), ROSTER)
        self.assertIsNone(schedule.roster_for(PAYLOAD, "2026-12-11"))  # an old server without nextRoster
        self.assertIsNone(schedule.roster_for(None, "2026-12-10"))

    def test_the_next_open_day_has_its_own_roster(self):
        payload = dict(PAYLOAD, nextRoster=NEXT_ROSTER)
        self.assertEqual(schedule.roster_for(payload, "2026-12-10"), ROSTER)
        self.assertEqual(schedule.roster_for(payload, "2026-12-11"), NEXT_ROSTER)  # also after the clock passes midnight
        self.assertIsNone(schedule.roster_for(payload, "2026-12-12"))

    def test_poll_rates(self):
        self.assertEqual(schedule.poll_seconds("open"), 15)
        for phase in ("before", "after", "closed"):
            self.assertEqual(schedule.poll_seconds(phase), 900)

    def test_seconds_to_phase_change(self):
        self.assertEqual(schedule.seconds_to_phase_change(PAYLOAD, "2026-12-10", 7 * 3600), 3600)
        self.assertEqual(schedule.seconds_to_phase_change(PAYLOAD, "2026-12-10", 19 * 3600 + 1800), 1800)
        self.assertIsNone(schedule.seconds_to_phase_change(PAYLOAD, "2026-12-10", 21 * 3600))


class WalkTests(unittest.TestCase):
    def setUp(self):
        self.layout = Layout.load(os.path.join(ART_DIR, "layout.json"))

    def visit_for(self, seat):
        entry = self.layout.path_for(seat)
        path = [(p["x"], p["z"]) for p in entry["path"]]
        look = (entry["look"]["x"], entry["look"]["z"])
        return walk.Visit("desensi", path, look, stay=30)

    def test_timeline_phases_in_order(self):
        visit = self.visit_for(6)
        self.assertEqual(visit.pose(-1).state, "gone")
        self.assertEqual(visit.pose(0.1).state, "arriving")
        states = []
        t = 0.0
        while t < visit.duration + 1:
            state = visit.pose(t).state
            if not states or states[-1] != state:
                states.append(state)
            t += 0.1
        self.assertEqual(states, ["arriving", "walking-in", "standing", "walking-out", "leaving", "gone"])

    def test_walks_from_the_door_to_the_stop_and_back(self):
        visit = self.visit_for(1)
        start = visit.pose(walk.DOOR_FX + 0.01)
        self.assertAlmostEqual(start.x, visit.path_in[0][0], delta=0.1)
        self.assertAlmostEqual(start.z, visit.path_in[0][1], delta=0.1)
        standing = visit.pose(walk.DOOR_FX + visit.walk_in + 1)
        self.assertEqual((standing.x, standing.z), visit.stop)
        self.assertIn(standing.frame, ("stand", "talk"))
        self.assertTrue(0 <= standing.heading < 8)

    def test_next_change_is_a_frame_while_moving_and_longer_when_standing(self):
        visit = self.visit_for(6)
        moving = visit.next_change(walk.DOOR_FX + 0.5, 12)
        self.assertAlmostEqual(moving, 1 / 12)
        stand_from = walk.DOOR_FX + visit.walk_in
        idle = visit.next_change(stand_from + walk.TURN_SECONDS + 0.1, 12)
        self.assertGreater(idle, 1 / 12)
        self.assertIsNone(visit.next_change(visit.duration + 1, 12))

    def test_walk_frames(self):
        self.assertIn(walk.walk_frame(0.0), ("w0", "w1", "w2"))
        self.assertEqual({walk.walk_frame(x * 0.3) for x in range(40)}, {"w0", "w1", "w2"})


if __name__ == "__main__":
    unittest.main()


class ClosedScreenTests(unittest.TestCase):
    """The screens outside office hours: the monitor stays on and shows the next working day."""

    WEEKDAY = {
        "v": 1, "date": "2026-12-10", "phase": "open", "open": [7, 19], "next": "2026-12-11", "closed": None,
        "roster": ROSTER, "nextRoster": NEXT_ROSTER,
    }

    def screen(self, payload, date, hour, minute=0):
        return schedule.closed_screen(payload, date, hour * 3600 + minute * 60)

    def test_evening_lists_tomorrow(self):
        info = self.screen(self.WEEKDAY, "2026-12-10", 22)
        self.assertEqual(info["kind"], "after")
        self.assertEqual(info["title"], "FRIDAY 11")
        self.assertEqual(info["roster"], NEXT_ROSTER)
        self.assertEqual(info["ribbon"], "CLOSED FOR TODAY")
        self.assertTrue(info["night"])
        self.assertEqual(info["target"], "2026-12-11")

    def test_before_opening_lists_today(self):
        payload = dict(self.WEEKDAY, next="2026-12-10", nextRoster=[])
        info = self.screen(payload, "2026-12-10", 5, 30)
        self.assertEqual(info["kind"], "before")
        self.assertEqual(info["title"], "THURSDAY 10")
        self.assertEqual(info["roster"], ROSTER)
        self.assertEqual(info["ribbon"], "OPENS AT 07:00")
        self.assertTrue(info["night"])

    def test_after_midnight_the_stored_next_day_becomes_today(self):
        info = self.screen(self.WEEKDAY, "2026-12-11", 0, 5)  # the clock ran past midnight, no new answer yet
        self.assertEqual(info["kind"], "before")
        self.assertEqual(info["roster"], NEXT_ROSTER)

    def test_saturday_by_day_is_lit_and_lists_monday(self):
        payload = dict(self.WEEKDAY, date="2026-12-12", phase="closed", next="2026-12-14", roster=[], nextRoster=NEXT_ROSTER)
        info = self.screen(payload, "2026-12-12", 11, 20)
        self.assertEqual(info["kind"], "weekend")
        self.assertEqual(info["title"], "MONDAY 14")
        self.assertEqual(info["roster"], NEXT_ROSTER)
        self.assertEqual(info["ribbon"], "WEEKEND")
        self.assertFalse(info["night"])  # daylight: dimmed less than at night

    def test_a_closed_day_shows_its_reason(self):
        payload = dict(
            self.WEEKDAY, date="2026-12-08", phase="closed", closed="Immacolata Concezione", next="2026-12-09",
            roster=[], nextRoster=NEXT_ROSTER,
        )
        info = self.screen(payload, "2026-12-08", 11)
        self.assertEqual(info["kind"], "closed")
        self.assertEqual(info["ribbon"], "IMMACOLATA CONCEZIONE")
        self.assertEqual(info["title"], "WEDNESDAY 9")

    def test_an_unknown_next_day_still_gives_a_screen(self):
        payload = dict(self.WEEKDAY, next=None, nextRoster=[])
        info = self.screen(payload, "2026-12-10", 22)
        self.assertEqual(info["roster"], [])
        self.assertEqual(info["title"], "NEXT WORKING DAY")

    def test_old_server_without_next_roster_shows_an_empty_table(self):
        payload = {k: v for k, v in self.WEEKDAY.items() if k != "nextRoster"}
        info = self.screen(payload, "2026-12-10", 22)
        self.assertEqual(info["roster"], [])
        self.assertFalse(info["known"])
        self.assertEqual(info["title"], "FRIDAY 11")
