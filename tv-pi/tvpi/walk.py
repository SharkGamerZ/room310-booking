"""One visit as a timeline: a port of visitPose in src/lib/room3d/walk.ts.

World metres, x along the window wall, z towards the door. A pose says where the visitor is, which of
the 8 pre-drawn headings and poses to show, and how big (they pop in and shrink out at the door).
"""
import math
from dataclasses import dataclass
from typing import List, Optional, Sequence, Tuple

Point = Tuple[float, float]

WALK_SPEED = 0.85  # metres per second
STRIDE = 0.5  # metres per half cycle
DOOR_FX = 0.35  # pop in and shrink out at the door, seconds
TURN_SECONDS = 0.6
LOOK_AHEAD = 0.35
TALK_PERIOD = 6.0  # the hand gesture: up for 2.2 s of every 6 s
TALK_SECONDS = 2.2
TALK_OFFSET = 0.6  # first gesture shortly after arriving


def path_length(path: Sequence[Point]) -> float:
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(path, path[1:]))


def point_along(path: Sequence[Point], distance: float) -> Point:
    if not path:
        return (0.0, 0.0)
    left = max(0.0, distance)
    for a, b in zip(path, path[1:]):
        segment = math.hypot(b[0] - a[0], b[1] - a[1])
        if left <= segment and segment > 0:
            t = left / segment
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        left -= segment
    return path[-1]


def heading_to(a: Point, b: Point) -> float:
    return math.atan2(b[0] - a[0], b[1] - a[1])


def shortest_angle(a: float, b: float) -> float:
    delta = (b - a) % (2 * math.pi)
    if delta > math.pi:
        delta -= 2 * math.pi
    if delta < -math.pi:
        delta += 2 * math.pi
    return delta


def smooth(value: float) -> float:
    x = min(1.0, max(0.0, value))
    return x * x * (3 - 2 * x)


def ease_out_back(value: float) -> float:
    x = min(1.0, max(0.0, value))
    return 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2


def heading_at(path: Sequence[Point], distance: float) -> float:
    here = point_along(path, distance)
    ahead = point_along(path, distance + LOOK_AHEAD)
    if math.hypot(ahead[0] - here[0], ahead[1] - here[1]) < 1e-6:
        before = point_along(path, max(0.0, path_length(path) - 0.2))
        return heading_to(before, point_along(path, path_length(path)))
    return heading_to(here, ahead)


def heading_index(yaw: float) -> int:
    """Which of the 8 pre-drawn headings (45 degrees apart, 0 faces the door) is nearest."""
    return int(round(yaw / (math.pi / 4))) % 8


@dataclass
class Pose:
    state: str  # arriving, walking-in, standing, walking-out, leaving, gone
    x: float
    z: float
    heading: int
    frame: str  # stand, talk, w0, w1, w2
    scale: float


def walk_frame(phase: float) -> str:
    swing = math.sin(phase)
    if swing > 0.35:
        return "w1"
    if swing < -0.35:
        return "w2"
    return "w0"


class Visit:
    """A visit to a stop (a seat's neighbour, or the open floor) from the door and back."""

    def __init__(self, key: str, path_in: Sequence[Point], look: Point, stay: float, speed: float = WALK_SPEED):
        self.key = key
        self.path_in: List[Point] = [tuple(p) for p in path_in]  # type: ignore[misc]
        self.path_out: List[Point] = list(reversed(self.path_in))
        self.look = tuple(look)
        self.stay = float(stay)
        self.speed = speed
        self.length_in = path_length(self.path_in)
        self.length_out = path_length(self.path_out)
        self.stop = self.path_in[-1]
        self.walk_in = self.length_in / speed
        self.walk_out = self.length_out / speed

    @property
    def duration(self) -> float:
        return DOOR_FX + self.walk_in + self.stay + self.walk_out + DOOR_FX

    def foot_depth(self, pose: Pose) -> float:
        return (pose.x + pose.z) / math.sqrt(2)

    def pose(self, t: float) -> Pose:
        start = self.path_in[0]
        if t < 0:
            return Pose("gone", start[0], start[1], 0, "stand", 0.0)

        if t < DOOR_FX:
            yaw = heading_at(self.path_in, 0)
            return Pose("arriving", start[0], start[1], heading_index(yaw), "stand", ease_out_back(t / DOOR_FX))

        local = t - DOOR_FX
        if local < self.walk_in:
            distance = local * self.speed
            at = point_along(self.path_in, distance)
            yaw = heading_at(self.path_in, distance)
            return Pose("walking-in", at[0], at[1], heading_index(yaw), walk_frame(distance / STRIDE * math.pi), 1.0)

        local -= self.walk_in
        if local < self.stay:
            arrive = heading_at(self.path_in, self.length_in)
            look = heading_to(self.stop, self.look)
            yaw = arrive + shortest_angle(arrive, look) * smooth(local / TURN_SECONDS)
            talking = ((local + TALK_OFFSET) % TALK_PERIOD) < TALK_SECONDS and local > TURN_SECONDS
            return Pose("standing", self.stop[0], self.stop[1], heading_index(yaw), "talk" if talking else "stand", 1.0)

        local -= self.stay
        if local < self.walk_out:
            distance = local * self.speed
            at = point_along(self.path_out, distance)
            look = heading_to(self.stop, self.look)
            out = heading_at(self.path_out, distance)
            yaw = look + shortest_angle(look, out) * smooth(distance / 0.5)
            return Pose("walking-out", at[0], at[1], heading_index(yaw), walk_frame(distance / STRIDE * math.pi), 1.0)

        local -= self.walk_out
        end = self.path_out[-1]
        yaw = heading_at(self.path_out, self.length_out)
        if local < DOOR_FX:
            return Pose("leaving", end[0], end[1], heading_index(yaw), "stand", max(0.0, 1 - (local / DOOR_FX) ** 2))
        return Pose("gone", end[0], end[1], 0, "stand", 0.0)

    def next_change(self, t: float, fps: float) -> Optional[float]:
        """Seconds until the picture can change next: a frame time while moving, the gesture while standing."""
        if t >= self.duration:
            return None
        frame = 1.0 / fps
        local = t - DOOR_FX
        stand_from = DOOR_FX + self.walk_in
        stand_to = stand_from + self.stay
        moving = t < stand_from + TURN_SECONDS or t >= stand_to
        if moving or local < 0:
            return frame
        # Standing and turned: only the gesture switches.
        s = t - stand_from
        cycle = (s + TALK_OFFSET) % TALK_PERIOD
        until = (TALK_SECONDS - cycle) if cycle < TALK_SECONDS else (TALK_PERIOD - cycle)
        return max(frame, min(until, stand_to - t))
