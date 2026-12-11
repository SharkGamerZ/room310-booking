"""Measures the client's memory and CPU on a development machine (SDL dummy driver, no real screen).

usage: python3 tv-pi/tools/measure.py [--seconds 60] [--idle 10:28] [--walk 31:35] [--stand 38:55] -- <room310-tv run args>

It starts `python3 -m tvpi run <args>` (with SDL_VIDEODRIVER=dummy), samples /proc/<pid>/status and
/proc/<pid>/stat once a second, and prints the resident memory and the CPU use of three windows of the
run: idle (nothing moves), a visitor walking, a visitor standing. Pass a forced visit in the run args
(for example `--visit desensi:6@30`) so the windows line up. The numbers are a laptop's: a Raspberry
Pi 3 is several times slower, so read them as relative figures and measure there with the same tool.
"""
import argparse
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TICKS = os.sysconf("SC_CLK_TCK")


def read_proc(pid: int):
    with open(f"/proc/{pid}/status") as handle:
        fields = dict(line.split(":", 1) for line in handle.read().splitlines() if ":" in line)
    rss_kb = int(fields["VmRSS"].split()[0])
    peak_kb = int(fields["VmHWM"].split()[0])
    with open(f"/proc/{pid}/stat") as handle:
        parts = handle.read().rsplit(")", 1)[1].split()
    jiffies = int(parts[11]) + int(parts[12])  # utime + stime
    return rss_kb, peak_kb, jiffies


def window(samples, start, end):
    inside = [s for s in samples if start <= s[0] <= end]
    if len(inside) < 2:
        return None
    seconds = inside[-1][0] - inside[0][0]
    cpu = (inside[-1][3] - inside[0][3]) / TICKS / seconds * 100
    rss = max(s[1] for s in inside) / 1024
    return cpu, rss, seconds


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--idle", default="10:28")
    parser.add_argument("--walk", default="31:35")
    parser.add_argument("--stand", default="38:55")
    parser.add_argument("rest", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    run_args = [a for a in args.rest if a != "--"]

    env = dict(os.environ, SDL_VIDEODRIVER="dummy", TVPI_POWER="none", PYTHONDONTWRITEBYTECODE="1")
    command = [sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, {ROOT!r}); import tvpi.__main__ as m; sys.exit(m.main(sys.argv[1:]))", "run", *run_args]
    child = subprocess.Popen(command, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    samples = []
    started = time.monotonic()
    try:
        while time.monotonic() - started < args.seconds and child.poll() is None:
            try:
                rss, peak, jiffies = read_proc(child.pid)
            except OSError:
                break
            samples.append((time.monotonic() - started, rss, peak, jiffies))
            time.sleep(1.0)
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
    if not samples:
        print("the client did not start", file=sys.stderr)
        return 1
    print(f"samples: {len(samples)}, peak RSS {max(s[2] for s in samples) / 1024:.1f} MB, last RSS {samples[-1][1] / 1024:.1f} MB")
    for name, spec in (("idle", args.idle), ("walking", args.walk), ("standing", args.stand)):
        start, end = (float(v) for v in spec.split(":"))
        result = window(samples, start, end)
        if result is None:
            print(f"{name:9s} no data")
        else:
            cpu, rss, seconds = result
            print(f"{name:9s} window {start:.0f}-{end:.0f} s: CPU {cpu:.2f} % of one core, RSS up to {rss:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
