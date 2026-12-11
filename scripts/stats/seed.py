"""Seed SQL for the stats screenshots. Local databases only.

usage: python3 seed.py sparse|full > out.sql
sparse: like the live data after the demo clear (Matteo 7 bookings, Vladimiro away 11 and 14-18 Dec).
full:   about two months of a busy office, owners away now and then, guests, half days.
"""
import random
import sys
from datetime import date, timedelta

mode = sys.argv[1]
rnd = random.Random(310)
H0, H1 = 7, 19
out = []


def q(v):
    return "NULL" if v is None else (str(v) if isinstance(v, int) else "'" + str(v).replace("'", "''") + "'")


def ins(table, **cols):
    out.append(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join(q(v) for v in cols.values())});")


nid = 0


def booking(pid, d, seat, a, b, guest=None):
    global nid
    nid += 1
    ins("bookings", id=f"s{nid}", person_id=pid, date=d.isoformat(), seat=seat, start_hour=a, end_hour=b,
        is_guest=1 if guest else 0, guest_name=guest, created_at=f"{d.isoformat()}T06:00:00.000Z", demo=0)


def away(pid, d, a=H0, b=H1):
    for h in range(a, b):
        ins("releases", person_id=pid, date=d.isoformat(), hour=h, created_at=f"{d.isoformat()}T05:00:00.000Z", demo=0)


def person(pid, name, created):
    ins("people", id=pid, name=name, name_key=name.lower(), fixed_seat=None, created_at=created + "T08:00:00.000Z", visitor=0)


def weekdays(a, b):
    d = a
    while d <= b:
        if d.weekday() < 5:
            yield d
        d += timedelta(days=1)


CLOSED = {date(2026, 12, 7), date(2026, 12, 8)}

if mode == "sparse":
    person("p-matteo", "Matteo", "2026-12-04")
    for d in [(12, 4), (12, 9), (12, 10), (12, 11), (12, 14), (12, 15), (12, 16)]:
        booking("p-matteo", date(2026, d[0], d[1]), 2, 8, 19)
    away("p-vladimiro", date(2026, 12, 11))
    for d in weekdays(date(2026, 12, 14), date(2026, 12, 18)):
        away("p-vladimiro", d)
else:
    start = date(2026, 10, 5)
    out.append(f"UPDATE people SET created_at = '{start.isoformat()}T08:00:00.000Z';")
    out.append("INSERT OR REPLACE INTO closed_days (date, label, source) VALUES ('2026-11-13', 'Power cut', 'admin');")
    names = ["Matteo", "Elia", "Chiara", "Andrea", "Marco", "Saverio", "Gigi"]
    for n in names:
        person("p-" + n.lower(), n, start.isoformat())
    # weekday weights: Tue-Thu busy, Mon and Fri quiet
    weight = {0: 0.45, 1: 0.8, 2: 0.9, 3: 0.85, 4: 0.35}
    owners = {"p-lorenzo": 1, "p-francesco": 4, "p-vladimiro": 5, "p-taha": 10}
    shared = [2, 3, 6, 7, 8, 9]
    closed = CLOSED | {date(2026, 11, 13)}
    for d in weekdays(start, date(2026, 12, 18)):
        if d in closed:
            continue
        taken = {}  # seat -> list of (a, b)
        # owners away: about one day in five, sometimes only half
        for pid, seat in owners.items():
            if rnd.random() < 0.2:
                if rnd.random() < 0.5:
                    away(pid, d)
                    taken[seat] = []
                else:
                    away(pid, d, 13, H1)
                    taken[seat] = [(H0, 13)]
            else:
                taken[seat] = [(H0, H1)]
        for s in shared:
            taken.setdefault(s, [])

        def free(seat, a, b):
            return all(b <= x or a >= y for x, y in taken[seat])

        def place(pid, a, b, guest=None):
            seats = [s for s in list(owners.values()) + shared if free(s, a, b) and s in taken]
            rnd.shuffle(seats)
            seats.sort(key=lambda s: (s not in shared, 0))
            if seats:
                booking(pid, d, seats[0], a, b, guest)
                taken[seats[0]].append((a, b))

        crowd = [n for n in names if rnd.random() < weight[d.weekday()]]
        for n in crowd:
            kind = rnd.random()
            if kind < 0.6:
                a, b = H0 + rnd.choice([1, 2]), H1 - rnd.choice([0, 1])
            elif kind < 0.8:
                a, b = H0 + 1, 13
            else:
                a, b = 13, H1
            place("p-" + n.lower(), a, b)
        if crowd and rnd.random() < 0.18:
            place("p-" + rnd.choice(crowd).lower(), 10, 16, guest=rnd.choice(["Anna", "Luca", "Prof. Rossi"]))

print("\n".join(out))
