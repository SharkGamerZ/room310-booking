"""The life of the display: what moves, when. Pure and deterministic, no pygame, no clock of its own.

Everything is a function of a time in seconds, so a test can ask "what does Lorenzo's seat show 12.3 s
in" and always gets the same answer, and the screen can be redrawn from scratch at any moment.

  * IdleTrack: a seated person's small loops (breathing, a glance left or right, a burst of typing)
    and the monitor frame, per person and seat, staggered so nobody moves in step.
  * snow and tree lights: ports of flakePosition, lightIsOn and treeLightPosition in
    src/lib/room3d/life.ts (tv-pi/tests/golden-life.json holds the numbers the TypeScript gives).
  * Entrance and plan_transitions: a person whose booking starts walks in from the door to the seat,
    one whose booking ends walks out; a few seconds apart so a crowd does not arrive as one block.
  * glow_at and light_hour: the light of the day follows the clock smoothly (no jump on the hour).

The art does the drawing (render.py); this file only says which frame and where.
"""
import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

from .eggs import hash_text, seeded_random
from .walk import DOOR_FX, Pose, Visit

# ---- the room's own life (December) -------------------------------------------------------------
SNOW_MS = 160  # the snow steps 6 times a second, like the web room
TWINKLE_MS = 400  # the tree lights 2.5 times a second
FLAKES = 24
# The glass of the window the snow falls past, metres (src/lib/room3d/life.ts).
SNOW_X0, SNOW_X1 = 2.52, 3.48
SNOW_Y0, SNOW_Y1 = 0.9, 2.33
SNOW_Z = 0.068
FLAKE_W, FLAKE_H = 0.05, 0.032  # metres
LIGHTS = 18
LIGHT_COLOURS = [(255, 90, 77), (255, 214, 90), (108, 168, 255), (255, 246, 218), (123, 224, 138)]
LIGHT_SIZE = 0.03

# Tree tiers: bottom height above the pot base, height, radius at the bottom and at the top.
TIERS = [(0.3, 0.24, 0.33, 0.08), (0.46, 0.22, 0.27, 0.06), (0.62, 0.2, 0.2, 0.04), (0.78, 0.18, 0.13, 0.02)]


def flake_position(index: int, seconds: float) -> Tuple[float, float]:
    """(x, y) in metres on the window plane: a slow fall with a sideways sway."""
    random = seeded_random(7000 + index * 31)
    base_x = SNOW_X0 + random() * (SNOW_X1 - SNOW_X0)
    speed = 0.05 + random() * 0.07
    phase = random()
    sway = 0.012 + random() * 0.02
    height = SNOW_Y1 - SNOW_Y0
    fall = (phase * height + max(0.0, seconds) * speed) % height
    return base_x + math.sin(seconds * 0.9 + index) * sway, SNOW_Y1 - fall


def light_is_on(index: int, seconds: float) -> bool:
    """Whether tree light `index` is lit at `seconds`: a stepped twinkle."""
    period = 1.1 + ((index * 13) % 7) * 0.22
    phase = (index * 0.37) % period
    return ((max(0.0, seconds) + phase) % period) < period * 0.62


def tree_light_turn(index: int) -> float:
    return (index * 2.399963) % (math.pi * 2)


def tree_light_position(index: int, cx: float, base: float, cz: float) -> Tuple[float, float, float]:
    """Light `index` around the tree at (cx, base, cz): metres (x, y, z)."""
    tier = TIERS[index % len(TIERS)]
    turn = tree_light_turn(index)
    along = 0.2 + (((index * 37) % 11) / 11) * 0.6
    radius = tier[2] + (tier[3] - tier[2]) * along
    return (
        cx + math.cos(turn) * (radius + 0.012),
        base + tier[0] + tier[1] * along,
        cz + math.sin(turn) * (radius + 0.012),
    )


def tree_light_faces_camera(index: int) -> bool:
    """The camera looks from +x +z: a light on the far side of the tree is hidden by it."""
    turn = tree_light_turn(index)
    return math.cos(turn) + math.sin(turn) > -0.25


def snow_step(seconds: float) -> int:
    """The snow only changes at these steps: the frame index of `seconds`."""
    return int(max(0.0, seconds) * 1000 // SNOW_MS)


def twinkle_step(seconds: float) -> int:
    return int(max(0.0, seconds) * 1000 // TWINKLE_MS)


# ---- the light of the day -----------------------------------------------------------------------
FIRST_HOUR_ART = 7
LAST_HOUR_ART = 19


def light_hour(seconds: float) -> float:
    """The hour of the picture to show: the clock (hours, with the minutes as a fraction) kept inside the
    hours the art has. Before the first and after the last it holds still."""
    return min(float(LAST_HOUR_ART), max(float(FIRST_HOUR_ART), seconds / 3600.0))


def _smooth(value: float) -> float:
    x = min(1.0, max(0.0, value))
    return x * x * (3 - 2 * x)


def glow_at(hour: float) -> float:
    """How lit the lamps and tree lights are: full at night, gone by day, a slow fade at both ends."""
    if hour < 7 or hour >= 18:
        return 1.0
    if hour < 9:
        return 1.0 - _smooth((hour - 7) / 2)
    if hour < 15:
        return 0.0
    return _smooth((hour - 15) / 3)


# ---- people at their desks ----------------------------------------------------------------------
@dataclass
class IdleTrack:
    """The idle loop of one seated person: which body frame and which monitor frame at any time.

    Body frames, by priority: a typing burst (the hands alternate), a glance to one side, the inhale
    half of a breath, else rest. Every number comes from `seed`, so two people never move in step and
    the same person always moves the same way.
    """

    seed: str

    def __post_init__(self) -> None:
        random = seeded_random(hash_text("idle-" + self.seed))
        self.breath_period = 3.0 + random()  # 3 to 4 s, like the web room
        self.breath_phase = random()
        self.glance_cycle = 12.0 + random() * 10.0  # a glance every 12 to 22 s
        self.glance_offset = random() * self.glance_cycle
        self.glance_length = 1.4 + random() * 1.0
        self.type_cycle = 6.0 + random() * 6.0  # a typing burst every 6 to 12 s, like the web room
        self.type_offset = random() * self.type_cycle
        self.type_length = 2.2
        self.type_step = 0.16 + random() * 0.08  # seconds per hand position
        self.screen_offset = random() * 6.0

    # -- the body ----------------------------------------------------------------------------------
    def _typing(self, t: float) -> float:
        return (t + self.type_offset) % self.type_cycle

    def _glance(self, t: float) -> float:
        return (t + self.glance_offset) % self.glance_cycle

    def _breath(self, t: float) -> float:
        return ((t / self.breath_period) + self.breath_phase) % 1.0

    def body_at(self, t: float) -> str:
        """'ta' or 'tb' (typing), 'hl' or 'hr' (glance), 'in' (inhale) or 'rest'."""
        t = max(0.0, t)
        typing = self._typing(t)
        if typing < self.type_length:
            return "ta" if int(typing / self.type_step) % 2 == 0 else "tb"
        if self._glance(t) < self.glance_length:
            turn = int((t + self.glance_offset) // self.glance_cycle)
            return "hl" if hash_text(f"{self.seed}-glance-{turn}") & 1 else "hr"
        return "in" if self._breath(t) < 0.5 else "rest"

    def screen_at(self, t: float, frames: int, step: float) -> int:
        """The monitor frame (0 is the rest sprite): the loop advances every `step` seconds."""
        if frames <= 1:
            return 0
        return int((max(0.0, t) + self.screen_offset) // step) % frames

    def next_change(self, t: float, screen_step: float = 0.5) -> float:
        """Seconds until the body or the monitor can show another frame (never less than 1 ms)."""
        t = max(0.0, t)
        wait = [screen_step - ((t + self.screen_offset) % screen_step)]
        typing = self._typing(t)
        if typing < self.type_length:
            wait.append(self.type_step - (typing % self.type_step))
            wait.append(self.type_length - typing)
        else:
            wait.append(self.type_cycle - typing)
        glance = self._glance(t)
        wait.append((self.glance_length - glance) if glance < self.glance_length else (self.glance_cycle - glance))
        breath = self._breath(t)
        wait.append((0.5 - breath if breath < 0.5 else 1.0 - breath) * self.breath_period)
        return max(0.001, min(wait))


def track_for(key: str, seat: int) -> IdleTrack:
    return IdleTrack(f"{key}-{seat}")


# ---- arrivals and leaves ------------------------------------------------------------------------
# A booking starts: the person walks in from the door and sits. A booking ends: they get up and walk out.
STAGGER_SECONDS = 1.8  # between the starts of two walks of the same moment
SEAT_SWAP_SECONDS = 1.2  # a newcomer waits this long for the person leaving the same seat
MAX_WALKS = 4  # per moment; a bigger crowd sits down or disappears at once


@dataclass
class Transition:
    kind: str  # "arrive" or "leave"
    seat: int
    entry: dict
    delay: float  # seconds after the moment it was triggered
    animated: bool  # false: appears / disappears at once (too many at the same moment, or no art for it)


def present_map(entries: Sequence[dict]) -> Dict[int, dict]:
    return {entry["seat"]: entry for entry in entries}


def plan_transitions(old: Dict[int, dict], new: Dict[int, dict]) -> List[Transition]:
    """What walks when the people at the desks change from `old` to `new` ({seat: stretch}).

    Leaves start first, a person every STAGGER_SECONDS in seat order; arrivals follow the same way, and a
    newcomer to a seat somebody is just leaving waits for them to get up. After MAX_WALKS of one kind the
    rest are not animated."""
    leaving = [(seat, entry) for seat, entry in sorted(old.items()) if seat not in new or new[seat]["name"] != entry["name"]]
    arriving = [(seat, entry) for seat, entry in sorted(new.items()) if seat not in old or old[seat]["name"] != entry["name"]]
    leave_seats = {seat for seat, _ in leaving}
    plan: List[Transition] = []
    for i, (seat, entry) in enumerate(leaving):
        plan.append(Transition("leave", seat, entry, i * STAGGER_SECONDS, i < MAX_WALKS))
    for i, (seat, entry) in enumerate(arriving):
        delay = i * STAGGER_SECONDS
        if seat in leave_seats:
            leave_index = next(j for j, (s, _) in enumerate(leaving) if s == seat)
            delay = max(delay, leave_index * STAGGER_SECONDS + SEAT_SWAP_SECONDS)
        plan.append(Transition("arrive", seat, entry, delay, i < MAX_WALKS))
    return plan


class Entrance:
    """One person walking between the door and a seat: a Visit played one way only."""

    def __init__(self, kind: str, key: str, path_in: Sequence[Tuple[float, float]], look: Tuple[float, float]):
        self.kind = kind
        self.key = key
        self.visit = Visit(key, path_in, look, 0.0)
        if kind == "arrive":
            self.start = 0.0
            self.duration = DOOR_FX + self.visit.walk_in
        else:
            self.start = DOOR_FX + self.visit.walk_in
            self.duration = self.visit.walk_out + DOOR_FX

    def pose(self, t: float) -> Pose:
        return self.visit.pose(self.start + t)

    def next_change(self, t: float, fps: float) -> Optional[float]:
        if t >= self.duration:
            return None
        return 1.0 / fps


__all__ = [
    "IdleTrack", "track_for", "Entrance", "Transition", "plan_transitions", "present_map", "flake_position",
    "light_is_on", "tree_light_position", "tree_light_faces_camera", "snow_step", "twinkle_step", "light_hour",
    "glow_at",
]
