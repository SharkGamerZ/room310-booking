"""The wall display's visitors: a port of src/tv/easter-eggs.ts.

The schedule comes from the date alone (a seeded random generator), so the browser /tv page and
this client show the same visits at the same minute. Keep this file in step with the TypeScript
one: tests/tv-pi-parity.test.ts compares both against tv-pi/tests/golden-visits.json.
"""
import math
from typing import Callable, Dict, List, Optional, Sequence, Set

MASK = 0xFFFFFFFF

# key, name on the chip, (fewest, most) visits a day, chance of walking to a desk
EASTER_EGGS = [
    {"key": "desensi", "name": "De Sensi", "visits": (2, 3), "desk_chance": 0.7},
    {"key": "pontarelli", "name": "Pontarelli", "visits": (2, 3), "desk_chance": 0.7},
]

# Visits start between 08:15 and 17:30 Rome time, minutes after midnight.
VISIT_WINDOW = (8 * 60 + 15, 17 * 60 + 30)
# No two visits start closer than this.
VISIT_GAP_MINUTES = 12


def hash_text(text: str) -> int:
    """FNV-1a over UTF-16 code units, like the TypeScript charCodeAt loop."""
    value = 2166136261
    data = text.encode("utf-16-le")
    for i in range(0, len(data), 2):
        unit = data[i] | (data[i + 1] << 8)
        value ^= unit
        value = (value * 16777619) & MASK
    return value


def seeded_random(seed: int) -> Callable[[], float]:
    """Mulberry32, the same numbers as the TypeScript generator."""
    state = [seed & MASK]

    def next_value() -> float:
        state[0] = (state[0] + 0x6D2B79F5) & MASK
        t = state[0]
        t = ((t ^ (t >> 15)) * (t | 1)) & MASK
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & MASK)) & MASK
        t &= MASK
        return ((t ^ (t >> 14)) & MASK) / 4294967296

    return next_value


def js_round(value: float) -> float:
    """Math.round: halves go up (Python's round goes to even)."""
    return math.floor(value + 0.5)


def visits_for_date(date: str, eggs: Optional[Sequence[dict]] = None) -> List[dict]:
    """All visits of one day, earliest first (dicts with the fields of the TypeScript Visit)."""
    eggs = EASTER_EGGS if eggs is None else eggs
    start_of_window, end_of_window = VISIT_WINDOW
    visits: List[dict] = []

    for egg in eggs:
        random = seeded_random(hash_text(f"room310-egg|{date}|{egg['key']}"))
        least, most = egg["visits"]
        count = least + math.floor(random() * (most - least + 1))
        slot = (end_of_window - start_of_window) / count
        for n in range(count):
            start = start_of_window + slot * n + 5 + random() * max(1, slot - 10)
            desk = random() < egg.get("desk_chance", 0.7)
            seat_pick = random()
            stay = (25 if desk else 30) + math.floor(random() * 21)
            visits.append(
                {
                    "id": f"{date}-{egg['key']}-{n + 1}",
                    "key": egg["key"],
                    "name": egg["name"],
                    "start_minute": start,
                    "kind": "desk" if desk else "chat",
                    "seat_pick": seat_pick,
                    "stay": stay,
                }
            )

    visits.sort(key=lambda visit: (visit["start_minute"], visit["key"]))
    for k in range(1, len(visits)):
        earliest = visits[k - 1]["start_minute"] + VISIT_GAP_MINUTES
        if visits[k]["start_minute"] < earliest:
            visits[k]["start_minute"] = earliest
    for visit in visits:
        visit["start_minute"] = js_round(visit["start_minute"] * 4) / 4
    return visits


def due_visit(
    visits: Sequence[dict], now_minute: float, started: Set[str], grace_minutes: float = 1.5
) -> Optional[dict]:
    """The visit that should be on the floor now (started less than `grace_minutes` ago, not shown yet)."""
    for visit in visits:
        if visit["id"] in started:
            continue
        if visit["start_minute"] <= now_minute < visit["start_minute"] + grace_minutes:
            return visit
    return None


def choose_seat(visit: dict, taken_seats: Sequence[int]) -> Optional[int]:
    """The seat a desk visit goes to, among the seats taken now. None for a chat or an empty room."""
    if visit["kind"] != "desk" or len(taken_seats) == 0:
        return None
    ordered = sorted(taken_seats)
    return ordered[min(len(ordered) - 1, math.floor(visit["seat_pick"] * len(ordered)))]


def visits_json(dates: Sequence[str]) -> Dict[str, list]:
    """The shape of the golden file: {date: [[id, startMinute, kind, seatPick, stay], ...]}."""
    return {
        date: [
            [v["id"], v["start_minute"], v["kind"], v["seat_pick"], v["stay"]]
            for v in visits_for_date(date)
        ]
        for date in dates
    }
