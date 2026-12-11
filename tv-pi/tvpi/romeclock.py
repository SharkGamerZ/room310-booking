"""The office clock of the display.

The Pi's own clock and time zone are not trusted. Every reply of /api/tv/pi says what time it is in
Rome (the date and the seconds since midnight); in between the clock runs on the monotonic timer.
Summer time changes happen at night while the display sleeps, and the next reply fixes the clock.
"""
import datetime
import time
from typing import Callable, Optional, Tuple

DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]


def add_days(date: str, days: int) -> str:
    return (datetime.date.fromisoformat(date) + datetime.timedelta(days=days)).isoformat()


def weekday_index(date: str) -> int:
    """0 = Monday."""
    return datetime.date.fromisoformat(date).weekday()


def long_date(date: str) -> str:
    """"Thursday 10 December"."""
    day = datetime.date.fromisoformat(date)
    return f"{DAY_NAMES[day.weekday()]} {day.day} {MONTH_NAMES[day.month - 1]}"


def parse_at(value: str) -> Optional[Tuple[str, float]]:
    """"2026-12-10T10:30" (Rome wall time) to (date, seconds since midnight)."""
    try:
        stamp = datetime.datetime.fromisoformat(value)
    except ValueError:
        return None
    return stamp.date().isoformat(), stamp.hour * 3600 + stamp.minute * 60 + stamp.second


class RomeClock:
    def __init__(self, monotonic: Callable[[], float] = time.monotonic):
        self._monotonic = monotonic
        self._date: Optional[str] = None
        self._seconds = 0.0
        self._anchor = 0.0

    @property
    def known(self) -> bool:
        return self._date is not None

    def set(self, date: str, seconds: float) -> None:
        self._date = date
        self._seconds = float(seconds)
        self._anchor = self._monotonic()

    def now(self) -> Tuple[str, float]:
        """(Rome date, seconds since Rome midnight)."""
        if self._date is None:
            raise RuntimeError("clock not set")
        total = self._seconds + (self._monotonic() - self._anchor)
        date = self._date
        days = int(total // 86400)
        if days:
            date = add_days(date, days)
            total -= days * 86400
        return date, total

    def minute_of_day(self) -> float:
        return self.now()[1] / 60

    def hour(self) -> int:
        return int(self.now()[1] // 3600)

    def seconds_to_next_minute(self) -> float:
        seconds = self.now()[1]
        return 60 - (seconds % 60)

    def text(self) -> str:
        seconds = self.now()[1]
        return f"{int(seconds // 3600):02d}:{int(seconds % 3600 // 60):02d}"
