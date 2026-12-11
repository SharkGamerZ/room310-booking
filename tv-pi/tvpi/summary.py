"""What the screen shows, worked out from the roster of /api/tv/pi and the hour (src/tv/summary.ts)."""
from typing import Dict, List, Optional, Sequence

SEAT_COUNT = 10


def present_at(roster: Sequence[dict], hour: int) -> Dict[int, dict]:
    """Who sits where at a whole hour: {seat: stretch}."""
    return {entry["seat"]: entry for entry in roster if entry["from"] <= hour < entry["to"]}


def who_is_in(roster: Sequence[dict], hour: int) -> List[dict]:
    return [present_at(roster, hour)[seat] for seat in sorted(present_at(roster, hour))]


def free_seat_count(roster: Sequence[dict], hour: int) -> int:
    return SEAT_COUNT - len(present_at(roster, hour))


def day_events(roster: Sequence[dict], hour: int, start: int, end: int) -> List[dict]:
    """Arrivals and departures later today, earliest first; leaving at closing time is not listed."""
    events: List[dict] = []
    first = max(start, hour)
    before = present_at(roster, first)
    for h in range(first + 1, end):
        after = present_at(roster, h)
        for seat in sorted(set(before) | set(after)):
            was, now = before.get(seat), after.get(seat)
            if was and now and was["name"] == now["name"]:
                continue
            if was:
                events.append({"hour": h, "kind": "leaves", "name": was["name"], "seat": seat})
            if now:
                events.append({"hour": h, "kind": "arrives", "name": now["name"], "seat": seat})
        before = after
    # Arrivals first within an hour: "Marco arrives, Elia leaves".
    events.sort(key=lambda e: (e["hour"], 0 if e["kind"] == "arrives" else 1, e["seat"]))
    return events


def sprite_for(entry: Optional[dict]) -> str:
    return entry["sprite"] if entry else "guest"
