/**
 * The screen's state machine: a port of tv-pi/tvpi/app.py (drawing and scheduling only, no network).
 *
 * It decides which screen is on, who is seated, which walkers are on the floor, and when anything has
 * to be redrawn. The canvas work is behind the Painter interface, so a test can drive the Director with
 * a fake clock and a fake painter.
 */

import { chooseSeat, dueVisit, visitsForDate, type Visit as EggVisit } from '../tv/easter-eggs';
import {
  Entrance,
  lightHour,
  planEveningLeave,
  planTransitions,
  presentMap,
  trackFor,
  type Entry,
  type Transition
} from './anim';
import { OfficeClock, longDate } from './clock';
import { DIM_DAY, DIM_NIGHT } from './palette';
import type { Layout } from './layout';
import type { Rect } from './rect';
import {
  closedScreen,
  dimmedAt,
  isLeaveTime,
  phaseAt,
  rosterFor,
  secondsToDimChange,
  secondsToPhaseChange,
  type Phase,
  type PiPayload,
  type Stretch
} from './schedule';
import { freeSeatCount, presenceMarks, whoIsIn } from './summary';
import { Visit, type Pose } from './walk';

export interface View {
  date: string;
  /** The hour of the light: the office hour on a day screen, the real hour on a closed one. */
  hour: number;
  /** "10:42" */
  clock: string;
  longDate: string;
  /** The stretches the table lists. */
  roster: readonly Stretch[];
  /** Who is in now, by seat (empty on a closed screen). */
  present: readonly Stretch[];
  free: number;
  offline: boolean;
  december: boolean;
  title: string;
  /** Right of the table's title bar; "" shows the free seat count. */
  pill: string;
  /** Closed screens: why, under the clock. */
  ribbon: string;
  /** Closed screens: multiply the picture by this colour. */
  dim: readonly [number, number, number] | null;
  firstHour: number;
  endHour: number;
  showNow: boolean;
  /** Booked people who are in the office now (a dot in the table), and people in with no booking ("also in"). */
  inOffice?: ReadonlySet<string>;
  alsoIn?: readonly string[];
  /** The hour of the light with the minutes as a fraction (0: use `hour`). */
  light: number;
}

export interface WalkerPose {
  key: string;
  name: string;
  pose: Pose;
}

export interface Painter {
  readonly width: number;
  readonly height: number;
  buildBase(view: View): void;
  setPeople(entries: readonly Stretch[]): Rect[];
  tickIdle(t: number, screenFrames: number, screenStep: number): Rect[];
  ambientTick(t: number): Rect[];
  ambientNextDue(t: number): number | null;
  nextIdleDue(t: number): number | null;
  paint(dirty: readonly Rect[], walkers: readonly WalkerPose[]): void;
  paintFull(walkers: readonly WalkerPose[]): void;
  /** The night look laid over everything painted from now on: 0 = none, 1 = fully dimmed. */
  setDim(level: number): void;
  forgetWalkers(): void;
  message(title: string, lines: readonly string[]): void;
}

/** WALK_FPS of tv-pi, but the kiosk budget asks for at most 12 walker frames a second. */
export const WALK_FPS = 12;
/** Seated idle loops (and the December snow/lights) redraw at most this often. */
export const IDLE_FPS = 6;
/** The night dim fades in or out over this long, in at most this many full repaints a second. */
export const DIM_FADE_SECONDS = 4;
export const DIM_FPS = 8;

interface Run {
  key: string;
  readonly duration: number;
  pose(t: number): Pose;
  nextChange(t: number, fps: number): number | null;
}

interface WalkerState {
  visit: Run;
  name: string;
  id: string;
  t0: number;
  nextFrame: number;
  sig: string | null;
  move?: Transition;
}

interface Queued {
  due: number;
  tr: Transition;
}

interface DirectorOptions {
  clock: OfficeClock;
  painter: Painter;
  layout: Layout;
  /** Monotonic milliseconds; defaults to performance.now. */
  nowMs?: () => number;
  animate?: boolean;
  /** Called when the roster of the current day is unknown and a fetch is needed. */
  onNeedFetch?: () => void;
}

export class Director {
  readonly clock: OfficeClock;
  readonly painter: Painter;
  readonly layout: Layout;
  readonly animate: boolean;
  private readonly nowMs: () => number;
  private readonly onNeedFetch?: () => void;

  payload: PiPayload | null = null;
  offline = false;
  phase: Phase = 'closed';
  drawnState = 'none';
  /** Bumped whenever new data arrives, so the view key notices a changed roster. */
  private dataRev = 0;
  private viewKey: string | null = null;
  private animEpoch: number;
  private target: Map<number, Entry> | null = null;
  private shown = new Map<number, Entry>();
  private queue: Queued[] = [];
  private walkers: WalkerState[] = [];
  private walkerSig: string | null = null;
  private arrived: number[] = [];
  private lastIdlePaint = -1e9;
  private lastAmbientPaint = -1e9;
  private visitsDate = '';
  private visits: EggVisit[] = [];
  private startedVisits = new Set<string>();
  /** The night look: where it is (0..1), where it fades to, and the fade's start. */
  private dimLevel = 0;
  private dimGoal = 0;
  private dimFrom = 0;
  private dimT0 = 0;
  private nextDimFrame = 0;
  private dimInit = false;
  /** The screen is in its dimmed state (the room is empty and the night look is on or fading in). */
  private sleeping = false;
  /** The evening walk-out is due (LEAVE_HOUR passed on an office day). */
  private evening = false;
  /** Public only for tests: number of full (base) paints and partial paints. */
  fullPaints = 0;
  partialPaints = 0;

  constructor(options: DirectorOptions) {
    this.clock = options.clock;
    this.painter = options.painter;
    this.layout = options.layout;
    this.nowMs = options.nowMs ?? (() => performance.now());
    this.animate = options.animate ?? true;
    this.onNeedFetch = options.onNeedFetch;
    this.animEpoch = this.nowMs() / 1000;
  }

  setPayload(payload: PiPayload): void {
    this.payload = payload;
    this.dataRev += 1;
    this.clock.set(payload.date, payload.seconds);
    this.viewKey = null;
  }

  setOffline(offline: boolean): void {
    if (offline === this.offline) return;
    this.offline = offline;
    this.viewKey = null;
  }

  invalidateView(): void {
    this.viewKey = null;
  }

  private now(): number {
    return this.nowMs() / 1000;
  }

  /** True while the loop should run on requestAnimationFrame instead of a timer. */
  animating(): boolean {
    if (this.drawnState === 'none') return false;
    if (this.queue.length > 0 || this.walkers.length > 0) return true;
    if (this.dimLevel !== this.dimGoal) return true;
    if (!this.animate || this.sleeping) return false;
    const t = this.now() - this.animEpoch;
    return this.painter.nextIdleDue(t) !== null || this.painter.ambientNextDue(t) !== null;
  }

  /** Seconds until the next thing to do. */
  nextDue(): number {
    const now = this.now();
    const wanted: number[] = [];
    let known = false;
    if (this.clock.known && this.payload !== null) {
      known = true;
      const [, seconds] = this.clock.now();
      if (this.drawnState !== 'none') {
        wanted.push(now + this.clock.secondsToNextMinute() + 0.05);
      }
      const toPhase = secondsToPhaseChange(this.payload, seconds);
      if (toPhase !== null) wanted.push(now + toPhase + 0.05);
      wanted.push(now + secondsToDimChange(seconds) + 0.05);
      if (!this.sleeping && this.evening && this.stageEmpty()) wanted.push(now);
      if (this.phase === 'open' && this.drawnState !== 'none') {
        const visit = this.nextVisit(seconds);
        if (visit !== null) wanted.push(now + Math.max(0, visit.startMinute * 60 - seconds));
      }
    }
    for (const item of this.queue) wanted.push(item.due);
    for (const walker of this.walkers) wanted.push(walker.nextFrame);
    if (this.dimLevel !== this.dimGoal) wanted.push(Math.max(now, this.nextDimFrame));
    if (this.animate && !this.sleeping && this.drawnState !== 'none') {
      const t = now - this.animEpoch;
      const idle = this.painter.nextIdleDue(t);
      if (idle !== null) wanted.push(now + Math.max(idle, this.lastIdlePaint + 1 / IDLE_FPS - now));
      const ambient = this.painter.ambientNextDue(t);
      if (ambient !== null) wanted.push(now + Math.max(ambient, this.lastAmbientPaint + 1 / IDLE_FPS - now));
    }
    if (!known) wanted.push(now + 30);
    if (wanted.length === 0) wanted.push(now + 30);
    return Math.max(0.02, Math.min(...wanted) - now);
  }

  tick(): void {
    const now = this.now();
    if (!this.clock.known || this.payload === null) {
      this.drawPlain();
      return;
    }
    const [date, seconds] = this.clock.now();
    const hour = Math.trunc(seconds / 3600);
    const phase = phaseAt(this.payload, date, hour);
    if (phase !== this.phase) {
      this.phase = phase;
      if (phase === 'open') this.onNeedFetch?.();
    }
    if (this.payload !== null && rosterFor(this.payload, date) === null && phase !== 'closed') {
      this.onNeedFetch?.(); // a new day: the roster in memory is yesterday's
    }
    this.drawRoom(date, seconds, hour, phase);
    // The last person just walked out: the same tick moves on to the dimmed room.
    if (!this.sleeping && this.evening && this.stageEmpty()) this.drawRoom(date, seconds, hour, phase);
  }

  private stageEmpty(): boolean {
    return this.shown.size === 0 && this.queue.length === 0 && this.walkers.length === 0;
  }

  private drawPlain(): void {
    const state = this.offline ? 'offline' : 'boot';
    if (this.drawnState === state) return;
    this.painter.message('Room 310', [this.offline ? 'No answer from the server, trying again…' : 'Connecting…']);
    this.drawnState = state;
  }

  private drawRoom(date: string, seconds: number, hour: number, phase: Phase): void {
    if (this.payload === null) return;
    const [opens, closes] = this.payload.open;
    const clockText = OfficeClock.textAt(seconds);
    const december = date.slice(5, 7) === '12';
    const light = lightHour(seconds);
    let desired: Stretch[];
    let state: string;
    let key: string;
    let make: (present: readonly Stretch[]) => View;
    // The evening walk-out and the night dim (LEAVE_HOUR to WAKE_HOUR, weekends, closed days): the display's
    // own schedule, apart from the booking hours.
    const evening = isLeaveTime(this.payload, date, seconds);
    const wantDim = dimmedAt(this.payload, date, seconds);
    const sleeping = wantDim && !(evening && !this.stageEmpty());
    if (this.sleeping && !sleeping) this.onNeedFetch?.(); // the morning: take today's roster at once
    this.sleeping = sleeping;
    this.evening = evening;
    this.setDimGoal(sleeping ? 1 : 0, this.now());
    // The walk-out can run after the office hours of the booking day have ended (they may end at 19:00).
    const dayScreen = (phase === 'open' || evening) && !sleeping;
    if (dayScreen) {
      const roster = rosterFor(this.payload, date) ?? [];
      const tableHour = Math.min(closes - 1, Math.max(opens, hour));
      desired = evening ? [] : whoIsIn(roster, tableHour);
      state = 'day';
      key = JSON.stringify([date, clockText, tableHour, this.offline, this.dataRev, this.painter.width, this.painter.height, december, state, evening]);
      const marks = presenceMarks(roster, this.payload.present);
      make = (present) => ({
        date,
        hour: tableHour,
        clock: clockText,
        longDate: longDate(date),
        roster,
        present,
        free: freeSeatCount(roster, tableHour),
        offline: this.offline,
        december,
        title: 'WHO IS IN TODAY',
        pill: '',
        ribbon: '',
        dim: null,
        firstHour: opens,
        endHour: closes,
        showNow: true,
        ...marks,
        light
      });
    } else {
      const info = closedScreen(this.payload, date, seconds, evening && sleeping);
      desired = [];
      state = info.kind;
      key = JSON.stringify([date, clockText, hour, this.offline, this.dataRev, this.painter.width, this.painter.height, december, state, info.title, info.pill, info.ribbon, sleeping]);
      make = (present) => ({
        date,
        hour,
        clock: clockText,
        longDate: longDate(date),
        roster: info.roster,
        present,
        free: 0,
        offline: this.offline,
        december,
        title: info.title,
        pill: info.pill,
        ribbon: info.ribbon,
        dim: sleeping ? null : info.night ? DIM_NIGHT : DIM_DAY,
        firstHour: opens,
        endHour: closes,
        showNow: false,
        light
      });
    }

    const now = this.now();
    if (key !== this.viewKey) {
      this.syncTarget(desired, (phase === 'open' || evening) && !(sleeping && !evening), now, evening);
      const view = make([...this.shown.values()]);
      this.painter.buildBase(view);
      this.painter.tickIdle(now - this.animEpoch, this.layout.screenFrames, this.layout.screenStep);
      this.viewKey = key;
      this.drawnState = state;
      if (phase !== 'open' && !evening) this.walkers = [];
      this.walkerSig = null;
      this.painter.forgetWalkers();
      this.painter.setDim(this.dimLevel);
      const poses = this.collectPoses(now);
      this.painter.paintFull(poses.poses);
      this.fullPaints += 1;
      this.arrived = [];
    }
    if (phase === 'open' && !wantDim) {
      const tableHour = Math.min(closes - 1, Math.max(opens, hour));
      this.updateVisits(date, seconds, tableHour);
    }
    this.stepAnimation(now);
  }

  // ---- people arriving and leaving ---------------------------------------------------------------
  private syncTarget(desired: readonly Stretch[], animated: boolean, now: number, evening: boolean): void {
    const next = presentMap(desired as Entry[]);
    const previous = this.target;
    this.target = next;
    if (previous === null || !this.animate || !animated) {
      this.shown = new Map(next);
      this.queue = [];
      this.walkers = this.walkers.filter((walker) => walker.move === undefined);
      return;
    }
    this.queue = this.queue.filter(
      (item) => item.tr.kind === 'leave' || next.get(item.tr.seat)?.name === item.tr.entry.name
    );
    for (const tr of evening ? planEveningLeave(previous) : planTransitions(previous, next)) {
      if (tr.kind === 'arrive') {
        if (tr.animated) this.queue.push({ due: now + tr.delay, tr });
        else this.shown.set(tr.seat, tr.entry);
      } else if (tr.animated) {
        this.queue.push({ due: now + tr.delay, tr });
      } else {
        this.shown.delete(tr.seat);
      }
    }
    const leaving = new Set(this.queue.filter((item) => item.tr.kind === 'leave').map((item) => item.tr.seat));
    for (const seat of [...this.shown.keys()]) {
      const shown = this.shown.get(seat)!;
      const wanted = next.get(seat);
      if (!leaving.has(seat) && shown.name !== wanted?.name) {
        this.shown.delete(seat);
      } else if (wanted && shown.name === wanted.name && shown.sprite !== wanted.sprite) {
        // The same person with another look (they changed their character, or its repaint just got ready).
        this.shown.set(seat, wanted);
      }
    }
  }

  private processQueue(now: number): Rect[] {
    const dirty: Rect[] = [];
    if (this.queue.length === 0) return dirty;
    for (const item of [...this.queue].sort((a, b) => a.due - b.due)) {
      if (now < item.due) continue;
      this.queue.splice(this.queue.indexOf(item), 1);
      const tr = item.tr;
      const started = this.startEntrance(tr, now);
      if (tr.kind === 'leave') {
        if (this.shown.get(tr.seat)?.name === tr.entry.name) {
          this.shown.delete(tr.seat);
          dirty.push(...this.painter.setPeople([...this.shown.values()]));
        }
      } else if (!started && this.target?.get(tr.seat)?.name === tr.entry.name) {
        this.shown.set(tr.seat, tr.entry);
        dirty.push(...this.painter.setPeople([...this.shown.values()]));
      }
    }
    return dirty;
  }

  private startEntrance(tr: Transition, now: number): boolean {
    if (Object.keys(this.layout.walkers).length === 0) return false;
    const path = this.layout.pathFor(tr.seat);
    if (path === null) return false;
    let key = tr.entry.sprite || 'guest';
    if (!this.layout.hasWalker(key)) key = 'guest';
    if (!this.layout.hasWalker(key)) return false;
    const points = path.path.map((p) => [p.x, p.z] as const);
    const move = new Entrance(tr.kind, key, points, [path.look.x, path.look.z]);
    this.walkers.push({
      visit: move,
      name: tr.entry.name,
      id: `${tr.kind}-${tr.seat}`,
      t0: now,
      nextFrame: now,
      sig: null,
      move: tr
    });
    return true;
  }

  // ---- visitors (the easter eggs of /tv) ---------------------------------------------------------
  private ensureVisits(date: string): EggVisit[] {
    if (this.visitsDate !== date) {
      this.visitsDate = date;
      this.visits = visitsForDate(date);
      this.startedVisits = new Set();
    }
    return this.visits;
  }

  private nextVisit(seconds: number): EggVisit | null {
    for (const visit of this.visits) {
      if (!this.startedVisits.has(visit.id) && visit.startMinute * 60 > seconds) return visit;
    }
    return null;
  }

  private startVisit(visit: EggVisit, seat: number | null, now: number): boolean {
    const path = this.layout.pathFor(seat);
    if (path === null) return false;
    const points = path.path.map((p) => [p.x, p.z] as const);
    const run = new Visit(visit.key, points, [path.look.x, path.look.z], visit.stay);
    this.walkers.push({ visit: run, name: visit.name, id: visit.id, t0: now, nextFrame: now, sig: null });
    return true;
  }

  private updateVisits(date: string, seconds: number, tableHour: number): void {
    const visits = this.ensureVisits(date);
    if (this.walkers.length > 0) return;
    const present = [...this.shown.values()];
    const taken = present.map((entry) => entry.seat);
    const due = dueVisit(visits, seconds / 60, this.startedVisits);
    if (due !== null) {
      this.startedVisits.add(due.id);
      this.startVisit(due, chooseSeat(due, taken), this.now());
    }
  }

  // ---- one animation step ------------------------------------------------------------------------
  private collectPoses(now: number): { poses: WalkerPose[]; changed: boolean } {
    const poses: WalkerPose[] = [];
    const finished: WalkerState[] = [];
    for (const walker of this.walkers) {
      const t = now - walker.t0;
      if (t >= walker.visit.duration) {
        finished.push(walker);
        continue;
      }
      poses.push({ key: walker.visit.key, name: walker.name, pose: walker.visit.pose(t) });
      const wait = walker.visit.nextChange(t, WALK_FPS);
      walker.nextFrame = now + (wait ?? 1);
    }
    for (const walker of finished) {
      this.walkers.splice(this.walkers.indexOf(walker), 1);
      const move = walker.move;
      if (move === undefined) {
        // a visitor's visit is over
      } else if (move.kind === 'arrive' && this.target?.get(move.seat)?.name === move.entry.name) {
        this.shown.set(move.seat, move.entry);
        this.arrived.push(move.seat);
      }
    }
    const signature = JSON.stringify(
      poses.map(({ key, pose }) => [key, pose.heading, pose.frame, Math.round(pose.x * 60), Math.round(pose.z * 60), Math.round(pose.scale * 12)])
    );
    const changed = finished.length > 0 || signature !== this.walkerSig;
    this.walkerSig = poses.length > 0 ? signature : null;
    return { poses, changed };
  }

  private stepAnimation(now: number): void {
    if (['none', 'boot', 'offline'].includes(this.drawnState)) return;
    const t = now - this.animEpoch;
    const dueWalk = this.walkers.some((walker) => now >= walker.nextFrame);
    let dirty: Rect[] = this.processQueue(now);
    const fading = this.stepDim(now);
    let poses: WalkerPose[] = [];
    let walkersChanged = false;
    if (dueWalk) {
      const collected = this.collectPoses(now);
      poses = collected.poses;
      walkersChanged = collected.changed;
    }
    if (this.arrived.length > 0) {
      this.arrived = [];
      dirty.push(...this.painter.setPeople([...this.shown.values()]));
    }
    if (this.animate && !this.sleeping) {
      if (now >= this.lastIdlePaint + 1 / IDLE_FPS) {
        dirty.push(...this.painter.tickIdle(t, this.layout.screenFrames, this.layout.screenStep));
        this.lastIdlePaint = now;
      }
      if (now >= this.lastAmbientPaint + 1 / IDLE_FPS) {
        dirty.push(...this.painter.ambientTick(t));
        this.lastAmbientPaint = now;
      }
    }
    if (fading) {
      // The whole picture changes with the dim: one full repaint per fade step.
      if (poses.length === 0 && this.walkers.length > 0) poses = this.collectPoses(now).poses;
      this.painter.paintFull(poses);
      this.fullPaints += 1;
      return;
    }
    if (dirty.length === 0 && !walkersChanged) return;
    if (poses.length === 0 && this.walkers.length > 0) poses = this.collectPoses(now).poses;
    this.painter.paint(dirty, poses);
    this.partialPaints += 1;
  }

  // ---- the night dim -----------------------------------------------------------------------------
  private setDimGoal(goal: number, now: number): void {
    if (!this.dimInit || !this.animate) {
      // The first picture (page load, late load after LEAVE_HOUR) and tests: no fade.
      this.dimInit = true;
      this.dimLevel = this.dimGoal = this.dimFrom = goal;
      return;
    }
    if (goal === this.dimGoal) return;
    this.dimFrom = this.dimLevel;
    this.dimGoal = goal;
    this.dimT0 = now;
    this.nextDimFrame = now;
  }

  /** Moves the fade on when a step is due; true when the picture has to be repainted in full. */
  private stepDim(now: number): boolean {
    if (this.dimLevel === this.dimGoal || now < this.nextDimFrame) return false;
    const x = Math.min(1, Math.max(0, (now - this.dimT0) / DIM_FADE_SECONDS));
    const eased = x * x * (3 - 2 * x);
    this.dimLevel = x >= 1 ? this.dimGoal : this.dimFrom + (this.dimGoal - this.dimFrom) * eased;
    this.nextDimFrame = now + 1 / DIM_FPS;
    this.painter.setDim(this.dimLevel);
    return true;
  }

}

