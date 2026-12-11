"""layout.json of the art (scripts/tv-pi/pack_art.py): the camera, seats, sprites and paths."""
import json
import math
from typing import Dict, List, Optional, Tuple

POSES = ("stand", "talk", "w0", "w1", "w2")


class Layout:
    def __init__(self, data: dict):
        if data.get("schema") != 1:
            raise ValueError(f"unknown layout schema {data.get('schema')}")
        self.data = data
        self.width, self.height = data["canvas"]
        # Render scale of the art: 2 means the picture is twice the size of the old 646 x 560 one.
        self.scale: float = float(data.get("scale", 1))
        proj = data["project"]
        self._origin = proj["origin"]
        self._ex, self._ey, self._ez = proj["ex"], proj["ey"], proj["ez"]
        self.hours: List[int] = data["hours"]
        self.edge: Tuple[int, int, int] = tuple(data["edge"])  # type: ignore[assignment]
        self.walk_stride: float = data["walk_stride"]
        self.paths: Dict[str, Optional[dict]] = data["paths"]
        self.seats: Dict[str, dict] = data["seats"]
        self.people: Dict[str, dict] = data["people"]
        self.walkers: Dict[str, dict] = data["walkers"]
        self.occ: dict = data["occ"]
        self.december: Optional[dict] = data.get("december")
        # The idle frames (older art has none): pose names, monitor frames per loop, seconds per monitor frame, the tree.
        idle = data.get("idle") or {}
        self.idle_poses: List[str] = list(idle.get("poses", []))
        self.screen_frames: int = int(idle.get("screen_frames", 1))
        self.screen_step: float = float(idle.get("screen_step", 0.5))
        self.tree: Optional[dict] = data.get("tree")

    @classmethod
    def load(cls, path: str) -> "Layout":
        with open(path, "r", encoding="utf-8") as handle:
            return cls(json.load(handle))

    def project(self, x: float, y: float, z: float) -> Tuple[float, float]:
        """Metres in the room (x along the window wall, y up, z towards the door) to art pixels."""
        return (
            self._origin[0] + x * self._ex[0] + y * self._ey[0] + z * self._ez[0],
            self._origin[1] + x * self._ex[1] + y * self._ey[1] + z * self._ez[1],
        )

    def nearest_hour(self, hour: int) -> int:
        return min(self.hours, key=lambda h: (abs(h - hour), h))

    def tint(self, hour: int) -> Tuple[float, float, float]:
        t = self.data["tints"][str(self.nearest_hour(hour))]
        return (t[0], t[1], t[2])

    def tint_at(self, hour: float) -> Tuple[float, float, float]:
        """The light tint at a fractional hour: the two nearest hours of the art, mixed."""
        low = min(self.hours[-1], max(self.hours[0], int(math.floor(hour))))
        high = min(self.hours[-1], low + 1) if low in self.hours else low
        mix = 0.0 if high == low else min(1.0, max(0.0, hour - low))
        a, b = self.tint(low), self.tint(high)
        return (a[0] + (b[0] - a[0]) * mix, a[1] + (b[1] - a[1]) * mix, a[2] + (b[2] - a[2]) * mix)

    def idle_layers(self, key: str, seat: int) -> dict:
        """{'body': {at, size, frames: {pose: rect}}, 'screen': {...}} of a person on a seat, or {}."""
        person = self.people.get(key) or self.people.get("guest")
        if person is None:
            return {}
        found = person["seats"].get(str(seat))
        return {} if found is None else found.get("idle", {})

    def has_walker(self, key: str) -> bool:
        return key in self.walkers

    def seat_depth(self, seat: int) -> float:
        """Distance toward the camera of a seat: bigger is nearer, so it is drawn later."""
        x, z = self.seats[str(seat)]["world"]
        return (x + z) / math.sqrt(2)

    def person_sprite(self, key: str, seat: int) -> Optional[dict]:
        person = self.people.get(key) or self.people.get("guest")
        if person is None:
            return None
        found = person["seats"].get(str(seat))
        return None if found is None else {"atlas": person["atlas"], **found}

    def walker_frame(self, key: str, heading: int, pose: str) -> Optional[dict]:
        walker = self.walkers.get(key)
        if walker is None:
            return None
        frames = walker["frames"].get(str(heading % 8), {})
        found = frames.get(pose) or frames.get("stand")
        return None if found is None else {"atlas": walker["atlas"], **found}

    def path_for(self, seat: Optional[int]) -> Optional[dict]:
        return self.paths.get("chat" if seat is None else str(seat))
