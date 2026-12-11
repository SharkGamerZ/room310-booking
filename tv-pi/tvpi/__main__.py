"""room310-tv: run the display, pair it, fetch the art, update it.

  python3 -m tvpi run            the display (what the systemd service runs)
  python3 -m tvpi pair           type the display code once; stores the token (mode 600)
  python3 -m tvpi sync-art       download the art now and exit
  python3 -m tvpi update         fetch a new program version from the site now (the service does it by itself)
  python3 -m tvpi power-test     manual diagnostic only: monitor off for 10 seconds, then on (the display never switches the monitor off by itself)
"""
import argparse
import logging
import os
import sys
import time
from typing import List, Optional

from . import config
from .artstore import ArtStore
from .net import Api, NetworkError, NotPaired, PairingRefused, TokenStore
from .power import Power, mode_from_env
from .romeclock import RomeClock, parse_at
from .update import UpdateError, Updater, describe_version

log = logging.getLogger("tvpi")


def setup_logging(verbose: bool) -> None:
    # journald adds the time; keep the lines short and few.
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(levelname)s %(name)s: %(message)s",
        stream=sys.stderr,
    )


def make_display(size: Optional[str]):
    import pygame

    def open_display():
        pygame.display.init()
        if size:
            width, height = (int(v) for v in size.lower().split("x"))
            surface = pygame.display.set_mode((width, height))
        else:
            surface = pygame.display.set_mode((0, 0), pygame.FULLSCREEN)
        pygame.mouse.set_visible(False)
        pygame.event.clear()
        return surface

    def close_display() -> None:
        pygame.display.quit()

    def flip(rects: List) -> None:
        if rects:
            pygame.display.update(rects)
        else:
            pygame.display.flip()
        # Input events pile up on a console otherwise; nobody listens to them.
        pygame.event.clear()

    return open_display, close_display, flip


def cmd_run(args: argparse.Namespace) -> int:
    from .app import App, install_signal_handlers, peak_rss_mb, rss_mb
    from .profile import Profile

    api = Api(args.url)
    tokens = TokenStore(args.token or config.token_path())
    api.token = tokens.load()
    art = ArtStore(args.art or config.art_dir())
    open_display, close_display, flip = make_display(args.size or os.environ.get("TVPI_SIZE"))

    clock = RomeClock()
    pinned = False
    if args.at:
        parsed = parse_at(args.at)
        if parsed is None:
            print("--at wants 2026-12-10T10:30", file=sys.stderr)
            return 2
        clock.set(*parsed)
        pinned = True

    updater = None
    if not pinned and not args.no_update and os.path.islink(os.path.join(config.app_dir(), "current")):
        # Only an installed client (releases/current) updates itself; a checkout on a laptop never does.
        updater = Updater(api, config.app_dir(), config.update_state_path())

    app = App(api, tokens, art, open_display, close_display, flip, clock=clock, pinned=pinned, updater=updater,
              animate=not args.no_anim, show_fps=args.fps)
    install_signal_handlers(app)

    profiler = None
    if args.profile is not None:
        profiler = Profile(args.profile)
        app.profile = profiler
        app.exit_at = time.monotonic() + args.profile

    if args.snapshot or args.visit:
        import pygame

        def save(path: str) -> None:
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
            pygame.image.save(app.screen, path)
            log.info("saved %s", path)

        app.save_screen = save
        for spec in args.snapshot or []:
            path, _, seconds = spec.rpartition(":")
            app.snapshots.append((time.monotonic() + float(seconds), path))
        if args.visit:
            name, _, rest = args.visit.partition("@")
            key, _, seat = name.partition(":")
            app.force_visit = (key, int(seat) if seat else None)
            app.force_visit_at = time.monotonic() + float(rest or 2)
    if args.exit_after:
        app.exit_at = time.monotonic() + args.exit_after

    try:
        app.run()
    except KeyboardInterrupt:
        app.shutdown()
    if profiler is not None:
        print(profiler.summary(rss_mb(), peak_rss_mb()))
    return 0  # also after "new program installed": systemd starts the new code (Restart=always)


def cmd_pair(args: argparse.Namespace) -> int:
    api = Api(args.url)
    store = TokenStore(args.token or config.token_path())
    code = args.code or input("Display code (admin page, \"Office display\"): ").strip()
    try:
        token = api.login(code)
    except PairingRefused as error:
        print(f"Refused: {error}", file=sys.stderr)
        return 1
    except NetworkError as error:
        print(f"No answer from {api.base_url}: {error}", file=sys.stderr)
        return 1
    store.save(token)
    print(f"Paired. Token saved to {store.path} (mode 600).")
    return 0


def cmd_sync_art(args: argparse.Namespace) -> int:
    api = Api(args.url)
    art = ArtStore(args.art or config.art_dir())
    try:
        result = art.sync(api, progress=lambda name: print("downloaded", name))
    except (NetworkError, ValueError) as error:
        print(f"Art sync failed: {error}", file=sys.stderr)
        return 1
    print(f"Art {result.version}: {len(result.downloaded)} downloaded, {result.unchanged} unchanged, {len(result.removed)} removed.")
    return 0


def cmd_update(args: argparse.Namespace) -> int:
    api = Api(args.url)
    updater = Updater(api, config.app_dir(), config.update_state_path())
    try:
        result = updater.check(force=args.force, progress=lambda name: print("downloaded", name))
    except (NetworkError, UpdateError) as error:
        print(f"Update failed: {error}", file=sys.stderr)
        return 1
    if result.status == "updated":
        print(f"Updated {result.previous} -> {result.version} ({len(result.downloaded)} downloaded, {result.reused} unchanged).")
        print("Run it now:  sudo systemctl restart room310-tv")
    elif result.status == "skipped":
        print(f"{result.version} was rolled back before and is not installed again (use --force to try it anyway).")
    else:
        print(f"Already current: {result.version}.")
    return 0


def cmd_power_test(args: argparse.Namespace) -> int:
    """Switch the monitor off for a few seconds exactly as the service does (stop the service first)."""
    power = Power(mode_from_env(), tty=os.environ.get("TVPI_TTY", "/dev/tty1"))
    open_display, close_display, _ = make_display(None)
    surface = open_display()
    surface.fill((0, 0, 0))
    import pygame

    pygame.display.flip()
    print(f"Mode {power.mode}. The monitor should go off now for {args.seconds} seconds.", flush=True)
    method = power.off(close_display, open_display)
    if method is None:
        print("No method worked: the monitor stays on (the display shows black).", flush=True)
        time.sleep(args.seconds)
        close_display()
        return 1
    print(f"Method that ran: {method}", flush=True)
    time.sleep(args.seconds)
    power.on()
    print("Monitor on again.", flush=True)
    close_display()
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="room310-tv", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("-v", "--verbose", action="store_true")
    sub = parser.add_subparsers(dest="command", required=True)

    def common(p: argparse.ArgumentParser) -> None:
        p.add_argument("--url", default=config.base_url())
        p.add_argument("--token", help="token file (default: the state folder)")
        p.add_argument("--art", help="art cache folder (default: the state folder)")

    run = sub.add_parser("run")
    common(run)
    run.add_argument("--size", help="window size WxH instead of full screen (laptop tests)")
    run.add_argument("--at", help="pin the clock to this Rome time, e.g. 2026-12-10T11:00 (tests, screenshots)")
    run.add_argument("--snapshot", action="append", help="FILE:SECONDS, save the screen after that long (repeatable)")
    run.add_argument("--visit", help="start a visit: desensi, pontarelli:6, desensi@5 (seat after a colon, seconds after @)")
    run.add_argument("--no-anim", action="store_true", help="the still room: no idle loops, snow, lights or arrival walks (visitors still walk)")
    run.add_argument("--fps", action="store_true", help="debug: frames per second and memory in the corner and in the log")
    run.add_argument("--profile", type=float, metavar="SECONDS", help="run for this long, then print average fps, pixels pushed, CPU seconds and RSS")
    run.add_argument("--no-update", action="store_true", help="do not check the site for a new program version")
    run.add_argument("--exit-after", type=float, help="stop after this many seconds (tests)")
    run.set_defaults(func=cmd_run)

    pair = sub.add_parser("pair")
    common(pair)
    pair.add_argument("--code", help="the display code (asked on the console when omitted)")
    pair.set_defaults(func=cmd_pair)

    sync = sub.add_parser("sync-art")
    common(sync)
    sync.set_defaults(func=cmd_sync_art)

    update = sub.add_parser("update")
    common(update)
    update.add_argument("--force", action="store_true", help="ignore the cached manifest and the rolled-back list")
    update.set_defaults(func=cmd_update)

    version = sub.add_parser("version")
    version.set_defaults(func=lambda _args: print(describe_version()) or 0)

    power = sub.add_parser("power-test")
    power.add_argument("--seconds", type=int, default=10)
    power.set_defaults(func=cmd_power_test)

    args = parser.parse_args(argv)
    setup_logging(args.verbose)
    try:
        return args.func(args)
    except NotPaired:
        print("Not paired: run `room310-tv pair`.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
