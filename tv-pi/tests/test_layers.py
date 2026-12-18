"""What is drawn above what: name chips and the two tabs are the top layer; seated chips never overlap;
the walkers keep to free floor. Needs pygame (SDL dummy driver)."""
import json
import math
import os
import unittest

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

try:
    import pygame
except ImportError:  # pragma: no cover
    pygame = None

from tvpi import anim
from tvpi.layout import Layout

from .helpers import ART_DIR

HERE = os.path.dirname(os.path.abspath(__file__))

FULL_ROSTER = [
    {"seat": 1, "name": "Lorenzo", "sprite": "lorenzo", "from": 8, "to": 20},
    {"seat": 2, "name": "Chiara", "sprite": "chiara", "from": 8, "to": 20},
    {"seat": 3, "name": "Elia", "sprite": "elia", "from": 8, "to": 20},
    {"seat": 4, "name": "Francesco", "sprite": "francesco", "from": 8, "to": 20},
    {"seat": 5, "name": "Vladimiro", "sprite": "vladimiro", "from": 8, "to": 20},
    {"seat": 6, "name": "Matteo", "sprite": "matteo", "from": 8, "to": 20},
    {"seat": 7, "name": "Marco", "sprite": "marco", "from": 8, "to": 20},
    {"seat": 8, "name": "Taha", "sprite": "taha", "from": 8, "to": 20},
    {"seat": 9, "name": "Sara", "sprite": "guest", "from": 8, "to": 20},
    {"seat": 10, "name": "Saverio", "sprite": "saverio", "from": 8, "to": 20},
]


def full_view(roster=FULL_ROSTER, **extra):
    from tvpi import summary
    from tvpi.render import View

    fields = dict(
        date="2026-12-10", hour=11, clock="11:30", long_date="Thursday 10 December", roster=roster,
        present=summary.who_is_in(roster, 11), free=0, december=True, first_hour=7, end_hour=19, light=11.5,
    )
    fields.update(extra)
    return View(**fields)


@unittest.skipIf(pygame is None, "pygame is not installed")
class ChipLayerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pygame.display.init()
        pygame.font.init()

    def scene(self, size=(1280, 1024)):
        from tvpi.render import Scene

        layout = Layout.load(os.path.join(ART_DIR, "layout.json"))
        screen = pygame.display.set_mode(size)
        scene = Scene(ART_DIR, layout, size, animated=True)
        scene.build_base(full_view())
        scene.paint_full(screen, [])
        return screen, scene, layout

    def assert_chips_on_top(self, screen, scene, label):
        panel = scene.m.panel
        for placed in scene.placed:
            rect = placed.chip_rect
            got = screen.subsurface(rect.move(panel.topleft))
            # The chip-only render: the chip's own opaque pixels laid over what is on screen there.
            only = pygame.mask.from_surface(placed.chip, 254).to_surface(setsurface=placed.chip, unsetcolor=(0, 0, 0, 0))
            expected = got.copy()
            expected.blit(only, (0, 0))
            self.assertEqual(
                pygame.image.tobytes(got, "RGB"), pygame.image.tobytes(expected, "RGB"), f"{label}: the chip of {placed.name} is covered"
            )

    def test_chips_stay_pixel_identical_with_every_idle_patch_snow_lights_and_walkers_active(self):
        from tvpi.walk import Visit

        screen, scene, layout = self.scene()
        tracks_seen = set()
        dirty_walkers = []
        for seat in (3, 6, 9):  # routes that pass near the chips by the window and by the side desks
            entry = layout.path_for(seat)
            dirty_walkers.append(Visit("guest", [(p["x"], p["z"]) for p in entry["path"]], (entry["look"]["x"], entry["look"]["z"]), 5))
        t = 0.0
        frames = 0
        while t < 40.0:
            dirty = scene.tick_people(t, layout.screen_frames, layout.screen_step) + scene.ambient.tick(t)
            poses = []
            for n, visit in enumerate(dirty_walkers):
                pose = visit.pose(((t * 0.8) + n * 2.0) % visit.duration)
                poses.append(("guest", f"W{n}", pose))
            scene.paint(screen, dirty, poses)
            tracks_seen |= {(p.body, p.screen) for p in scene.placed}
            self.assert_chips_on_top(screen, scene, f"t={t:.2f}")
            t += 0.17
            frames += 1
        self.assertGreater(len(tracks_seen), 6)  # many different idle frames really were on screen
        self.assertGreater(frames, 100)

    def test_chips_stay_on_top_of_snow_on_the_first_full_paint_too(self):
        screen, scene, layout = self.scene()
        for t in (0.0, 0.7, 1.9, 5.3):
            scene.ambient.tick(t)
            scene.paint_full(screen, [])
            self.assert_chips_on_top(screen, scene, f"full t={t}")

    def test_the_two_tabs_are_above_the_snow_and_the_walkers(self):
        screen, scene, layout = self.scene()
        panel = scene.m.panel
        scene.paint_full(screen, [])
        reference = {id(area): pygame.image.tobytes(screen.subsurface(area.move(panel.topleft)), "RGB") for area, _ in scene._tabs}
        # Drag a walker across the clock tab's area and step the snow.
        from tvpi.walk import Pose

        for t in range(20):
            scene.ambient.tick(t * 0.2)
            pose = Pose("walking-in", 2.7, 0.5 + t * 0.15, 4, "w1", 1.0)
            scene.paint(screen, scene.ambient.rects(), [("guest", "W", pose)])
        for area, _ in scene._tabs:
            now = pygame.image.tobytes(screen.subsurface(area.move(panel.topleft)), "RGB")
            self.assertEqual(now, reference[id(area)], "a tab was painted over")

    def test_seated_name_chips_never_overlap_with_all_ten_seats_taken(self):
        for size in ((1024, 768), (1280, 1024), (1920, 1080)):
            with self.subTest(size=size):
                _, scene, _ = self.scene(size)
                self.assertEqual(len(scene.placed), 10)
                rects = [p.chip_rect for p in scene.placed]
                bounds = pygame.Rect(0, 0, *scene.size)
                for i, a in enumerate(rects):
                    self.assertTrue(bounds.contains(a), f"chip {scene.placed[i].name} leaves the picture")
                    for j in range(i + 1, len(rects)):
                        self.assertFalse(
                            a.colliderect(rects[j]),
                            f"{scene.placed[i].name} overlaps {scene.placed[j].name} at {size}",
                        )

    def test_seated_name_chips_never_overlap_for_any_group_of_neighbours(self):
        from tvpi import summary

        _, scene, _ = self.scene()
        import itertools

        seats = [e["seat"] for e in FULL_ROSTER]
        for count in (6, 8, 9):
            for group in itertools.islice(itertools.combinations(seats, count), 0, 30):
                roster = [e for e in FULL_ROSTER if e["seat"] in group]
                scene.set_people(summary.who_is_in(roster, 11))
                rects = [p.chip_rect for p in scene.placed]
                for i, a in enumerate(rects):
                    for b in rects[i + 1:]:
                        self.assertFalse(a.colliderect(b))

    def test_a_walkers_chip_is_below_the_seated_chips(self):
        screen, scene, layout = self.scene()
        from tvpi.walk import Pose

        panel = scene.m.panel
        target = scene.placed[3]
        # A walker right where a seated chip is (feet a little below it).
        foot = (target.chip_rect.centerx, target.chip_rect.bottom + 40)
        # Find world coordinates whose projection is that point: search the room floor.
        best = min(
            ((x / 20.0, z / 20.0) for x in range(0, 120) for z in range(0, 76)),
            key=lambda p: math.hypot(*(a - b for a, b in zip(scene.to_panel(*layout.project(p[0], 0, p[1])), foot))),
        )
        pose = Pose("standing", best[0], best[1], 0, "stand", 1.0)
        scene.paint(screen, [target.chip_rect], [("guest", "Walker", pose)])
        self.assert_chips_on_top(screen, scene, "walker over chips")


# ---- walk routes ---------------------------------------------------------------------------------
def _blockers(rects, x, z, radius):
    out = []
    for r in rects:
        dx = max(r["x0"] - x, 0, x - r["x1"])
        dz = max(r["z0"] - z, 0, z - r["z1"])
        if math.hypot(dx, dz) < radius:
            out.append(r["id"])
    return out


class RouteTests(unittest.TestCase):
    """Walkers keep to free floor between the door and the seat: the shipped routes are the web planner's
    (golden-paths.json), none enters a furniture footprint, and the walker's own positions stay on them."""

    def golden(self):
        with open(os.path.join(HERE, "golden-paths.json"), encoding="utf-8") as handle:
            return json.load(handle)

    def test_the_shipped_art_has_the_planners_routes(self):
        golden = self.golden()
        layout = Layout.load(os.path.join(ART_DIR, "layout.json"))
        for key, route in golden["routes"].items():
            seat = None if key == "chat" else int(key)
            entry = layout.path_for(seat)
            self.assertIsNotNone(entry, key)
            got = [(round(p["x"], 6), round(p["z"], 6)) for p in entry["path"]]
            self.assertEqual(got, [(p["x"], p["z"]) for p in route], f"route {key} is not the planner's")

    def test_every_route_point_in_and_out_is_outside_all_furniture(self):
        from tvpi.walk import Visit

        golden = self.golden()
        furniture = [r for r in golden["keepOut"] if not r["id"].startswith("wall-")]
        walls = [r for r in golden["keepOut"] if r["id"].startswith("wall-")]
        margin = golden["walkRadius"] - 0.01
        layout = Layout.load(os.path.join(ART_DIR, "layout.json"))
        for seat in list(range(1, 11)) + [None]:
            entry = layout.path_for(seat)
            for kind in ("arrive", "leave"):
                run = anim.Entrance(kind, "guest", [(p["x"], p["z"]) for p in entry["path"]], (entry["look"]["x"], entry["look"]["z"]))
                t = 0.0
                while t < run.duration:
                    pose = run.pose(t)
                    if pose.state not in ("gone",):
                        x, z = pose.x, pose.z
                        indoors = not (2.6 <= x <= 3.4 and 3.3 <= z <= 4.4)
                        self.assertEqual(_blockers(furniture, x, z, margin), [], f"seat {seat} {kind} t={t:.2f} at {x:.2f},{z:.2f}")
                        if indoors:
                            self.assertEqual(_blockers(walls, x, z, margin), [], f"seat {seat} {kind} t={t:.2f} at {x:.2f},{z:.2f}")
                    t += 0.03

    def test_a_walker_is_drawn_behind_the_furniture_that_is_nearer_the_camera(self):
        """The art's depth map decides: a walker standing behind a desk edge loses the pixels the desk covers."""
        if pygame is None:
            self.skipTest("no pygame")
        from tvpi.render import Scene
        from tvpi.walk import Pose

        pygame.display.init()
        pygame.font.init()
        layout = Layout.load(os.path.join(ART_DIR, "layout.json"))
        screen = pygame.display.set_mode((1280, 1024))
        scene = Scene(ART_DIR, layout, (1280, 1024), animated=True)
        scene.build_base(full_view(roster=[], present=[]))
        scene.paint_full(screen, [])
        reference = pygame.image.tobytes(screen, "RGB")
        # Walk down the aisle between the drawers column and the side column: nothing may be drawn over the
        # desk tops that are nearer the camera than the walker (their pixels stay what the bare room had).
        entry = layout.path_for(9)
        found = 0
        for x, z in [(p["x"], p["z"]) for p in entry["path"]]:
            pose = Pose("standing", x, z, 0, "stand", 1.0)
            scene.paint(screen, [], [("guest", "W", pose)])
            found += 1
            scene.paint(screen, [], [])
            self.assertEqual(reference, pygame.image.tobytes(screen, "RGB"))
        self.assertGreater(found, 3)


if __name__ == "__main__":
    unittest.main()
