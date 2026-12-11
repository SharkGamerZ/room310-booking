"""The display program: one loop that sleeps until something is due.

The monitor is never switched off: nights, weekends and closed days show the room dimmed with the
next working day's bookings. Nothing is polled in a busy loop. The loop waits on a queue with a timeout; it wakes for a network
result, for the next minute of the clock, for the next poll, for the next frame of a walking visitor,
and at least every 30 seconds to tell systemd it is alive. The screen is redrawn only when what it
shows has changed.

Network calls run in one helper thread, so a slow server never freezes the animation.
"""
import logging
import os
import queue
import signal
import socket
import threading
import time
from typing import Callable, Dict, List, Optional, Tuple

from . import anim, config, eggs, schedule, summary
from .artstore import ArtStore
from .layout import Layout
from .net import Api, NetworkError, NotPaired, TokenStore
from .romeclock import RomeClock, add_days, long_date
from .update import Updater, describe_version
from .walk import Visit

log = logging.getLogger("tvpi")

WATCHDOG_SECONDS = 30
UNPAIRED_RECHECK_SECONDS = 30
ART_RETRY_SECONDS = 30
ART_FAIL_RETRY_SECONDS = 3600


def notify(message: str) -> None:
    """systemd sd_notify without a library: a datagram to $NOTIFY_SOCKET."""
    address = os.environ.get("NOTIFY_SOCKET")
    if not address:
        return
    if address.startswith("@"):
        address = "\0" + address[1:]
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.connect(address)
            sock.sendall(message.encode())
    except OSError:
        pass


class Fetcher(threading.Thread):
    """Runs the network jobs one at a time and hands the results to the main loop."""

    def __init__(self, api: Api, art: ArtStore, results: "queue.Queue[tuple]", updater: Optional[Updater] = None):
        super().__init__(name="fetcher", daemon=True)
        self.api = api
        self.art = art
        self.updater = updater
        self.results = results
        self.jobs: "queue.Queue[str]" = queue.Queue()

    def run(self) -> None:
        while True:
            job = self.jobs.get()
            if job == "stop":
                return
            try:
                if job == "version":
                    value = self.api.version()
                elif job == "pi":
                    value = self.api.pi()
                elif job == "art":
                    value = self.art.sync(self.api)
                elif job == "update" and self.updater is not None:
                    value = self.updater.check()
                else:
                    continue
                self.results.put(("result", job, True, value))
            except BaseException as error:  # reported to the loop, which decides what it means
                self.results.put(("result", job, False, error))


class App:
    def __init__(
        self,
        api: Api,
        tokens: TokenStore,
        art: ArtStore,
        open_display: Callable[[], "object"],
        close_display: Callable[[], None],
        flip: Callable[[List], None],
        clock: Optional[RomeClock] = None,
        pinned: bool = False,
        monotonic: Callable[[], float] = time.monotonic,
        updater: Optional[Updater] = None,
        animate: bool = True,
        show_fps: bool = False,
        profile=None,
    ):
        self.api, self.tokens, self.art = api, tokens, art
        self.open_display, self.close_display, self.flip = open_display, close_display, flip
        self.clock = clock or RomeClock(monotonic)
        self.pinned = pinned
        self.animate = animate  # false (--no-anim): the still room, only the visitors walk
        self.show_fps = show_fps
        self.profile = profile  # --profile: counts frames, pixels and CPU; None otherwise
        self.mono = monotonic
        self.results: "queue.Queue[tuple]" = queue.Queue()
        self.updater = updater if not pinned else None
        self.fetcher = Fetcher(api, art, self.results, self.updater)
        self.stop_flag = False
        self.exit_for_update = False

        # data
        self.payload: Optional[dict] = None
        self.known_version: Optional[int] = None
        self.failures = 0
        self.offline = False
        self.unpaired = api.token is None
        self.in_flight: set = set()
        self.next_version_poll = 0.0
        self.next_pi_fetch = 0.0
        self.next_unpaired_check = 0.0
        self.next_art_attempt = 0.0
        self.art_synced_on: Optional[str] = None
        self.art_failed_once = False
        # program updates: at start, then once a day before office hours; a release that ran well for a minute is confirmed
        self.update_checked_on: Optional[str] = None
        self.update_failures = 0
        self.next_update_attempt = 0.0
        self.started_at = self.mono()
        self.confirmed = self.updater is None

        # screen
        self.screen = None
        self.screen_on = False
        self.phase = "closed"
        self.scene = None
        self.ui = None
        self.layout: Optional[Layout] = None
        self.size: Tuple[int, int] = (0, 0)
        self.view_key: Optional[tuple] = None
        self.view_hour = 12  # the hour of the light of the picture on the display
        self.drawn_state = "none"  # which full screen is on the display now

        # life: who is seated (`shown`), who should be (`target`), walks waiting to start, the idle clock, frame counting
        self.anim_epoch = self.mono()
        self.target: Optional[Dict[int, dict]] = None
        self.shown: Dict[int, dict] = {}
        self.queue: List[dict] = []
        self.last_paint = 0.0
        self.next_idle_check = float("inf")  # when the idle loops may repaint (at most IDLE_FPS)
        self.next_ambient_check = float("inf")  # when the snow and tree lights may repaint (at most AMBIENT_FPS)
        self.frame_times: List[float] = []
        self.next_fps_log = 0.0
        self._fps_font = None

        # visitors
        self.visits_date = ""
        self.visits: List[dict] = []
        self.started: set = set()
        self.walkers: List[dict] = []
        self.walker_sig: Optional[list] = None
        self.arrived: List[int] = []
        self.force_visit: Optional[Tuple[str, Optional[int]]] = None
        self.force_visit_at: Optional[float] = None

        # test and screenshot helpers
        self.snapshots: List[Tuple[float, str]] = []
        self.exit_at: Optional[float] = None
        self.save_screen: Optional[Callable[[str], None]] = None

    # ---- run loop -----------------------------------------------------------------------------
    def run(self) -> None:
        self.fetcher.start()
        notify("READY=1")
        log.info("%s", describe_version())
        if self.updater is not None:
            self.request("update")
        self.reload_art()
        self.request("art")
        if not self.unpaired:
            self.request("pi")
        while not self.stop_flag:
            try:
                item = self.results.get(timeout=self.timeout())
            except queue.Empty:
                item = None
            if item is not None:
                self.handle(item)
                while True:  # take everything that is waiting
                    try:
                        self.handle(self.results.get_nowait())
                    except queue.Empty:
                        break
            self.tick()
            notify("WATCHDOG=1")
        self.shutdown()

    def stop(self) -> None:
        self.stop_flag = True
        self.results.put(("wake",))

    def shutdown(self) -> None:
        self.fetcher.jobs.put("stop")
        notify("STOPPING=1")
        if self.screen_on:
            self.close_display()
            self.screen_on = False

    def request(self, job: str) -> None:
        if job in self.in_flight:
            return
        self.in_flight.add(job)
        self.fetcher.jobs.put(job)

    # ---- waiting ------------------------------------------------------------------------------
    def timeout(self) -> float:
        now = self.mono()
        due = [now + WATCHDOG_SECONDS]
        if self.clock.known:
            if self.screen_on and self.payload is not None:
                due.append(now + self.clock.seconds_to_next_minute() + 0.05)  # the clock on the screen
            seconds_to = schedule.seconds_to_phase_change(self.payload, *self._now())
            if seconds_to is not None:
                due.append(now + seconds_to + 0.05)
        if self.unpaired:
            due.append(self.next_unpaired_check)
        elif self.phase == "open":
            due.append(self.next_version_poll)
        due.append(self.next_pi_fetch)
        due.extend(self.animation_due(now))
        if self.force_visit_at is not None:
            due.append(self.force_visit_at)
        for deadline, _ in self.snapshots:
            due.append(deadline)
        if self.exit_at is not None:
            due.append(self.exit_at)
        if self.show_fps:
            due.append(self.next_fps_log)
        if self.next_art_attempt > 0:
            due.append(self.next_art_attempt)
        if self.next_update_attempt > 0:
            due.append(self.next_update_attempt)
        if not self.confirmed:
            due.append(self.started_at + config.CONFIRM_SECONDS)
        # The next visit of the day wakes the loop too (only while the office is open).
        if self.phase == "open" and self.clock.known:
            date, seconds = self.clock.now()
            for visit in self._visits_for(date):
                if visit["id"] not in self.started and visit["start_minute"] * 60 > seconds:
                    due.append(now + visit["start_minute"] * 60 - seconds)
                    break
        return max(0.02, min(due) - now)

    def _now(self) -> Tuple[str, float]:
        return self.clock.now()

    # ---- results ------------------------------------------------------------------------------
    def handle(self, item: tuple) -> None:
        if item[0] != "result":
            return
        _, job, ok, value = item
        self.in_flight.discard(job)
        if job == "art":
            self.on_art(ok, value)
        elif job == "update":
            self.on_update(ok, value)
        elif ok:
            self.mark_online()
            if job == "version":
                if self.known_version is None or value != self.known_version:
                    self.request("pi")
            elif job == "pi":
                self.on_payload(value)
        elif isinstance(value, NotPaired):
            self.on_unpaired()
        elif isinstance(value, NetworkError):
            self.mark_failure(job, value)
        else:
            log.error("%s failed: %r", job, value)
            self.mark_failure(job, value)

    def mark_online(self) -> None:
        self.failures = 0
        if self.offline:
            self.offline = False
            log.info("back online")

    def mark_failure(self, job: str, error: BaseException) -> None:
        self.failures += 1
        if self.failures >= 2 and not self.offline:
            self.offline = True
            log.warning("offline (%s: %s); showing the last data", job, error)
        if job == "pi":
            # Try again soon: during office hours as the next poll, otherwise in a minute.
            self.next_pi_fetch = self.mono() + (config.POLL_SECONDS if self.phase == "open" else 60)

    def on_unpaired(self) -> None:
        if not self.unpaired:
            log.warning("the server refused the display token; waiting for a new pairing")
        self.unpaired = True
        self.api.token = None
        self.next_unpaired_check = self.mono() + UNPAIRED_RECHECK_SECONDS
        self.view_key = None

    def on_payload(self, payload: dict) -> None:
        first = self.payload is None
        self.payload = payload
        self.known_version = payload["version"]
        self.unpaired = False
        if not self.pinned:
            self.clock.set(payload["date"], payload["seconds"])
        elif not self.clock.known:
            self.clock.set(payload["date"], payload["seconds"])
        now = self.mono()
        date, seconds = self.clock.now()
        phase = schedule.phase_at(payload, date, int(seconds // 3600))
        self.next_pi_fetch = now + (
            config.REFRESH_SECONDS if phase == "open" else config.NIGHT_POLL_SECONDS
        )
        self.next_version_poll = now + config.POLL_SECONDS
        self.view_key = None  # the roster may have changed
        if first:
            log.info("first data: %s, %s, %d stretches today", payload["date"], payload["phase"], len(payload["roster"]))

    def on_art(self, ok: bool, value) -> None:
        now = self.mono()
        if ok:
            self.art_failed_once = False
            self.next_art_attempt = 0.0
            if self.clock.known:
                self.art_synced_on = self.clock.now()[0]
            else:
                self.art_synced_on = "boot"
            if value.downloaded or value.removed:
                log.info("art %s: %d downloaded, %d removed, %d unchanged", value.version, len(value.downloaded), len(value.removed), value.unchanged)
                self.reload_art()
            else:
                log.info("art %s is current (%d files)", value.version, value.unchanged)
                if self.layout is None:
                    self.reload_art()
        else:
            log.warning("art sync failed: %s", value)
            have = self.art.complete()
            self.next_art_attempt = now + (ART_FAIL_RETRY_SECONDS if have else ART_RETRY_SECONDS)
            if have and self.layout is None:
                self.reload_art()

    def on_update(self, ok: bool, value) -> None:
        now = self.mono()
        if ok:
            self.update_failures = 0
            self.next_update_attempt = 0.0
            self.update_checked_on = self.rome_date_hour()[0]
            if value.status == "updated":
                log.info("new program %s installed (was %s): restarting to run it", value.version, value.previous)
                self.exit_for_update = True
                self.stop()
            else:
                log.info("program %s is current (%s)", value.version or "?", value.status)
            return
        self.update_failures += 1
        log.warning("program update check failed: %s", value)
        if self.update_failures < config.UPDATE_RETRIES:
            self.next_update_attempt = now + config.UPDATE_RETRY_SECONDS
        else:
            self.next_update_attempt = 0.0
            self.update_checked_on = self.rome_date_hour()[0]

    # ---- art and the screen -------------------------------------------------------------------
    def reload_art(self) -> None:
        """(Re)load the cached art into memory, once the display is open."""
        self.layout = None
        self.scene = None
        self.view_key = None
        if not self.art.complete():
            return
        try:
            self.layout = Layout.load(self.art.path("layout.json"))
        except (OSError, ValueError, KeyError) as error:
            log.error("the art cache is unusable: %s", error)
            self.layout = None
            return
        if self.screen_on:
            self.build_scene()

    def build_scene(self) -> None:
        from .render import Scene

        assert self.layout is not None and self.screen is not None
        width, height = self.screen.get_size()
        self.size = (width, height)
        self.scene = Scene(self.art.directory, self.layout, (width, height))
        self.ui = self.scene.ui

    def screen_up(self) -> None:
        """Take the display. It is never given back or switched off while the program runs."""
        if self.screen_on:
            return
        self.screen = self.open_display()
        self.screen_on = True
        self.view_key = None
        self.drawn_state = "none"
        if self.layout is not None and self.scene is None:
            self.build_scene()

    def rome_date_hour(self) -> Tuple[str, int]:
        """The Rome date and hour: from the server-synced clock, else (not paired yet) from the Pi's own clock."""
        if self.clock.known:
            date, seconds = self.clock.now()
            return date, int(seconds // 3600)
        import datetime

        try:
            from zoneinfo import ZoneInfo

            moment = datetime.datetime.now(ZoneInfo("Europe/Rome"))
        except Exception:  # no tz data: the Pi's own zone will do
            moment = datetime.datetime.now()
        return moment.date().isoformat(), moment.hour

    def maybe_update(self) -> None:
        """The daily program check, in the early hours before the office opens (a restart goes unseen then)."""
        if self.updater is None or "update" in self.in_flight or self.next_update_attempt:
            return
        date, hour = self.rome_date_hour()
        if config.UPDATE_HOUR_FROM <= hour < config.UPDATE_HOUR_TO and self.update_checked_on != date:
            self.request("update")

    # ---- the heartbeat ------------------------------------------------------------------------
    def tick(self) -> None:
        now = self.mono()
        for snap in list(self.snapshots):
            if now >= snap[0]:
                self.snapshots.remove(snap)
                if self.save_screen and self.screen is not None:
                    self.save_screen(snap[1])
        if self.exit_at is not None and now >= self.exit_at:
            self.stop_flag = True
            return

        if self.unpaired and now >= self.next_unpaired_check:
            token = self.tokens.load()
            self.next_unpaired_check = now + UNPAIRED_RECHECK_SECONDS
            if token:
                self.api.token = token
                self.unpaired = False
                self.request("pi")

        if self.next_art_attempt and now >= self.next_art_attempt:
            self.next_art_attempt = 0.0
            self.request("art")
        if self.next_update_attempt and now >= self.next_update_attempt:
            self.next_update_attempt = 0.0
            self.request("update")
        if not self.confirmed and now - self.started_at >= config.CONFIRM_SECONDS:
            self.confirmed = True
            if self.updater is not None:
                try:
                    self.updater.confirm()
                except OSError as error:
                    log.warning("could not confirm the new program: %s", error)

        self.maybe_update()

        if not self.clock.known or self.payload is None:
            # No answer from the server yet: a plain screen (the monitor stays on, also at night).
            self.draw_plain()
            return

        date, seconds = self.clock.now()
        hour = int(seconds // 3600)
        phase = schedule.phase_at(self.payload, date, hour)
        if phase != self.phase:
            log.info("phase %s -> %s (%s %02d:%02d)", self.phase, phase, date, hour, int(seconds % 3600 // 60))
            self.phase = phase
            if phase == "open":
                self.request("pi")  # the day starts with fresh data
        if self.payload is not None and schedule.roster_for(self.payload, date) is None and phase != "closed":
            self.request("pi")  # a new day: the roster in memory is yesterday's

        # Daily art check, outside office hours.
        if (
            not self.pinned
            and phase != "open"
            and hour >= config.ART_SYNC_HOUR
            and self.art_synced_on not in (date, "boot")
            and "art" not in self.in_flight
            and not self.next_art_attempt
        ):
            self.request("art")
        if self.art_synced_on == "boot" and "art" not in self.in_flight:
            self.art_synced_on = date

        # Network cadence.
        if not self.unpaired:
            if phase == "open" and now >= self.next_version_poll:
                self.next_version_poll = now + config.POLL_SECONDS
                if "pi" not in self.in_flight:
                    self.request("version")
            if now >= self.next_pi_fetch:
                self.next_pi_fetch = now + (config.REFRESH_SECONDS if phase == "open" else config.NIGHT_POLL_SECONDS)
                self.request("pi")

        self.draw_room(date, seconds, hour, phase)
        self.log_fps()

    # ---- drawing ------------------------------------------------------------------------------
    def draw_plain(self) -> None:
        """Boot, no art yet, not paired: a plain message instead of the room."""
        if not self.screen_on:
            self.screen_up()
        if self.screen is None:
            return
        if self.unpaired:
            state, title, lines = (
                "unpaired",
                "Not paired",
                ["On this Pi run:  sudo room310-tv pair", "and type the display code from the admin page."],
            )
        elif not self.art.complete():
            state, title, lines = "noart", "Room 310", ["Getting the pictures…"]
        else:
            state, title, lines = "boot", "Room 310", ["No answer from the server, trying again…" if self.offline else "Connecting…"]
        if self.drawn_state == state:
            return
        if self.ui is None:
            # A text-only Ui needs a Scene; use a throwaway layout-free one.
            self._plain_ui = getattr(self, "_plain_ui", None) or _PlainUi(self.screen.get_size())
            self._plain_ui.message(self.screen, title, lines)
        else:
            self.ui.message(self.screen, title, lines)
        self.present([])
        self.drawn_state = state

    def draw_room(self, date: str, seconds: float, hour: int, phase: str) -> None:
        """The room with the two tabs: the open day (people, visitors) or, outside office hours, the
        dimmed room of the matching hour with the next working day's table."""
        if not self.screen_on:
            self.screen_up()
        if self.layout is None or self.scene is None or self.ui is None or self.screen is None:
            return self.draw_plain()
        from .render import DIM_DAY, DIM_NIGHT, View

        opens, closes = self.payload["open"]
        clock_text = self.clock.text()
        december = date[5:7] == "12"
        light = anim.light_hour(seconds)  # the picture slides from hour to hour with the minutes
        if phase == "open":
            roster = schedule.roster_for(self.payload, date)
            roster_list = roster if roster is not None else []
            table_hour = min(closes - 1, max(opens, hour))
            desired = summary.who_is_in(roster_list, table_hour)
            state = "day"
            key = (date, clock_text, table_hour, self.offline, id(roster), self.size, december, state)
            make = lambda present: View(  # noqa: E731
                date=date, hour=table_hour, clock=clock_text, long_date=long_date(date), roster=roster_list,
                present=present, free=summary.free_seat_count(roster_list, table_hour),
                offline=self.offline, december=december, first_hour=opens, end_hour=closes, light=light,
            )
        else:
            info = schedule.closed_screen(self.payload, date, seconds)
            roster_list = info["roster"]
            desired = []
            state = info["kind"]
            key = (date, clock_text, hour, self.offline, id(self.payload), self.size, december, state)
            make = lambda present: View(  # noqa: E731
                date=date, hour=hour, clock=clock_text, long_date=long_date(date), roster=roster_list,
                present=present, free=0, offline=self.offline, december=december,
                title=info["title"], pill=info["pill"], ribbon=info["ribbon"],
                dim=DIM_NIGHT if info["night"] else DIM_DAY,
                first_hour=opens, end_hour=closes, show_now=False, light=light,
            )
        if key != self.view_key:
            now = self.mono()
            self.sync_target(desired, phase, now)
            self.view_hour = light
            self.scene.build_base(make(list(self.shown.values())))
            t = now - self.anim_epoch
            self.scene.tick_people(t, self.layout.screen_frames, self.layout.screen_step)
            if self.animate:
                self.scene.ambient.settle(t)
            self.view_key = key
            self.drawn_state = state
            if phase != "open":
                self.walkers = []
            self.walker_sig = None
            self.scene.forget_walkers()
            poses, _ = self.collect_poses(now)
            self.scene.paint_full(self.screen, poses)
            self.present([])
            self.schedule_animation(now)
        if phase == "open":
            self.update_visits(date, seconds, table_hour, list(self.shown.values()))
        self.step_animation()

    def schedule_animation(self, now: float) -> None:
        """When the idle loops and the snow/lights may repaint next: at their own change, but never
        faster than their budget. Nothing is scheduled when --no-anim keeps the room still."""
        if self.scene is None or not self.animate or self.layout is None:
            self.next_idle_check = self.next_ambient_check = float("inf")
            return
        from .config import AMBIENT_FPS, IDLE_FPS

        t = now - self.anim_epoch
        idle = self.scene.next_idle_due(t)
        self.next_idle_check = now + max(idle, 1.0 / IDLE_FPS) if idle is not None else float("inf")
        ambient = self.scene.ambient.next_due(t)
        self.next_ambient_check = now + max(ambient, 1.0 / AMBIENT_FPS) if ambient is not None else float("inf")

    # ---- people arriving and leaving ----------------------------------------------------------
    def sync_target(self, desired: List[dict], phase: str, now: float) -> None:
        """The people who should sit in the room changed (or this is the first look): decide what walks.

        The first look, a closed screen and `--no-anim` just set the seats; a later change plans walks
        (anim.plan_transitions): a booking that starts walks in from the door, one that ends walks out."""
        new_target = anim.present_map(desired)
        previous = self.target
        self.target = new_target
        if previous is None or not self.animate or phase != "open":
            self.shown = dict(new_target)
            self.queue = []
            self.walkers = [w for w in self.walkers if "move" not in w]
            return
        # Walks that are no longer wanted: an arrival for a person who is not coming after all.
        self.queue = [
            item for item in self.queue
            if item["tr"].kind == "leave" or new_target.get(item["tr"].seat, {}).get("name") == item["tr"].entry["name"]
        ]
        for tr in anim.plan_transitions(previous, new_target):
            if tr.kind == "arrive":
                if tr.animated:
                    self.queue.append({"due": now + tr.delay, "tr": tr})
                else:
                    self.shown[tr.seat] = tr.entry
            elif tr.animated:
                self.queue.append({"due": now + tr.delay, "tr": tr})
            else:
                self.shown.pop(tr.seat, None)
        # Somebody who is neither wanted nor on their way out has to go.
        leaving = {item["tr"].seat for item in self.queue if item["tr"].kind == "leave"}
        for seat in list(self.shown):
            if seat not in leaving and self.shown[seat]["name"] != new_target.get(seat, {}).get("name"):
                del self.shown[seat]

    def process_queue(self, now: float) -> List:
        """Start the walks that are due. Returns the screen rectangles that changed."""
        dirty: List = []
        if not self.queue or self.scene is None:
            return dirty
        for item in sorted(self.queue, key=lambda it: it["due"]):
            if now < item["due"]:
                continue
            self.queue.remove(item)
            tr = item["tr"]
            started = self.start_entrance(tr, now)
            if tr.kind == "leave":
                if self.shown.get(tr.seat, {}).get("name") == tr.entry["name"]:
                    del self.shown[tr.seat]
                    dirty += self.scene.set_people(list(self.shown.values()))
            elif not started and self.target is not None and self.target.get(tr.seat, {}).get("name") == tr.entry["name"]:
                self.shown[tr.seat] = tr.entry
                dirty += self.scene.set_people(list(self.shown.values()))
        return dirty

    def start_entrance(self, tr: "anim.Transition", now: float) -> bool:
        """Put a walker on the floor for an arrival or a leave. False when there is no path or art for it."""
        if self.layout is None or not self.layout.walkers:
            return False
        path = self.layout.path_for(tr.seat)
        if not path:
            return False
        key = tr.entry.get("sprite") or "guest"
        if not self.layout.has_walker(key):
            key = "guest"
        if not self.layout.has_walker(key):
            return False
        points = [(p["x"], p["z"]) for p in path["path"]]
        move = anim.Entrance(tr.kind, key, points, (path["look"]["x"], path["look"]["z"]))
        self.walkers.append(
            {"visit": move, "name": tr.entry["name"], "id": f"{tr.kind}-{tr.seat}", "t0": now, "next_frame": now, "sig": None, "move": tr}
        )
        log.info("%s %s at seat %d", tr.kind, tr.entry["name"], tr.seat)
        return True

    # ---- visitors -----------------------------------------------------------------------------
    def _visits_for(self, date: str) -> List[dict]:
        if self.visits_date != date:
            self.visits_date = date
            self.visits = eggs.visits_for_date(date)
            self.started = set()
        return self.visits

    def start_visit(self, visit: dict, seat: Optional[int], present) -> bool:
        assert self.layout is not None
        path = self.layout.path_for(seat)
        if not path:
            return False
        points = [(p["x"], p["z"]) for p in path["path"]]
        look = (path["look"]["x"], path["look"]["z"])
        run = Visit(visit["key"], points, look, visit["stay"])
        self.walkers.append(
            {"visit": run, "name": visit["name"], "id": visit["id"], "t0": self.mono(), "next_frame": self.mono(), "sig": None}
        )
        log.info("visit %s%s", visit["id"], f" to seat {seat}" if seat else " (chat)")
        return True

    def update_visits(self, date: str, seconds: float, hour: int, present) -> None:
        if self.layout is None or self.scene is None:
            return
        visits = self._visits_for(date)
        if not self.walkers:
            taken = [entry["seat"] for entry in present]
            due = None
            if self.force_visit_at is not None and self.mono() >= self.force_visit_at:
                key, seat = self.force_visit  # type: ignore[misc]
                self.force_visit_at = None
                forced = {"id": f"forced-{key}", "key": key, "name": next((e["name"] for e in eggs.EASTER_EGGS if e["key"] == key), key), "kind": "desk" if seat else "chat", "seat_pick": 0, "stay": 30}
                self.start_visit(forced, seat, present)
            else:
                due = eggs.due_visit(visits, seconds / 60, self.started)
            if due is not None:
                self.started.add(due["id"])
                self.start_visit(due, eggs.choose_seat(due, taken), present)


    # ---- one animation step -------------------------------------------------------------------
    def collect_poses(self, now: float) -> Tuple[List, bool]:
        """(poses of every walker now, whether the walkers changed since the last step). A finished
        arrival sits down; a finished visit goes."""
        from .config import WALK_FPS

        poses = []
        finished = []
        for walker in self.walkers:
            t = now - walker["t0"]
            run = walker["visit"]
            if t >= run.duration:
                finished.append(walker)
                continue
            poses.append((run.key, walker["name"], run.pose(t)))
            wait = run.next_change(t, WALK_FPS)
            walker["next_frame"] = now + (wait if wait is not None else 1.0)
        for walker in finished:
            self.walkers.remove(walker)
            move = walker.get("move")
            if move is None:
                log.info("visit %s over", walker["id"])
            elif move.kind == "arrive" and self.target is not None and self.target.get(move.seat, {}).get("name") == move.entry["name"]:
                self.shown[move.seat] = move.entry
                self.arrived.append(move.seat)
        signature = [(k, p.heading, p.frame, round(p.x * 60), round(p.z * 60), round(p.scale * 12)) for k, _, p in poses]
        changed = bool(finished) or signature != self.walker_sig
        self.walker_sig = signature if poses else None
        return poses, changed

    def step_animation(self) -> None:
        """Everything that moves, once: the walks that are due, people at their desks, snow and lights,
        walkers. Idle loops and the ambient life are capped at 6 fps, walkers at 12 fps; a source that
        has not changed is not redrawn, so a still room pushes nothing."""
        if self.scene is None or self.screen is None or self.drawn_state in ("none", "unpaired", "noart", "boot", "off"):
            return
        from .config import AMBIENT_FPS, IDLE_FPS

        now = self.mono()
        t = now - self.anim_epoch
        dirty: List = list(self.process_queue(now))
        due_walk = any(now >= w["next_frame"] for w in self.walkers)
        poses: List = []
        walkers_changed = False
        if due_walk or self.arrived:
            poses, walkers_changed = self.collect_poses(now)
            if self.arrived:
                self.arrived = []
                dirty += self.scene.set_people(list(self.shown.values()))
        if self.animate and self.layout is not None:
            if now >= self.next_idle_check:
                dirty += self.scene.tick_people(t, self.layout.screen_frames, self.layout.screen_step)
                idle = self.scene.next_idle_due(t)
                self.next_idle_check = now + max(idle, 1.0 / IDLE_FPS) if idle is not None else float("inf")
            if now >= self.next_ambient_check:
                dirty += self.scene.ambient.tick(t)
                ambient = self.scene.ambient.next_due(t)
                self.next_ambient_check = now + max(ambient, 1.0 / AMBIENT_FPS) if ambient is not None else float("inf")
        if not dirty and not walkers_changed:
            return
        if not poses and self.walkers:
            poses, _ = self.collect_poses(now)
        rects = self.scene.paint(self.screen, dirty, poses, walkers_changed)
        if rects:
            self.present(rects)

    def animation_due(self, now: float) -> List[float]:
        """When the next real change is due (monotonic times): a walk, a walker frame, an idle patch, a
        snow step or a light twinkle. There is no polling floor, so a still room sleeps until then."""
        if self.scene is None or self.drawn_state in ("none", "unpaired", "noart", "boot", "off"):
            return []
        wanted = [item["due"] for item in self.queue]
        for walker in self.walkers:
            wanted.append(walker["next_frame"])
        if self.animate and self.layout is not None:
            if self.next_idle_check != float("inf"):
                wanted.append(self.next_idle_check)
            if self.next_ambient_check != float("inf"):
                wanted.append(self.next_ambient_check)
        return [max(due, now + 0.001) for due in wanted]

    # ---- showing a frame ----------------------------------------------------------------------
    def present(self, rects: List) -> None:
        """Flip what was drawn (an empty list: the whole display), counting frames for --fps."""
        now = self.mono()
        self.last_paint = now
        self.frame_times.append(now)
        while self.frame_times and now - self.frame_times[0] > 2.0:
            self.frame_times.pop(0)
        if self.show_fps and self.screen is not None:
            overlay = self.draw_fps_overlay()
            if overlay is not None and rects:
                rects = list(rects) + [overlay]
        if self.profile is not None and self.screen is not None:
            self.profile.frame(rects, self.screen.get_size())
        self.flip(rects)

    def fps(self) -> float:
        """Frames flipped per second over the last two seconds."""
        if len(self.frame_times) < 2:
            return 0.0
        span = max(0.5, self.frame_times[-1] - self.frame_times[0])
        return (len(self.frame_times) - 1) / span

    def draw_fps_overlay(self):
        import pygame

        if not pygame.font.get_init():
            pygame.font.init()
        if self._fps_font is None:
            self._fps_font = pygame.font.Font(None, 22)
        text = self._fps_font.render(f"{self.fps():4.1f} fps  {rss_mb():3.0f} MB", True, (255, 255, 255), (0, 0, 0))
        rect = text.get_rect(bottomright=(self.screen.get_width() - 4, self.screen.get_height() - 2))
        self.screen.blit(text, rect)
        return rect

    def log_fps(self) -> None:
        if not self.show_fps or self.mono() < self.next_fps_log:
            return
        self.next_fps_log = self.mono() + 10.0
        log.info("fps %.1f rss %.0f MB walkers %d people %d", self.fps(), rss_mb(), len(self.walkers), len(self.shown))


def rss_mb() -> float:
    """Resident memory of this process, MB (Linux /proc)."""
    try:
        with open("/proc/self/status", encoding="ascii") as handle:
            for line in handle:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) / 1024.0
    except (OSError, ValueError):
        pass
    return 0.0


def peak_rss_mb() -> float:
    """Peak resident memory of this process, MB (the high-water mark of /proc)."""
    try:
        with open("/proc/self/status", encoding="ascii") as handle:
            for line in handle:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1]) / 1024.0
    except (OSError, ValueError):
        pass
    return rss_mb()


class _PlainUi:
    """Text-only screens before the art is there (no layout, no scene)."""

    def __init__(self, size: Tuple[int, int]):
        import pygame

        from .render import ACCENT, INK, PAGE

        if not pygame.font.get_init():
            pygame.font.init()
        self.pygame = pygame
        self.colors = (PAGE, ACCENT, INK)
        self.size = size
        path = pygame.font.match_font(["liberationsans", "dejavusans", "notosans", "arial"], bold=True)
        u = min(size[0] / 1024, size[1] / 768)
        self.big = pygame.font.Font(path, round(56 * u))
        self.small = pygame.font.Font(path, round(28 * u))
        self.u = u

    def message(self, screen, title: str, lines) -> None:
        page, accent, ink = self.colors
        screen.fill(page)
        w, h = self.size
        rect = self.big.render(title, True, accent).get_rect(center=(w // 2, h // 2 - round(80 * self.u)))
        screen.blit(self.big.render(title, True, accent), rect)
        y = h // 2
        for line in lines:
            surface = self.small.render(line, True, ink)
            screen.blit(surface, surface.get_rect(center=(w // 2, y)))
            y += round(44 * self.u)


def install_signal_handlers(app: App) -> None:
    def handler(signum, frame):  # noqa: ARG001
        log.info("signal %s: stopping", signum)
        app.stop()

    signal.signal(signal.SIGTERM, handler)
    signal.signal(signal.SIGINT, handler)
