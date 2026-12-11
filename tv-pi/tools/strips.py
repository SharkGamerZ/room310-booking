"""Filmstrips of the animated client (SDL dummy driver, real time, fake server): arrivals, leaves, idle loops.

usage: python3 tv-pi/tools/strips.py <out dir> [--only arrive,leave,idle] [--size 1280x1024]

Each strip is six screenshots taken while the client runs with a pinned clock a few seconds before the hour at which
someone arrives or leaves. Writes <out>/<name>-1.png .. -6.png and <out>/<name>-strip.png (3 x 2 grid).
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

import pygame  # noqa: E402

from tests.helpers import ART_DIR, Served  # noqa: E402
from tools.capture import MONDAY, ROSTER, payload  # noqa: E402
from tvpi import __main__ as entry  # noqa: E402

DATE = "2026-12-10"

# name: (clock, seconds into the day, snapshot times in seconds of the run, roster)
STRIPS = {
    # Chiara leaves and Sara arrives at 13:00.
    "arrive": ("12:59:55", 12 * 3600 + 59 * 60 + 55, [1.0, 6.5, 8.5, 10.5, 12.5, 15.0]),
    # Matteo leaves at 14:00.
    "leave": ("13:59:57", 13 * 3600 + 59 * 60 + 57, [1.0, 3.6, 4.6, 5.6, 6.6, 8.5]),
    # Nothing arrives or leaves: the seated people's own loops.
    "idle": ("11:20:00", 11 * 3600 + 1200, [1.0, 2.5, 4.0, 5.5, 7.0, 8.5]),
}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("out")
    parser.add_argument("--only", default="")
    parser.add_argument("--size", default="1280x1024")
    args = parser.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    only = [n for n in args.only.split(",") if n] or list(STRIPS)
    width, height = (int(v) for v in args.size.split("x"))

    files = {}
    for name in os.listdir(ART_DIR):
        with open(os.path.join(ART_DIR, name), "rb") as handle:
            files[f"/tv-pi/{name}"] = handle.read()
    with tempfile.TemporaryDirectory() as folder:
        token = os.path.join(folder, "token")
        with open(token, "w") as handle:
            handle.write("b" * 32 + "\n")
        os.chmod(token, 0o600)
        for name in only:
            clock, seconds, times = STRIPS[name]
            data = payload(DATE, seconds, "open", None, "2026-12-11", ROSTER, MONDAY)
            served = dict(files)
            served["/api/version"] = b'{"v": 7}'
            served["/api/tv/pi"] = json.dumps(data).encode()
            snapshots = []
            for k, at in enumerate(times, 1):
                shot = os.path.abspath(os.path.join(args.out, f"{name}-{k}.png"))
                snapshots += ["--snapshot", f"{shot}:{at}"]
            with Served(served) as server:
                code = entry.main(
                    ["run", "--url", server.url, "--token", token, "--art", os.path.join(folder, "art-" + name),
                     "--size", args.size, "--at", f"{DATE}T{clock}", "--exit-after", str(times[-1] + 1.5), "--no-update", *snapshots]
                )
            print(f"{name}: exit {code}")
            pygame.display.init()
            sheet = pygame.Surface((width * 3, height * 2))
            for k in range(len(times)):
                frame = pygame.image.load(os.path.join(args.out, f"{name}-{k + 1}.png"))
                sheet.blit(frame, ((k % 3) * width, (k // 3) * height))
            pygame.image.save(sheet, os.path.join(args.out, f"{name}-strip.png"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
