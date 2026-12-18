"""Screenshots of the real client for the four kinds of screen, against a fake server (SDL dummy driver).

usage: python3 tv-pi/tools/capture.py <out dir> [--sizes 1280x1024,1920x1080] [--art <art dir>] [--only day,night]

Runs `python3 -m tvpi run --at ... --snapshot ...` once per size and scenario, with the art of public/tv-pi
served by a local fake server, and writes <out dir>/<scenario>-<width>x<height>.png.
"""
import argparse
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

from tests.helpers import ART_DIR, Served  # noqa: E402
from tvpi import __main__ as entry  # noqa: E402

ROSTER = [
    {"seat": 1, "name": "Lorenzo", "sprite": "lorenzo", "from": 8, "to": 17},
    {"seat": 2, "name": "Chiara", "sprite": "chiara", "from": 8, "to": 13},
    {"seat": 3, "name": "Elia", "sprite": "elia", "from": 10, "to": 18},
    {"seat": 4, "name": "Francesco", "sprite": "francesco", "from": 9, "to": 18},
    {"seat": 5, "name": "Vladimiro", "sprite": "vladimiro", "from": 8, "to": 19},
    {"seat": 6, "name": "Matteo", "sprite": "matteo", "from": 9, "to": 14},
    {"seat": 8, "name": "Taha", "sprite": "taha", "from": 10, "to": 19},
    {"seat": 9, "name": "Sara", "sprite": "guest", "from": 13, "to": 18},
]
MONDAY = [
    {"seat": 1, "name": "Lorenzo", "sprite": "lorenzo", "from": 9, "to": 17},
    {"seat": 4, "name": "Francesco", "sprite": "francesco", "from": 8, "to": 16},
    {"seat": 5, "name": "Vladimiro", "sprite": "vladimiro", "from": 8, "to": 19},
    {"seat": 7, "name": "Marco", "sprite": "marco", "from": 10, "to": 15},
]


def payload(date, seconds, phase, closed, next_day, roster, next_roster):
    return {
        "v": 1, "version": 7, "serverTime": date + "T00:00:00Z", "date": date, "seconds": seconds, "phase": phase,
        "open": [7, 19], "next": next_day, "closed": closed, "roster": roster, "nextRoster": next_roster,
    }


# name: (--at, payload)
SCENARIOS = {
    "day": ("2026-12-10T11:20", payload("2026-12-10", 11 * 3600 + 1200, "open", None, "2026-12-11", ROSTER, MONDAY)),
    "night": ("2026-12-10T22:00", payload("2026-12-10", 22 * 3600, "after", None, "2026-12-11", ROSTER, MONDAY)),
    "saturday": ("2026-12-12T11:20", payload("2026-12-12", 11 * 3600 + 1200, "closed", None, "2026-12-14", [], MONDAY)),
    "closed": ("2026-12-08T11:20", payload("2026-12-08", 11 * 3600 + 1200, "closed", "Immacolata Concezione", "2026-12-09", [], MONDAY)),
}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("out")
    parser.add_argument("--sizes", default="1280x1024,1920x1080")
    parser.add_argument("--only", default="")
    parser.add_argument("--art", default="")
    args = parser.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    only = [n for n in args.only.split(",") if n] or list(SCENARIOS)

    files = {}
    for name in os.listdir(ART_DIR):
        with open(os.path.join(ART_DIR, name), "rb") as handle:
            files[f"/tv-pi/{name}"] = handle.read()
    with tempfile.TemporaryDirectory() as folder:
        token = os.path.join(folder, "token")
        with open(token, "w") as handle:
            handle.write("b" * 32 + "\n")
        os.chmod(token, 0o600)
        art = args.art or os.path.join(folder, "art")
        for size in args.sizes.split(","):
            for name in only:
                at, data = SCENARIOS[name]
                served = dict(files)
                served["/api/version"] = b'{"v": 7}'
                served["/api/tv/pi"] = json.dumps(data).encode()
                shot = os.path.abspath(os.path.join(args.out, f"{name}-{size}.png"))
                with Served(served) as server:
                    code = entry.main(
                        ["run", "--url", server.url, "--token", token, "--art", art, "--size", size, "--at", at,
                         "--snapshot", f"{shot}:2.5", "--exit-after", "3", "--no-update"]
                    )
                print(f"{name} {size}: exit {code} -> {shot}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
