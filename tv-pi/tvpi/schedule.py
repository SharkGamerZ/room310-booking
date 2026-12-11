"""When the display is on and how often it asks the server. Pure logic, no clock of its own."""
from typing import Optional

from .config import NIGHT_POLL_SECONDS, POLL_SECONDS, REFRESH_SECONDS
from .romeclock import DAY_NAMES, weekday_index


def phase_at(payload: Optional[dict], date: str, hour: int) -> str:
    """'open' (office hours of an open day), 'before', 'after' or 'closed'.

    The payload knows today's phase and the next open day; with the local clock that is enough to
    follow the day without asking again (an unknown future day counts as closed until the next look).
    """
    if payload is None:
        return "closed"
    opens, closes = payload["open"]
    if date == payload["date"]:
        if payload["phase"] == "closed":
            return "closed"
    elif date != payload.get("next"):
        return "closed"
    if hour < opens:
        return "before"
    if hour >= closes:
        return "after"
    return "open"


def roster_for(payload: Optional[dict], date: str) -> Optional[list]:
    """The roster of `date`: today's, or the next open day's (`nextRoster`); None when the payload does
    not know that day (fetch again)."""
    if payload is None:
        return None
    if payload["date"] == date:
        return payload["roster"]
    if payload.get("next") == date and payload.get("nextRoster") is not None:
        return payload["nextRoster"]
    return None


# The screens outside office hours.
KINDS = ("before", "after", "weekend", "closed")


def closed_screen(payload: dict, date: str, seconds: float) -> dict:
    """What the display shows when the office is not open: which kind of screen it is, the note under
    the clock, the day the table lists (the next working day: today itself before opening time) with
    its roster, and whether the room is lit as by day or as by night. The monitor stays on.

    Returns {kind, ribbon, title, pill, roster, target, night}.
    """
    opens, closes = payload["open"]
    hour = int(seconds // 3600)
    phase = phase_at(payload, date, hour)
    label = payload.get("closed") if date == payload["date"] else None
    if phase == "before":
        kind, ribbon, target = "before", f"OPENS AT {opens:02d}:00", date
    elif phase == "after":
        kind, ribbon, target = "after", "CLOSED FOR TODAY", None
    elif label:
        kind, ribbon, target = "closed", label.upper(), None
    elif weekday_index(date) >= 5:
        kind, ribbon, target = "weekend", "WEEKEND", None
    else:
        kind, ribbon, target = "closed", "CLOSED", None
    if target is None:
        following = payload.get("next")
        if following and following > date:
            target = following
    roster = roster_for(payload, target) if target else None
    if target:
        day = int(target[8:10])
        title = f"{DAY_NAMES[weekday_index(target)].upper()} {day}"
        pill = "today" if target == date else "next day"
    else:
        title, pill = "NEXT WORKING DAY", ""
    return {
        "kind": kind,
        "ribbon": ribbon,
        "title": title,
        "pill": pill,
        "roster": roster if roster is not None else [],
        "known": roster is not None,
        "target": target,
        "night": hour < opens or hour >= closes,
    }


def poll_seconds(phase: str) -> float:
    return POLL_SECONDS if phase == "open" else NIGHT_POLL_SECONDS


def seconds_to_phase_change(payload: Optional[dict], date: str, seconds: float) -> Optional[float]:
    """Seconds until the next hour boundary of the office day (opening or closing), or None."""
    if payload is None:
        return None
    opens, closes = payload["open"]
    for boundary in (opens * 3600, closes * 3600):
        if seconds < boundary:
            return boundary - seconds
    return None


__all__ = ["phase_at", "roster_for", "closed_screen", "poll_seconds", "seconds_to_phase_change", "REFRESH_SECONDS"]
