<script lang="ts">
  import { onMount, tick, type Component } from 'svelte';
  import { api, ApiError, startLiveUpdates, type BadgesData, type InsightsData, type MeData, type WeekData } from '../lib/api';
  import { net } from '../lib/net.svelte';
  import { daylightAt } from '../lib/daylight';
  import { parseView, viewQuery } from '../lib/url-state';
  import { planSameAsLast, suggestFor, usualFor } from '../lib/habits';
  import { commandFor, typingTarget } from '../lib/shortcuts';
  import { buildIcs, downloadIcs } from '../lib/ics';
  import { haptics } from '../lib/haptics';
  import { bookAll, bookAllError, toRoomState } from '../lib/booking';
  import { addDays, dayNumber, isWeekday, mediumDate, sameWeekday, shortDate, weekdayShort } from '../lib/dates';
  import { openingHoursText } from '../lib/hours-text';
  import { introDue } from '../lib/intro';
  import { awayBannerText, awayText, awayUntilToday, bookedText, cancelledText, movedText } from '../lib/seat-copy';
  import { seats } from '../lib/layout';
  import type { SeatViewData } from '../lib/seat-view';
  import { SHOW_ROOM_3D } from '../lib/features';
  import { browserHints, browserStorage, rememberPhoneView, resolvePhoneView, type PhoneView } from '../lib/phone-view';
  import {
    PLAN_FIRST_HOUR,
    PLAN_HOURS,
    PLAN_LAST_HOUR,
    clampHour,
    hourLabel,
    isFreeKind,
    myDay,
    isOpenHour,
    nowChip as nowChipFor,
    planAt,
    rangeLabel,
    startDay,
    weekHeat,
    whoAt,
    type PlanSeat
  } from '../lib/plan';
  import {
    DAY_END_HOUR,
    DAY_START_HOUR,
    formatHour,
    formatHourRange,
    seatStatus as computeSeatStatus,
    type Booking,
    type HourRange,
    type SeatStatus
  } from '../../worker/rules';
  import FloorPlan from './FloorPlan.svelte';
  import WeekHeat from './WeekHeat.svelte';
  import HourStrip from './HourStrip.svelte';
  import SeatPanel from './SeatPanel.svelte';
  import MyDay from './MyDay.svelte';
  import AccountMenu from './AccountMenu.svelte';
  import ThemeSwitch from './ThemeSwitch.svelte';
  import { colorOverridesOf, colorSlot } from '../lib/people-colors';
  import DayBar from './DayBar.svelte';
  import DeviceNotice from './DeviceNotice.svelte';
  import Toast from './Toast.svelte';
  import ShortcutHelp from './ShortcutHelp.svelte';
  import CharacterEditorHost from './character/CharacterEditorHost.svelte'; // CUSTOM-E4 (13/22)
  import CharacterEntryCard from './character/CharacterEntryCard.svelte'; // CUSTOM-E4 (14/22)
  import { characterMenuItems } from '../lib/characters/editor-open'; // CUSTOM-E4 (15/22)
  import VersionStamp from './VersionStamp.svelte';
  // The You and People panels are loaded the first time their tab opens.
  type PanelComponent = Component<any>;

  type ViewMode = 'room' | 'plan';

  interface RoomViewProps {
    week: WeekData;
    date: string;
    hour: number;
    seatStates: SeatViewData[];
    selectedSeat: number | null;
    past: boolean;
    phone?: boolean;
    onSelectSeat: (seat: number) => void;
    onEmptyTap?: () => void;
    onReady?: () => void;
    onUnavailable: () => void;
  }

  let { session, onSignOut }: { session: MeData; onSignOut: () => void } = $props();

  /* ---------------- layout mode ---------------- */
  const PHONE_QUERY = '(max-width: 599px)';
  let phone = $state(typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY).matches : false);

  /* ---------------- weeks and days ---------------- */
  function todayWeekIndex(): number {
    if (!isWeekday(session.today)) return -1;
    return session.weeks.findIndex(
      (start) => session.today >= start && session.today <= addDays(start, 6)
    );
  }

  /** Today while the room is open or about to open, the next weekday once today's hours are over. */
  const openingDay = startDay(session.today, session.nowHour);

  function weekIndexOfDay(date: string): number {
    return session.weeks.findIndex((start) => date >= start && date <= addDays(start, 4));
  }

  function defaultWeekIndex(): number {
    const index = weekIndexOfDay(openingDay);
    if (index >= 0) return index;
    return Math.min(1, session.weeks.length - 1);
  }

  function dateForWeek(index: number): string {
    const start = session.weeks[index];
    if (!start) return session.today;
    return weekIndexOfDay(openingDay) === index ? openingDay : start;
  }

  /** A shared link (?d=2026-12-10&h=15&seat=9) opens that day, hour and seat. */
  const urlView = typeof location === 'undefined' ? { date: null, hour: null, seat: null } : parseView(location.search);
  function weekIndexOf(date: string | null): number {
    return date ? session.weeks.findIndex((start) => date >= start && date <= addDays(start, 4)) : -1;
  }
  const urlWeek = weekIndexOf(urlView.date);
  let pendingSeat: number | null = urlView.seat;
  const defaultDate = dateForWeek(defaultWeekIndex());

  let weekIndex = $state(urlWeek >= 0 ? urlWeek : defaultWeekIndex());
  const initialDate = urlWeek >= 0 ? (urlView.date as string) : defaultDate;
  let selectedDate = $state(initialDate);
  let week = $state<WeekData | null>(null);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let toast = $state<{ id: number; text: string; undo?: () => Promise<void> } | null>(null);
  let toastSeq = 0;
  /** Week being loaded while the previous one stays on screen. */
  let switching = $state(false);
  let sheetSeat = $state<number | null>(null);
  let panelKey = $state(0);
  let weekSheet = $state(false);
  let requestSeq = 0;
  let insights = $state<InsightsData | null>(null);
  /** Person picked in the people list: highlighted on the map. */
  let focusId = $state<string | null>(null);
  let celebrate = $state<number | null>(null);
  let celebrateTimer: ReturnType<typeof setTimeout> | undefined;
  let showHelp = $state(false);
  /** Office presence dialog (docs/presence.md): loaded the first time it is opened. */
  let PresenceView = $state<PanelComponent | null>(null);
  let weekTab = $state<'week' | 'people' | 'you' | 'stats'>('week');
  let peoplePanel = $state<{ focusSearch: () => void } | null>(null);
  let PeoplePanelView = $state<PanelComponent | null>(null);
  let YouPanelView = $state<PanelComponent | null>(null);
  let StatsPanelView = $state<PanelComponent | null>(null);
  let badges = $state<BadgesData['people'] | null>(null);
  /** Day the week being loaded will show (same weekday as now), so the chips move at once. */
  let targetDate = $state<string | null>(null);

  let nowHourLive = $derived(week?.nowHour ?? session.nowHour);
  let today = $derived(week?.today ?? session.today);
  /** Inside opening hours. After that "now" is not a plan hour. */
  let nowOpen = $derived(isOpenHour(nowHourLive));

  /** The hour "Now" jumps to: the current hour, or the first hour when the room is closed. */
  function nowSlot(): number {
    return nowOpen ? nowHourLive : PLAN_FIRST_HOUR;
  }

  function defaultHourFor(day: string): number {
    return day === session.today ? nowSlot() : PLAN_FIRST_HOUR;
  }

  let hour = $state(urlView.hour ?? defaultHourFor(initialDate));
  let weekStart = $derived(session.weeks[weekIndex] ?? session.today);
  /** The five day chips exist before the week arrives, so the page does not jump when it loads. */
  let shownDays = $derived([0, 1, 2, 3, 4].map((offset) => addDays(weekStart, offset)));
  /** The day the chips mark: the target while another week loads. */
  let markedDate = $derived(switching && targetDate ? targetDate : selectedDate);
  /** Closed days of the shown week (date to label), from /api/week. */
  let closedMap = $derived(new Map((week?.closed ?? []).map((entry) => [entry.date, entry.label] as const)));
  let closedLabel = $derived(closedMap.get(selectedDate) ?? null);

  /* ---------------- 3D room (default view; ?room3d=0 opts out) ----------------
     Desktop: Room by default, the Plan toggle stays. Phone: Room by default on a device with WebGL2 that is not
     low-memory / data-saving, otherwise the Plan; the phone remembers its last choice per browser. The plan
     is drawn first and stays under the room until the room is ready, so the first paint is the 2D map. */
  let webgl2Memo: boolean | null = null;
  function webgl2Available(): boolean {
    if (webgl2Memo !== null) return webgl2Memo;
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2');
      if (!context) {
        webgl2Memo = false;
        return false;
      }
      context.getExtension('WEBGL_lose_context')?.loseContext();
      webgl2Memo = true;
    } catch {
      webgl2Memo = false;
    }
    return webgl2Memo;
  }

  let viewMode = $state<ViewMode>(SHOW_ROOM_3D ? 'room' : 'plan');
  let phoneView = $state<PhoneView>(SHOW_ROOM_3D ? resolvePhoneView(browserStorage(), browserHints(), webgl2Available()) : 'plan');
  let roomComponent = $state<Component<RoomViewProps> | null>(null);
  let roomLoading = $state(false);
  let roomFailed = $state(false);
  /** The phone room has drawn its first frame (until then the plan is still shown under it). */
  let roomReady = $state(false);
  let wantRoom = $derived(SHOW_ROOM_3D && (phone ? phoneView === 'room' : viewMode === 'room'));
  let showRoom = $derived(wantRoom && !roomFailed);
  /** The phone has a Room/Plan toggle when it can draw the room at all. */
  let phoneToggle = $derived(SHOW_ROOM_3D && webgl2Available());
  /** The phone is showing the 3D room (not only waiting for it). */
  let phoneRoomOn = $derived(phone && showRoom && roomComponent !== null);

  /** First-run intro: a lazy chunk, fetched only on a first visit, once the room (or plan) is on screen. */
  let IntroView = $state<Component<{ phone: boolean; seat: number | null; onClose: () => void }> | null>(null);
  let introGone = $state(false);
  $effect(() => {
    if (introGone || IntroView || !week || (phoneRoomOn && !roomReady) || sheetSeat !== null || weekSheet || showHelp) return;
    if (!introDue(location.search, browserStorage())) {
      introGone = true;
      return;
    }
    const timer = setTimeout(() => void import('./Intro.svelte').then((module) => (IntroView = module.default as unknown as typeof IntroView)), 600);
    return () => clearTimeout(timer);
  });

  async function ensureRoom(): Promise<void> {
    if (!SHOW_ROOM_3D || roomComponent || roomLoading || roomFailed) return;
    if (!webgl2Available()) {
      roomFailed = true;
      return;
    }
    roomLoading = true;
    try {
      const module = await import('./RoomView.svelte');
      roomComponent = module.default as unknown as Component<RoomViewProps>;
    } catch (caught) {
      console.error('3D room failed to import', caught);
      roomFailed = true;
    } finally {
      roomLoading = false;
    }
  }

  function selectViewMode(mode: ViewMode): void {
    if (phone) {
      phoneView = mode;
      rememberPhoneView(browserStorage(), mode);
    } else {
      viewMode = mode;
    }
    roomFailed = false;
    roomReady = false;
    if (mode === 'room') void ensureRoom();
  }

  /* ---------------- derived room data ---------------- */
  let roomState = $derived(week ? toRoomState(week) : null);

  /** Seat states for every hour of the selected day: [hourIndex][seatIndex]. */
  let dayGrid = $derived.by((): PlanSeat[][] => {
    if (!week) return [];
    const data = week;
    return PLAN_HOURS.map((h) => planAt(data, selectedDate, h, session.person.id));
  });
  let planNow = $derived(dayGrid[hour - PLAN_FIRST_HOUR] ?? []);
  /** Seats anyone could take at the hour shown (free, or released by their owner). */
  let freeNow = $derived(planNow.filter((spot) => isFreeKind(spot.kind)).map((spot) => spot.seat));
  let heat = $derived(week ? weekHeat(week) : []);
  let dayIndex = $derived(week ? week.days.indexOf(selectedDate) : -1);
  let dayCounts = $derived(heat[dayIndex] ?? []);
  let headCount = $derived(dayCounts[hour - PLAN_FIRST_HOUR] ?? 0);
  let past = $derived(week !== null && selectedDate < week.today);
  /** Nothing can be booked: a past day or a closed day. */
  let locked = $derived(past || closedLabel !== null);

  function sameSpot(a: PlanSeat, b: PlanSeat): boolean {
    return a.kind === b.kind && a.name === b.name && a.isGuest === b.isGuest;
  }

  function runOf(seat: number, h: number): [number, number] {
    if (dayGrid.length === 0) return [h, h + 1];
    const index = h - PLAN_FIRST_HOUR;
    const pick = (i: number) => dayGrid[i][seat - 1];
    let low = index;
    let high = index;
    while (low > 0 && sameSpot(pick(low - 1), pick(index))) low -= 1;
    while (high < dayGrid.length - 1 && sameSpot(pick(high + 1), pick(index))) high += 1;
    return [PLAN_FIRST_HOUR + low, PLAN_FIRST_HOUR + high + 1];
  }

  function seatLabel(seat: PlanSeat): string {
    const r = rangeLabel(runOf(seat.seat, hour));
    switch (seat.kind) {
      case 'free':
        return `Seat ${seat.seat}, free ${r}`;
      case 'away':
        return `Seat ${seat.seat}, free ${r}, ${seat.owner ?? 'the owner'} is away`;
      case 'mine':
        return `Seat ${seat.seat}, yours ${r}`;
      case 'taken':
        return `Seat ${seat.seat}, ${seat.name ?? 'taken'}${seat.isGuest ? ' (guest)' : ''} ${r}`;
      case 'fixed':
        return `Seat ${seat.seat}, fixed seat of ${seat.name ?? 'its owner'}, in ${r}`;
    }
  }

  let nowMark = $derived(nowOpen ? nowHourLive : null);
  let atNow = $derived(selectedDate === today && nowOpen && hour === nowHourLive);
  let canGoNow = $derived(todayWeekIndex() >= 0);
  /**
   * The little chip next to the hour: "Now" when the plan shows the current
   * hour, "Closed" when today is selected outside opening hours, else a
   * button that jumps back.
   */
  let nowChip = $derived(nowChipFor({ canGoNow, selectedDate, today, nowHour: nowHourLive, hour }));

  function whoFor(date: string, h: number) {
    if (!week) return [];
    return whoAt(week, date, h, session.person.id);
  }

  let myInfo = $derived(week ? myDay(week, selectedDate, session.person.id) : { kind: 'none' as const });

  /* ---------------- light, presence, habits ---------------- */
  let daylight = $derived(daylightAt(hour));
  /** The plan shows the current hour of today: people in the room pulse softly. */
  let live = $derived(selectedDate === today && nowOpen && hour === nowHourLive);
  let isOwner = $derived((week?.people.find((person) => person.id === session.person.id)?.fixedSeat ?? session.person.fixedSeat) !== null);
  /** Colours people chose for themselves (name to slot); everybody else keeps the automatic one. */
  let colors = $derived(colorOverridesOf(week?.people ?? []));
  let myColor = $derived(week?.people.find((person) => person.id === session.person.id)?.color ?? session.person.color ?? null);
  let colorBusy = $state(false);

  async function pickColor(slot: number | null): Promise<void> {
    if (colorBusy) return;
    colorBusy = true;
    try {
      await api.setColor(slot);
      session.person.color = slot;
      if (week) {
        week = { ...week, people: week.people.map((person) => (person.id === session.person.id ? { ...person, color: slot } : person)) };
        lastWeekJson = JSON.stringify(week);
      }
    } catch (caught) {
      showToast(messageOf(caught));
    } finally {
      colorBusy = false;
    }
  }
  let focusName = $derived(focusId ? (week?.people.find((person) => person.id === focusId)?.name ?? null) : null);
  let usual = $derived(insights && !isOwner ? usualFor(insights.history, selectedDate, today) : null);
  let suggestion = $derived(
    week && !locked && dayGrid.length > 0
      ? suggestFor({
          usual,
          grid: dayGrid,
          firstHour: PLAN_FIRST_HOUR,
          date: selectedDate,
          today,
          nowHour: nowHourLive,
          hasBooking: myInfo.kind === 'booked',
          isOwner
        })
      : null
  );
  let repeatPlan = $derived(
    week && insights && !isOwner
      ? planSameAsLast({ week, history: insights.history, viewerId: session.person.id, today, nowHour: nowHourLive, firstHour: PLAN_FIRST_HOUR, hours: PLAN_HOURS })
      : null
  );
  let repeatDays = $derived(repeatPlan ? new Set(repeatPlan.items.map((item) => item.date)).size : 0);
  let myWeekBookings = $derived(
    week
      ? week.bookings.filter((booking) => booking.personId === session.person.id && !booking.isGuest && booking.date >= week!.today)
      : []
  );
  let releasedHours = $derived(
    week ? week.away.filter((range) => range.personId === session.person.id).reduce((sum, range) => sum + range.endHour - range.startHour, 0) : 0
  );
  /** The viewer's own away hours today (they live in the loaded week, which holds today only while it is shown). */
  let awayToday = $derived(
    week && isOwner ? week.away.filter((range) => range.personId === session.person.id && range.date === week!.today) : []
  );
  /** Set while the owner is marked away today and the day is not over: the banner and its one-tap "I'm here". */
  let awayUntil = $derived(awayUntilToday(awayToday, nowHourLive));
  let awayBanner = $derived(awayUntil !== null && !closedMap.has(today));
  let presenceNote = $derived(
    !week || locked || loading ? '' : headCount === 0 ? 'Nobody in at this hour. The room is all yours.' : headCount >= 10 ? 'Full house: every seat is taken.' : ''
  );

  /* ---------------- seat details ---------------- */
  function seatStatusFor(number: number): SeatStatus | null {
    if (!roomState) return null;
    return computeSeatStatus(roomState, number, selectedDate, session.person.id);
  }

  let sheetStatus = $derived(sheetSeat === null ? null : seatStatusFor(sheetSeat));
  let canBookWeek = $derived.by(() => {
    const data = week;
    return data !== null && data.days.some((day) => day >= data.today);
  });

  // Seat views for the 3D room.
  let seatViews = $derived.by((): SeatViewData[] => {
    if (!SHOW_ROOM_3D) return [];
    return seats.map((seat) => {
      const status = seatStatusFor(seat.number);
      return status
        ? { number: seat.number, state: status.state, name: status.label, freeRanges: status.freeRanges }
        : { number: seat.number, state: 'free' };
    });
  });

  /* ---------------- messages ---------------- */
  function messageOf(value: unknown): string {
    let message = value instanceof Error ? value.message : 'Something went wrong.';
    if (value instanceof ApiError && Array.isArray(value.extra.skipped)) {
      const skipped = value.extra.skipped.filter(
        (entry): entry is { date: string; reason: string } =>
          entry !== null &&
          typeof entry === 'object' &&
          typeof (entry as { date?: unknown }).date === 'string' &&
          typeof (entry as { reason?: unknown }).reason === 'string'
      );
      message += skipSummary(skipped);
    }
    return message;
  }

  function showToast(text: string, undo?: () => Promise<void>): void {
    toastSeq += 1;
    toast = { id: toastSeq, text, undo };
  }

  async function runUndo(): Promise<void> {
    const undo = toast?.undo;
    if (!undo) return;
    toast = null;
    busy = true;
    try {
      await undo();
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
      await loadWeek();
    }
  }

  function skipSummary(skipped: Array<{ date: string; reason: string }>): string {
    if (skipped.length === 0) return '';
    return ` Skipped: ${skipped
      .map((entry) => `${weekdayShort(entry.date)} ${dayNumber(entry.date)} (${entry.reason})`)
      .join('; ')}.`;
  }

  /* ---------------- loading ---------------- */
  /**
   * Loads the shown week. The previous week stays on the plan while the next
   * one arrives; only when it is here does the selected day change.
   */
  async function loadWeek(moved = false): Promise<void> {
    const seq = ++requestSeq;
    loading = true;
    try {
      const data = await api.week(session.weeks[weekIndex] ?? weekStart);
      if (seq !== requestSeq) return;
      week = data;
      lastWeekJson = JSON.stringify(data);
      if (moved || !data.days.includes(selectedDate)) {
        const keep = targetDate !== null && data.days.includes(targetDate);
        selectedDate = keep ? (targetDate as string) : dateForWeek(weekIndex);
        if (!data.days.includes(selectedDate)) selectedDate = data.days[0] ?? data.weekStart;
        // A week move that keeps the weekday keeps the hour too.
        if (!keep) hour = defaultHourFor(selectedDate);
      }
      error = '';
    } catch (caught) {
      if (seq !== requestSeq) return;
      error = messageOf(caught);
    } finally {
      if (seq === requestSeq) {
        loading = false;
        switching = false;
        targetDate = null;
      }
    }
  }

  /** Last week reply as text: a refresh that brings nothing new changes nothing on screen. */
  let lastWeekJson = '';
  /**
   * Live update: someone else changed something. Reloads only the shown week,
   * without the loading bar, keeps the selection, and does nothing while this
   * device is saving a change of its own (that save reloads when it is done).
   */
  async function refreshQuiet(): Promise<void> {
    if (busy || switching || loading || document.visibilityState === 'hidden') return;
    const seq = ++requestSeq;
    try {
      const data = await api.week(session.weeks[weekIndex] ?? weekStart);
      if (seq !== requestSeq || busy || switching) return;
      const json = JSON.stringify(data);
      if (json === lastWeekJson) return;
      lastWeekJson = json;
      week = data;
    } catch {
      // A failed background refresh is not worth a message: the next change tries again.
    }
  }

  async function loadInsights(): Promise<void> {
    try {
      insights = await api.insights();
    } catch {
      // Habits are a nicety: without them the app simply offers no suggestions.
    }
  }

  onMount(() => {
    const query = matchMedia(PHONE_QUERY);
    const onChange = () => {
      phone = query.matches;
      if (wantRoom) void ensureRoom();
    };
    query.addEventListener('change', onChange);
    const onOnline = () => {
      void loadWeek();
      void loadInsights();
    };
    window.addEventListener('online', onOnline);
    const stopLive = startLiveUpdates(() => void refreshQuiet());
    void loadWeek().then(() => {
      // Phone: the plan paints first, the room chunk is fetched right after.
      if (phone && wantRoom) void ensureRoom();
      if (pendingSeat !== null) {
        selectSeat(pendingSeat);
        pendingSeat = null;
      }
      if (!isWeekday(session.today) && urlWeek < 0) {
        showToast(`It's the weekend, the room is closed. Showing ${mediumDate(selectedDate)}.`);
      }
    });
    void loadInsights();
    if (!phone && wantRoom) void ensureRoom();
    return () => {
      query.removeEventListener('change', onChange);
      window.removeEventListener('online', onOnline);
      stopLive();
      if (celebrateTimer) clearTimeout(celebrateTimer);
      if (urlTimer) clearTimeout(urlTimer);
      if (popTimer) clearTimeout(popTimer);
    };
  });

  /* ---------------- navigation ---------------- */
  /** Moves to another week and keeps the same weekday (Wednesday stays Wednesday). */
  function selectWeek(index: number): void {
    if (index < 0 || index >= session.weeks.length || index === weekIndex) return;
    const target = sameWeekday(targetDate ?? selectedDate, session.weeks[weekIndex], session.weeks[index]);
    weekIndex = index;
    targetDate = target;
    sheetSeat = null;
    error = '';
    switching = true;
    void loadWeek(true);
  }

  function selectDay(day: string): void {
    if (day === selectedDate) return;
    selectedDate = day;
    error = '';
  }

  function setHour(next: number): void {
    hour = clampHour(next);
  }

  function goTo(date: string, h: number): void {
    selectedDate = date;
    hour = clampHour(h);
    error = '';
  }

  function goNow(): void {
    const index = todayWeekIndex();
    if (index < 0) return;
    if (index !== weekIndex) {
      weekIndex = index;
      targetDate = null;
      sheetSeat = null;
      switching = true;
      void loadWeek(true);
      return;
    }
    goTo(session.today === today ? today : session.today, nowSlot());
  }

  function selectSeat(number: number): void {
    if (closedLabel !== null) return;
    haptics.select();
    error = '';
    sheetSeat = number;
    panelKey += 1;
    // Tablet (one column): the seat card sits under the map, bring it into view.
    if (!phone && seatCard && matchMedia('(max-width: 959px)').matches) {
      void tick().then(() => {
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        seatCard?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
      });
    }
  }
  let seatCard = $state<HTMLElement | null>(null);

  function closeSeat(): void {
    sheetSeat = null;
    error = '';
  }

  /** "No seat today · Find a seat": pick the first seat that is free at the hour shown. */
  function findSeat(): void {
    const free = planNow.find((seat) => isFreeKind(seat.kind));
    if (free) {
      selectSeat(free.seat);
      return;
    }
    const later = dayGrid.findIndex((row, index) => index > hour - PLAN_FIRST_HOUR && row.some((seat) => isFreeKind(seat.kind)));
    if (later >= 0) {
      hour = PLAN_FIRST_HOUR + later;
      const seat = dayGrid[later].find((entry) => isFreeKind(entry.kind));
      if (seat) selectSeat(seat.seat);
      return;
    }
    showToast('No free seat left on this day.');
  }

  /* ---------------- actions ---------------- */
  /** Runs one change, shows its error in the open panel, reloads the week. */
  async function act(work: () => Promise<void>, closeAfter = true): Promise<void> {
    busy = true;
    error = '';
    try {
      await work();
      if (closeAfter) sheetSeat = null;
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
      await loadWeek();
      void loadInsights();
    }
  }

  function celebrateSeat(seat: number): void {
    celebrate = seat;
    if (celebrateTimer) clearTimeout(celebrateTimer);
    celebrateTimer = setTimeout(() => {
      celebrate = null;
    }, 1300);
  }

  /**
   * Books at once on screen (optimistic), then confirms with the server. If the
   * server says no, the plan snaps back and the seat reopens with the reason.
   */
  async function bookNow(date: string, seat: number, range: HourRange, guest: boolean, guestName: string): Promise<void> {
    if (!week || busy) return;
    const before = week;
    const cleanName = guest ? guestName.trim() || null : null;
    busy = true;
    error = '';
    week = {
      ...before,
      bookings: [
        ...before.bookings,
        {
          id: `pending_${Date.now()}`,
          personId: session.person.id,
          name: session.person.name,
          date,
          seat,
          startHour: range.startHour,
          endHour: range.endHour,
          isGuest: guest,
          guestName: cleanName
        }
      ]
    };
    sheetSeat = null;
    try {
      const result = await api.book({ date, seat, startHour: range.startHour, endHour: range.endHour, guest, guestName: cleanName });
      celebrateSeat(seat);
      haptics.success();
      showToast(
        bookedText(seat, [date], [range], guest),
        async () => {
          await api.cancel(result.booking.id);
          showToast('Booking undone.');
        }
      );
      if (date === selectedDate && (hour < range.startHour || hour >= range.endHour)) hour = range.startHour;
    } catch (caught) {
      week = before;
      error = messageOf(caught);
      sheetSeat = seat;
      panelKey += 1;
    } finally {
      busy = false;
      await loadWeek();
      void loadInsights();
    }
  }

  async function bookSeat(range: HourRange, guest: boolean, guestName: string): Promise<void> {
    if (sheetSeat === null) return;
    await bookNow(selectedDate, sheetSeat, range, guest, guestName);
  }

  /**
   * Several time slots on this seat (one booking each, for this day or for
   * every day of the repeat). If one is refused the ones already made are
   * cancelled again and the panel shows why.
   */
  async function bookRanges(ranges: HourRange[], days: string[] | null, guest: boolean, guestName: string): Promise<string | null> {
    if (sheetSeat === null || ranges.length === 0 || busy) return null;
    const seat = sheetSeat;
    const cleanName = guest ? guestName.trim() || null : null;
    const dates = days ?? [selectedDate];
    const items = dates.flatMap((date) => ranges.map((range) => ({ date, startHour: range.startHour, endHour: range.endHour })));
    const label = (item: { date: string; startHour: number; endHour: number }): string =>
      `${formatHourRange(item.startHour, item.endHour)}${dates.length > 1 ? ` on ${shortDate(item.date)}` : ''}`;
    const slots = ranges.map((range) => ({ startHour: range.startHour, endHour: range.endHour }));
    busy = true;
    error = '';
    let failure: string | null = null;
    try {
      const result = await bookAll(
        items,
        async (item) => (await api.book({ ...item, seat, guest, guestName: cleanName })).booking,
        (id) => api.cancel(id)
      );
      if (result.ok) {
        celebrateSeat(seat);
        haptics.success();
        sheetSeat = null;
        showToast(
          bookedText(seat, dates, slots, guest),
          async () => {
            for (const id of result.ids) await api.cancel(id);
            showToast('Bookings undone.');
          }
        );
      } else {
        failure = bookAllError(result, label);
      }
    } catch (caught) {
      failure = messageOf(caught);
    } finally {
      busy = false;
      await loadWeek();
      void loadInsights();
    }
    // The panel shows this itself: a reload clears the shared error line.
    return failure;
  }

  async function bookUsual(): Promise<void> {
    const pick = suggestion;
    if (!pick) return;
    await bookNow(selectedDate, pick.seat, { startHour: pick.startHour, endHour: pick.endHour }, false, '');
  }

  /** Same seat and hours as the matching days last week, where they are free. */
  async function bookRepeat(): Promise<void> {
    const plan = repeatPlan;
    if (!plan || plan.items.length === 0 || busy) return;
    busy = true;
    error = '';
    const created: string[] = [];
    const skipped = plan.skipped.map((entry) => ({ date: entry.date, reason: entry.why }));
    for (const item of plan.items) {
      try {
        const result = await api.book({ date: item.date, seat: item.seat, startHour: item.startHour, endHour: item.endHour });
        created.push(result.booking.id);
      } catch (caught) {
        skipped.push({ date: item.date, reason: messageOf(caught).replace(/\.$/, '') });
      }
    }
    busy = false;
    if (created.length > 0) haptics.success();
    showToast(
      created.length === 0
        ? `Nothing booked.${skipSummary(skipped)}`
        : `${created.length} booking${created.length === 1 ? '' : 's'} like last week.${skipSummary(skipped)}`,
      created.length === 0
        ? undefined
        : async () => {
            for (const id of created) await api.cancel(id);
            showToast('Bookings undone.');
          }
    );
    await loadWeek();
    void loadInsights();
  }

  function exportCalendar(): void {
    if (myWeekBookings.length === 0) {
      showToast('No bookings to add this week.');
      return;
    }
    downloadIcs(
      `room310-week-${weekStart}.ics`,
      buildIcs(myWeekBookings.map((booking) => ({ date: booking.date, seat: booking.seat, startHour: booking.startHour, endHour: booking.endHour })))
    );
    showToast(`Calendar file saved: ${myWeekBookings.length} booking${myWeekBookings.length === 1 ? '' : 's'}.`);
  }

  async function shareView(): Promise<void> {
    const url = `${location.origin}${location.pathname}${viewQuery({ date: selectedDate, hour, seat: sheetSeat })}`;
    try {
      if (phone && typeof navigator.share === 'function') {
        await navigator.share({ title: 'Room 310', url });
        return;
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link copied. It opens this day, hour and seat.');
    } catch {
      showToast(url);
    }
  }

  async function installApp(): Promise<void> {
    const offer = net.installPrompt;
    if (!offer) return;
    net.installPrompt = null;
    await offer.prompt();
  }

  /* ---------------- the address follows the view ---------------- */
  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const date = selectedDate;
    const h = hour;
    const seat = sheetSeat;
    if (urlTimer) clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      // The plain address means "now"; only a view the person moved away from it is written down.
      const plain = date === defaultDate && h === defaultHourFor(date) && seat === null;
      try {
        history.replaceState(null, '', `${location.pathname}${plain ? '' : viewQuery({ date, hour: h, seat })}`);
      } catch {
        // Some browsers limit replaceState calls: the next change will write it.
      }
    }, 400);
  });

  async function moveSeat(fromId: string, range: HourRange): Promise<void> {
    if (sheetSeat === null) return;
    const seat = sheetSeat;
    const date = selectedDate;
    await act(async () => {
      const result = await api.move({ fromId, date, seat, startHour: range.startHour, endHour: range.endHour });
      showToast(movedText(seat, date, [range]));
    });
  }

  async function cancelBooking(booking: Booking): Promise<void> {
    await act(async () => {
      const result = await api.cancel(booking.id);
      // Undo books the freed hours again (for a booking that was only cut, just the cut-off part).
      const from = result.cutAtHour ?? booking.startHour;
      showToast(
        result.cutAtHour !== undefined
          ? `Booking ended at ${formatHour(result.cutAtHour)}.`
          : cancelledText(booking.seat, booking.date, [booking]),
        async () => {
          await api.book({
            date: booking.date,
            seat: booking.seat,
            startHour: from,
            endHour: booking.endHour,
            guest: booking.isGuest,
            guestName: booking.guestName
          });
          showToast('Booking restored.');
        }
      );
    });
  }

  async function markAway(range: HourRange): Promise<void> {
    await markAwayDays(range, [selectedDate]);
  }

  /** "I'm away" on one day or on the days left switched on in "Every day this week". */
  async function markAwayDays(range: HourRange, dates: string[]): Promise<void> {
    const seat = sheetSeat;
    if (dates.length === 0 || seat === null) return;
    await act(async () => {
      const done: string[] = [];
      const skipped: Array<{ date: string; reason: string }> = [];
      for (const date of dates) {
        try {
          await api.away(date, range.startHour, range.endHour, true);
          done.push(date);
        } catch (caught) {
          skipped.push({ date, reason: messageOf(caught).replace(/\.$/, '') });
        }
      }
      showToast(
        done.length === 0
          ? `Nothing changed.${skipSummary(skipped)}`
          : `${awayText(seat, done, [range])}${skipSummary(skipped)}`,
        done.length === 0
          ? undefined
          : async () => {
              for (const date of done) await api.away(date, range.startHour, range.endHour, false);
              showToast('Away undone.');
            }
      );
    });
  }

  /** "I'm back". `wholeDay`: every away hour of the day goes, the earlier ones of today included. */
  async function undoAway(range: HourRange, wholeDay = false, date = selectedDate): Promise<void> {
    await act(async () => {
      const result = await api.away(date, range.startHour, range.endHour, false, wholeDay);
      const kept =
        'kept' in result && result.kept.length > 0
          ? ` Kept ${result.kept
              .map((entry) => formatHourRange(entry.startHour, entry.endHour))
              .join(', ')} because those hours are booked.`
          : '';
      // "Away again" can only mark the hours that are still ahead; the ones already gone cannot be marked.
      const removed = 'removed' in result ? result.removed : [range];
      showToast(`You are back, hours taken back.${kept}`, async () => {
        for (const entry of removed) {
          const from = date === today ? Math.max(entry.startHour, nowHourLive) : entry.startHour;
          if (from < entry.endHour) await api.away(date, from, entry.endHour, true);
        }
        showToast('Away again.');
      });
    });
  }

  /** The banner's "I'm here": today's away is cleared completely in one tap. */
  async function imHere(): Promise<void> {
    await undoAway({ startHour: DAY_START_HOUR, endHour: DAY_END_HOUR }, true, today);
  }

  async function signOut(): Promise<void> {
    try {
      await api.logout();
    } finally {
      onSignOut();
    }
  }

  /* ---------------- desktop map sizing ---------------- */
  let mapWidth = $state(0);
  const WIDE_VB = 624;
  const yoursWord = 'Red';
  const PHONE_VB_W = 474;
  const PHONE_VB_H = 624;

  /* ---------------- phone: stage fit, swipe, pop, sheet shift ---------------- */
  let viewportH = $state(typeof window === 'undefined' ? 800 : window.innerHeight);
  let roomy = $derived(viewportH >= 600);
  let tall = $derived(viewportH >= 740);
  let stageW = $state(0);
  let stageH = $state(0);
  let phoneScale = $derived(
    stageW && stageH
      ? Math.max(0.2, Math.min((stageW - 4) / PHONE_VB_W, (stageH - 4) / PHONE_VB_H))
      : 0
  );

  let pop = $state('');
  let popTimer: ReturnType<typeof setTimeout> | undefined;
  function showPop(text: string): void {
    pop = text;
    if (popTimer) clearTimeout(popTimer);
    popTimer = setTimeout(() => {
      pop = '';
    }, 900);
  }

  function countText(count: number): string {
    return count === 0 ? 'nobody in' : count >= 10 ? 'full house' : `${count} in`;
  }

  function dayHourText(date: string, h: number): string {
    return `${weekdayShort(date)} ${dayNumber(date)} · ${hourLabel(h)}`;
  }

  function phoneGo(date: string, h: number, withPop = true): void {
    const next = clampHour(h);
    if (date === selectedDate && next === hour) return;
    haptics.tick();
    goTo(date, next);
    if (withPop && week) {
      const count = heat[week.days.indexOf(date)]?.[next - PLAN_FIRST_HOUR] ?? 0;
      showPop(`${dayHourText(date, next)} · ${countText(count)}`);
    }
  }

  let swipe: { x: number; y: number } | null = null;
  let swallowClick = false;
  function stageDown(event: PointerEvent): void {
    swallowClick = false;
    // The 3D room owns its gestures (drag pans, pinch zooms): no hour swipe over it.
    swipe = phoneRoomOn ? null : { x: event.clientX, y: event.clientY };
  }
  function stageUp(event: PointerEvent): void {
    if (!swipe) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 36 && Math.abs(dx) > 1.4 * Math.abs(dy)) {
      swallowClick = true;
      const next = hour + (dx < 0 ? 1 : -1);
      if (next < PLAN_FIRST_HOUR || next > PLAN_LAST_HOUR) {
        showPop(next < PLAN_FIRST_HOUR ? `${formatHour(PLAN_FIRST_HOUR)} is the first hour` : `${formatHour(PLAN_LAST_HOUR)} is the last hour`);
      } else {
        phoneGo(selectedDate, next);
      }
    }
  }
  function stageClickCapture(event: MouseEvent): void {
    if ((event.target as Element).closest('.corner')) return; // Help and theme are not taps on the map
    if (swallowClick) {
      swallowClick = false;
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    if (phoneRoomOn) return; // a tap on empty floor closes the sheet through the room's onEmptyTap
    const onSeat = (event.target as Element).closest('.ptile');
    if (!onSeat && sheetSeat !== null) closeSeat();
  }

  let mapShift = $state(0);
  /** Phone 3D room: px of the stage the open seat sheet covers; the room is fitted above it. */
  let roomInset = $state(0);
  let sheetEl = $state<HTMLElement | null>(null);
  let appEl = $state<HTMLElement | null>(null);
  let stageEl = $state<HTMLElement | null>(null);
  let mapInEl = $state<HTMLElement | null>(null);

  async function fitSheet(): Promise<void> {
    await tick();
    if (!phone || sheetSeat === null || sheetStatus === null || !sheetEl || !appEl || !stageEl || !mapInEl) {
      mapShift = 0;
      roomInset = 0;
      return;
    }
    if (phoneRoomOn) {
      mapShift = 0;
      const sheetTop = appEl.getBoundingClientRect().bottom - sheetEl.offsetHeight;
      roomInset = Math.max(0, Math.round(stageEl.getBoundingClientRect().bottom - sheetTop));
      return;
    }
    roomInset = 0;
    const tile = mapInEl.querySelector(`.ptile[data-seat="${sheetSeat}"] .tile`);
    if (!tile) return;
    const tileRect = tile.getBoundingClientRect();
    const appRect = appEl.getBoundingClientRect();
    const stageRect = stageEl.getBoundingClientRect();
    const sheetTop = appRect.bottom - sheetEl.offsetHeight;
    const bottom0 = tileRect.bottom + mapShift;
    const top0 = tileRect.top + mapShift;
    let want = Math.max(0, bottom0 + 12 - sheetTop);
    want = Math.min(want, Math.max(0, top0 - stageRect.top - 6));
    mapShift = want;
  }

  $effect(() => {
    // Re-fit whenever the selection, the sheet content or the stage size changes.
    void sheetSeat;
    void hour;
    void selectedDate;
    void stageH;
    void panelKey;
    void phoneRoomOn;
    void sheetStatus;
    void fitSheet();
  });

  let previewCell = $state<{ date: string; hour: number } | null>(null);
  let previewWho = $derived(previewCell ? whoFor(previewCell.date, previewCell.hour) : []);
  let previewClosed = $derived(previewCell ? (closedMap.get(previewCell.date) ?? null) : null);

  function openWeek(): void {
    weekSheet = true;
    sheetSeat = null;
  }

  function closeWeek(): void {
    weekSheet = false;
    previewCell = null;
  }

  function pickFromSheet(date: string, h: number): void {
    closeWeek();
    goTo(date, h);
    if (week) {
      const count = heat[week.days.indexOf(date)]?.[clampHour(h) - PLAN_FIRST_HOUR] ?? 0;
      showPop(`${dayHourText(date, clampHour(h))} · ${countText(count)}`);
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (weekSheet) closeWeek();
      else if (phone && sheetSeat !== null) closeSeat();
      else if (!phone && sheetSeat !== null && !typingTarget(event.target)) closeSeat();
      else if (focusId !== null && !typingTarget(event.target)) focusId = null;
      return;
    }
    if (phone || showHelp || PresenceView || event.defaultPrevented || typingTarget(event.target) || !week) return;
    const command = commandFor(event);
    if (!command) return;
    event.preventDefault();
    switch (command.type) {
      case 'hour':
        setHour(hour + command.delta);
        break;
      case 'day': {
        const next = week.days[week.days.indexOf(selectedDate) + command.delta];
        if (next) selectDay(next);
        break;
      }
      case 'week':
        selectWeek(weekIndex + command.delta);
        break;
      case 'seat':
        selectSeat(command.seat);
        break;
      case 'book': {
        const button = seatCard?.querySelector<HTMLButtonElement>('.btn.big');
        if (button && !button.disabled) button.click();
        else showToast('Open a seat and pick hours first (keys 1 to 0 open a seat).');
        break;
      }
      case 'usual':
        if (suggestion) void bookUsual();
        else showToast('No usual seat to book on this day.');
        break;
      case 'now':
        goNow();
        break;
      case 'find':
        if (!phone && weekTab !== 'people') {
          weekTab = 'people';
          void ensurePanel('people').then(() => tick()).then(() => peoplePanel?.focusSearch());
        } else {
          peoplePanel?.focusSearch();
        }
        break;
      case 'share':
        void shareView();
        break;
      case 'help':
        showHelp = true;
        break;
    }
  }

  /* ---------------- lazy panels and badges ---------------- */
  async function ensurePanel(tab: 'people' | 'you' | 'stats'): Promise<void> {
    try {
      if (tab === 'people' && !PeoplePanelView) PeoplePanelView = (await import('./PeoplePanel.svelte')).default as unknown as PanelComponent;
      if (tab === 'you' && !YouPanelView) YouPanelView = (await import('./YouPanel.svelte')).default as unknown as PanelComponent;
      if (tab === 'stats' && !StatsPanelView) StatsPanelView = (await import('./stats/OfficeStats.svelte')).default as unknown as PanelComponent;
    } catch (caught) {
      console.error('panel failed to load', caught);
    }
  }

  let badgesRequested = false;
  async function ensureBadges(): Promise<void> {
    if (badgesRequested) return;
    badgesRequested = true;
    try {
      badges = (await api.badges()).people;
    } catch {
      // The icons are a nicety: without them the list is just names.
      badgesRequested = false;
    }
  }

  $effect(() => {
    const tab = weekTab;
    const open = !phone || weekSheet;
    if (!open || tab === 'week') return;
    void ensurePanel(tab);
    if (tab === 'people') void ensureBadges();
  });

  /* ---------------- desktop: heat cell click ---------------- */
  let mapCard = $state<HTMLElement | null>(null);
  let flash = $state(0);
  function pickFromCard(date: string, h: number): void {
    goTo(date, h);
    if (mapCard) {
      const rect = mapCard.getBoundingClientRect();
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (rect.top < 0 || rect.top > innerHeight * 0.5) {
        mapCard.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      }
    }
    flash += 1;
  }

  let planLabel = $derived(
    `Floor plan of room 310, ${mediumDate(selectedDate)} ${hourLabel(hour)}. Window ${phone ? 'left' : 'top'}, door ${phone ? 'right' : 'bottom'}.`
  );

  /** The one-line key behind the small "?" next to the plan. */
  let keyOpen = $state(false);


  /** Only things about you. Share lives on the seat sheet, calendar and install in You, theme and Help in the page. */
  let menuItems = $derived([
    // Presence is off (2026-12-18: the Pi is not on the office VLAN). To bring it back, restore:
    // { label: 'Detect me in the office', run: () => void import('./PresencePanel.svelte').then((m) => (PresenceView = m.default as unknown as PanelComponent)) },
    ...characterMenuItems // CUSTOM-E4 (16/22): "Edit my character", editor flag only
  ]);

  function dayChipLabel(day: string): string {
    const closed = closedMap.get(day);
    return `${mediumDate(day)}${day === today ? ', today' : ''}${closed ? `, closed: ${closed}` : day < today ? ', past' : ''}`;
  }

  function weekOfText(start: string): string {
    return `Week of ${dayNumber(start)} ${new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${start}T00:00:00Z`))}`;
  }

</script>

<svelte:window onkeydown={onKeydown} bind:innerHeight={viewportH} />

{#snippet awayBar()}
  <DeviceNotice notices={week?.newDevices ?? []} onAnswered={() => void refreshQuiet()} />
  {#if awayBanner && awayUntil !== null}
    <p class="away-bar" role="status">
      <span>{awayBannerText(awayUntil)}</span>
      <button type="button" class="ui-btn primary" disabled={busy} onclick={() => void imHere()}>I'm here</button>
    </p>
  {/if}
{/snippet}

{#snippet seatPanel(compact: boolean)}
  {#if sheetStatus && week && roomState && sheetSeat !== null && dayGrid.length}
    {@const seatNo = sheetSeat}
    {#key `${seatNo}|${selectedDate}|${panelKey}`}
      <SeatPanel
        status={sheetStatus}
        spot={planNow[seatNo - 1]}
        people={week.people}
        room={roomState}
        weekDays={week.days}
        viewerId={session.person.id}
        date={selectedDate}
        dateLabel={mediumDate(selectedDate)}
        today={week.today}
        nowHour={week.nowHour}
        {hour}
        {past}
        {closedLabel}
        {busy}
        {error}
        {compact}
        usualHours={suggestion ? { start: suggestion.startHour, end: suggestion.endHour } : null}
        onHour={setHour}
        onClose={closeSeat}
        onBook={bookSeat}
        onBookRanges={bookRanges}
        onMove={moveSeat}
        onCancel={cancelBooking}
        onAway={markAway}
        onAwayWeek={markAwayDays}
        onUndoAway={undoAway}
        onShare={() => void shareView()}
      />
    {/key}
  {/if}
{/snippet}

{#snippet myDayBlock(compact: boolean)}
  {#if week}
    <MyDay
      info={myInfo}
      date={selectedDate}
      today={week.today}
      nowHour={week.nowHour}
      {compact}
      closed={closedLabel !== null}
      {closedLabel}
      onOpenSeat={(seat) => selectSeat(seat)}
      onFindSeat={findSeat}
    />
  {/if}
{/snippet}

{#snippet youBlock(compact: boolean)}
  {#if YouPanelView}
  <YouPanelView
    {insights}
    today={week?.today ?? session.today}
    nowHour={nowHourLive}
    {isOwner}
    fixedSeat={session.person.fixedSeat}
    {releasedHours}
    {suggestion}
    {repeatDays}
    hasBookings={myWeekBookings.length > 0}
    {busy}
    {compact}
    onUsual={() => {
      closeWeek();
      void bookUsual();
    }}
    onRepeat={() => void bookRepeat()}
    onCalendar={exportCalendar}
    onInstall={net.installPrompt ? () => void installApp() : null}
    name={session.person.name}
    ownColor={myColor}
    autoColor={colorSlot(session.person.name)}
    onColor={(slot: number | null) => void pickColor(slot)}
  />
  <CharacterEntryCard /> <!-- CUSTOM-E4 (17/22): the You tab opens the editor -->
  {/if}
{/snippet}

{#snippet nowChipView()}
  {#if nowChip}
    {#if nowChip.kind === 'static'}
      <span class="now" class:closed={nowChip.text !== 'Now'} title={nowChip.text === 'Closed now' ? `The room is open ${openingHoursText()}, Monday to Friday` : undefined}>{nowChip.text}</span>
    {:else}
      <button type="button" class="now back" onclick={goNow} aria-label={nowChip.text === 'Now' ? 'Back to now' : 'Back to today'}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5A4 4 0 1 1 2 7" /><path d="M2.3 1.8v2.9h2.9" /></svg>{nowChip.text}
      </button>
    {/if}
  {/if}
{/snippet}

{#if !phone}
  <!-- ======================= desktop and tablet ======================= -->
  <div class="r310">
    <header class="bar">
      <div class="brand">
        <h1 class="wm">Room 310</h1>
        <div class="wk-nav">
          <button class="wk-arrow" type="button" aria-label="Previous week" disabled={weekIndex === 0}
            onclick={() => selectWeek(weekIndex - 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
          </button>
          <span class="wk-text" aria-live="polite">{weekOfText(weekStart)}</span>
          <button class="wk-arrow" type="button" aria-label="Next week" disabled={weekIndex === session.weeks.length - 1}
            onclick={() => selectWeek(weekIndex + 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
          </button>
        </div>
      </div>
      {#if net.offline}<span class="off" role="status">Offline · read-only</span>{/if}
      <div class="tools">
        <a class="helplink" href="/help.html">Help</a>
        <ThemeSwitch />
        <AccountMenu name={session.person.name} items={menuItems} onSignOut={() => void signOut()} />
      </div>
    </header>

    {@render awayBar()}

    {#if error && sheetSeat === null}
      <p class="alert-bar" role="alert">
        <span>{error}</span>
        {#if !week}<button type="button" class="retry" onclick={() => void loadWeek(true)}>Try again</button>{/if}
        <button type="button" aria-label="Dismiss error" onclick={() => (error = '')}>×</button>
      </p>
    {/if}

    <main class="layout">
      <div class="col-main">
        <section class="card map-card" class:flash={flash > 0} aria-label="Floor plan" aria-busy={loading ? 'true' : undefined} bind:this={mapCard}>
          {#key flash}<span class="flash-ring" aria-hidden="true"></span>{/key}
          {#if loading}<span class="prog" aria-hidden="true"></span>{/if}
          <div class="ctx">
            <div class="days" role="group" aria-label="Day">
              {#each shownDays as day}
                <button
                  type="button"
                  class="day"
                  class:is-today={day === today}
                  class:is-past={!closedMap.has(day) && day < today}
                  class:is-closed={closedMap.has(day)}
                  aria-pressed={day === markedDate}
                  aria-label={dayChipLabel(day)}
                  title={closedMap.get(day)}
                  onclick={() => selectDay(day)}
                >
                  <small>{weekdayShort(day)}</small><b>{dayNumber(day)}</b>
                </button>
              {/each}
            </div>
            <div class="hour">
              <input
                type="range"
                min={PLAN_FIRST_HOUR}
                max={PLAN_LAST_HOUR}
                step="1"
                value={hour}
                aria-label="Hour"
                aria-valuetext={`${hourLabel(hour)} to ${hourLabel(hour + 1)}, ${headCount} in`}
                oninput={(event) => setHour(Number((event.currentTarget as HTMLInputElement).value))}
              />
              <output>
                <span class="t">{hourLabel(hour)}–{hourLabel(hour + 1)}</span>
                {@render nowChipView()}
              </output>
            </div>
          </div>

          {#if SHOW_ROOM_3D}
            <div class="view-toggle" role="group" aria-label="View">
              <button type="button" aria-pressed={showRoom} onclick={() => selectViewMode('room')}>Room</button>
              <button type="button" aria-pressed={!showRoom} onclick={() => selectViewMode('plan')}>Plan</button>
            </div>
          {/if}

          {#if week}
            {#if showRoom && roomComponent}
              {@const RoomViewComponent = roomComponent}
              <RoomViewComponent
                {week}
                date={selectedDate}
                {hour}
                seatStates={seatViews}
                selectedSeat={sheetSeat}
                {past}
                onSelectSeat={(number) => selectSeat(number)}
                onUnavailable={() => {
                  roomFailed = true;
                  roomComponent = null;
                }}
              />
            {:else}
              <div class="map" class:stale={switching} class:is-closed={closedLabel !== null} bind:clientWidth={mapWidth}>
                {#if mapWidth > 0}
                  <FloorPlan
                    mode="wide"
                    scale={mapWidth / WIDE_VB}
                    seats={planNow}
                    selected={sheetSeat}
                    label={planLabel}
                    {seatLabel}
                    onSelect={(number) => selectSeat(number)}
                    {daylight} {hour} date={selectedDate}
                    {live}
                    usualSeat={suggestion?.seat ?? null}
                    {focusName}
                    {celebrate}
                    {colors}
                  />
                {:else}
                  <div class="skel wide" aria-hidden="true"></div>
                {/if}
                {#if closedLabel !== null}<p class="closed-pill" role="status">Closed · {closedLabel}</p>{/if}
              </div>
            {/if}
          {:else if loading}
            <div class="skel wide" role="status" aria-label="Loading the room…"></div>
          {:else}
            <div class="placeholder">Could not load this week.</div>
          {/if}
          <div class="note-row">
            <p class="pnote" aria-live="polite">{presenceNote}</p>
            <span class="key-wrap">
              <button
                type="button"
                class="keybtn"
                aria-label="What the seat colours mean"
                aria-expanded={keyOpen}
                onclick={() => (keyOpen = !keyOpen)}
                onmouseenter={() => (keyOpen = true)}
                onmouseleave={() => (keyOpen = false)}
                onfocus={() => (keyOpen = true)}
                onblur={() => (keyOpen = false)}>?</button
              >
              {#if keyOpen}<span class="keytip" role="tooltip">White: free · Grey: taken, with the name · Dashed: away (the owner is out) · {yoursWord}: yours</span>{/if}
            </span>
          </div>
        </section>

      </div>

      <div class="side">
        <section class="card seat-card" aria-live="polite" aria-label="Selected seat" bind:this={seatCard}>
          {#if sheetSeat !== null && sheetStatus}
            {@render seatPanel(false)}
          {:else}
            <div class="idle">
              <h2 class="side-title">{closedLabel !== null ? `Closed · ${closedLabel}` : past ? 'Past day' : 'Pick a seat'}</h2>
              <p class="lead">
                {closedLabel !== null
                  ? 'The office is closed. Nothing can be booked or changed.'
                  : past
                    ? 'Read-only. Select a seat to see its hours.'
                    : 'Select a seat, then drag across its hours to book.'}
              </p>
              {#if !locked && (suggestion || repeatDays > 0)}
                <div class="quick">
                  {#if suggestion}
                    <button type="button" class="ui-btn act primary usual" disabled={busy} onclick={() => void bookUsual()}>
                      <span class="l">{suggestion.moved ? 'Book a seat like your usual' : 'Book your usual'}</span>
                      <span class="s">Seat {suggestion.seat} · {rangeLabel([suggestion.startHour, suggestion.endHour])}{suggestion.moved ? ` (seat ${suggestion.usualSeat} is taken)` : ''}</span>
                    </button>
                  {/if}
                  {#if repeatDays > 0}
                    <button type="button" class="ui-btn act repeat" disabled={busy} onclick={() => void bookRepeat()}>
                      <span class="l">Same as last week</span>
                      <span class="s">{repeatDays} {repeatDays === 1 ? 'day' : 'days'} this week, same seats and hours</span>
                    </button>
                  {/if}
                </div>
              {/if}
              {#if !locked && !suggestion && repeatDays === 0}
                <div class="freenow">
                  <p class="fcap">{freeNow.length === 0 ? `No free seats at ${hourLabel(hour)}` : `Free at ${hourLabel(hour)}`}</p>
                  <div class="seat-chips">
                    {#each freeNow as seat}
                      <button type="button" class="seat-chip" aria-label={`Open seat ${seat}`} onclick={() => selectSeat(seat)}>{seat}</button>
                    {/each}
                  </div>
                </div>
              {/if}
              <div class="myday-card idle-day">{@render myDayBlock(false)}</div>
            </div>
          {/if}
        </section>

        <section class="card info-card" aria-label="Week, people and you">
          <div class="tabs four" role="tablist" aria-label="Week, people, you and stats">
            {#each [['week', 'Week'], ['people', 'People'], ['you', 'You'], ['stats', 'Stats']] as [id, label]}
              <button type="button" role="tab" id={`dt-${id}`} aria-selected={weekTab === id} aria-controls="dt-panel" onclick={() => (weekTab = id as typeof weekTab)}>{label}</button>
            {/each}
          </div>
          <div class="info-body" id="dt-panel" role="tabpanel" aria-labelledby={`dt-${weekTab}`}>
            {#if weekTab === 'people'}
              <div class="people-card">
                {#if week && PeoplePanelView}
                  <PeoplePanelView
                    bind:this={peoplePanel}
                    {week}
                    date={selectedDate}
                    {hour}
                    viewerId={session.person.id}
                    {focusId}
                    {badges}
                    title={false}
                    onFocus={(id: string | null) => (focusId = id)}
                    onGo={pickFromCard}
                  />
                {:else}
                  <div class="panel-wait" aria-busy="true"></div>
                {/if}
              </div>
            {:else if weekTab === 'you'}
              <div class="you-card">{#if YouPanelView}{@render youBlock(false)}{:else}<div class="panel-wait" aria-busy="true"></div>{/if}</div>
            {:else if weekTab === 'stats'}
              {#if StatsPanelView}<StatsPanelView {today} onOpenYou={() => (weekTab = 'you')} />{:else}<div class="panel-wait" aria-busy="true"></div>{/if}
            {:else}
              <div class="heat-card">
                <p class="lead">People in each hour. Select a cell to show it on the map.</p>
                {#if week}
                  <WeekHeat
                    days={week.days}
                    {heat}
                    {today}
                    nowHour={nowMark}
                    day={selectedDate}
                    {hour}
                    variant="card"
                    closed={closedMap}
                    who={whoFor}
                    onPick={pickFromCard}
                  />
                {/if}
              </div>
            {/if}
          </div>
        </section>
      </div>
    </main>

    <footer class="foot">
      <span>Room 310 · {openingHoursText()}, Monday to Friday · Rome time</span>
      <button type="button" class="kbhint" onclick={() => (showHelp = true)}>Keyboard shortcuts <kbd>?</kbd></button>
      <a href="/admin">Admin</a>
      <VersionStamp />
    </footer>
  </div>
{:else}
  <!-- ======================= phone: header / map / hour dock ======================= -->
  <div class="app" bind:this={appEl}>
    <header class="top">
      <span class="wm" class:visually-hidden={phoneToggle}>Room 310</span>
      {#if phoneToggle}
        <div class="view-toggle phone" role="group" aria-label="View">
          <button type="button" aria-pressed={showRoom} onclick={() => selectViewMode('room')}><span class="seg">Room</span></button>
          <button type="button" aria-pressed={!showRoom} onclick={() => selectViewMode('plan')}><span class="seg">Plan</span></button>
        </div>
      {/if}
      {#if nowChip?.kind === 'button'}
        <button
          class="when can"
          type="button"
          aria-label={`Showing ${mediumDate(selectedDate)} ${hourLabel(hour)}. Back to ${nowChip.text.toLowerCase()}`}
          onclick={() => {
            goNow();
            showPop(nowOpen ? `Now · ${hourLabel(nowSlot())}` : 'Today');
          }}
        >
          <span class="when-t">{weekdayShort(selectedDate)} {dayNumber(selectedDate)} · {hourLabel(hour)}</span>
          <span class="now back"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5A4 4 0 1 1 2 7" /><path d="M2.3 1.8v2.9h2.9" /></svg>{nowChip.text}</span>
        </button>
      {:else}
        <div class="when" aria-label={`Showing ${mediumDate(selectedDate)} ${hourLabel(hour)}`}>
          <span class="when-t">{weekdayShort(selectedDate)} {dayNumber(selectedDate)} · {hourLabel(hour)}</span>
          {#if net.offline}<span class="now closed" role="status">Offline</span>{:else if nowChip}<span class="now" class:closed={nowChip.text !== 'Now'} title={nowChip.text === 'Closed now' ? `The room is open ${openingHoursText()}, Monday to Friday` : undefined}>{nowChip.text}</span>{/if}
        </div>
      {/if}
      <AccountMenu name={session.person.name} showName={false} items={menuItems} onSignOut={() => void signOut()} />
    </header>

    <div class="phone-notes">
      {@render awayBar()}
      {#if error && sheetSeat === null}
        <p class="alert-bar phone-alert" role="alert">
          <span>{error}</span>
          {#if !week}<button type="button" class="retry" onclick={() => void loadWeek(true)}>Try again</button>{/if}
          <button type="button" aria-label="Dismiss error" onclick={() => (error = '')}>×</button>
        </p>
      {/if}
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <main
      class="stage"
      class:stale={switching}
      class:room-on={phoneRoomOn && roomReady}
      aria-label="Floor plan"
      aria-busy={loading ? 'true' : undefined}
      bind:this={stageEl}
      bind:clientWidth={stageW}
      bind:clientHeight={stageH}
      onpointerdown={stageDown}
      onpointerup={stageUp}
      onpointercancel={() => (swipe = null)}
      onclickcapture={stageClickCapture}
    >
      <div class="pmap" class:is-closed={closedLabel !== null}>
        <div class="map-in" bind:this={mapInEl} style:transform={mapShift ? `translateY(${-mapShift}px)` : undefined}>
          {#if week && phoneScale > 0 && !(phoneRoomOn && roomReady)}
            <FloorPlan
              mode="phone"
              scale={phoneScale}
              seats={planNow}
              selected={sheetSeat}
              label={planLabel}
              {seatLabel}
              onSelect={(number) => selectSeat(number)}
              {daylight} {hour} date={selectedDate}
              {live}
              usualSeat={suggestion?.seat ?? null}
              {focusName}
              {celebrate}
              {colors}
            />
          {:else if loading}
            <div class="skel phone" role="status" aria-label="Loading the room…"></div>
          {:else}
            <div class="placeholder">Could not load this week.</div>
          {/if}
        </div>
      </div>
      {#if phoneRoomOn && week && roomComponent}
        {@const RoomViewComponent = roomComponent}
        <div class="room-slot" class:ready={roomReady} style:bottom={roomInset > 0 ? `${roomInset}px` : undefined}>
          <RoomViewComponent
            {week}
            date={selectedDate}
            {hour}
            seatStates={seatViews}
            selectedSeat={sheetSeat}
            {past}
            phone
            onSelectSeat={(number) => selectSeat(number)}
            onEmptyTap={() => {
              if (sheetSeat !== null) closeSeat();
            }}
            onReady={() => (roomReady = true)}
            onUnavailable={() => {
              roomFailed = true;
              roomComponent = null;
              roomReady = false;
            }}
          />
        </div>
      {/if}
      {#if closedLabel !== null}<p class="closed-pill phone" role="status">Closed · {closedLabel}</p>{/if}
      {#if focusName}
        <button type="button" class="fpill" onclick={() => (focusId = null)} aria-label={`Showing ${focusName} on the map. Clear`}>
          {focusName}<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 5l8 8M13 5l-8 8" /></svg>
        </button>
      {/if}
      <div class="corner">
        <a class="help-q" href="/help.html" aria-label="Help and tour" title="Help"><span aria-hidden="true">?</span></a>
        <ThemeSwitch />
      </div>
      <div class="pop" class:on={pop !== ''} aria-hidden="true">{pop}</div>
    </main>

    <nav class="dock" class:under={sheetSeat !== null && sheetStatus !== null} aria-label="Day and hour">
      {#if tall}
        <div class="cap" aria-hidden="true">
          <span><b>{weekdayShort(selectedDate)} {dayNumber(selectedDate)}</b> · seats taken at each hour</span>
          <span>{#if !week}Loading…{:else if presenceNote}{headCount === 0 ? 'Nobody in · all yours' : 'Full house'}{:else}<b>{headCount}</b> of 10 seats at {hourLabel(hour)}{/if}</span>
        </div>
      {/if}
      <div class="hs-wrap" style:--hs-h={tall ? '44px' : roomy ? '40px' : '36px'}>
        <HourStrip
          counts={week ? dayCounts : []}
          {hour}
          nowHour={selectedDate === today ? nowMark : null}
          dayLabel={mediumDate(selectedDate)}
          closed={closedLabel}
          {past}
          onHour={(h) => phoneGo(selectedDate, h, false)}
        />
      </div>
      <DayBar
        weeks={session.weeks}
        index={weekIndex}
        selected={markedDate}
        {today}
        closed={closedMap}
        onDay={(day) => phoneGo(day, hour)}
        onWeek={(delta) => selectWeek(weekIndex + delta)}
        onOpenWeek={openWeek}
      />
    </nav>

    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="scrim" class:on={weekSheet} onclick={closeWeek}></div>

    <section
      class="sheet seat-sheet"
      class:open={sheetSeat !== null && sheetStatus !== null}
      aria-label="Selected seat"
      bind:this={sheetEl}
    >
      <div class="grab" aria-hidden="true"></div>
      {@render seatPanel(true)}
    </section>

    <div class="sheet week-sheet" class:open={weekSheet} role="dialog" aria-modal="true" aria-labelledby="ws-t">
      <div class="grab" aria-hidden="true"></div>
      {#if weekSheet && week}
        <div class="ws-head">
          <button class="wk-arrow" type="button" aria-label="Previous week" disabled={weekIndex === 0} class:gone={weekTab === 'you' || weekTab === 'stats'} inert={weekTab === 'you' || weekTab === 'stats'}
            onclick={() => selectWeek(weekIndex - 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
          </button>
          <h2 id="ws-t">{weekTab === 'you' ? 'You' : weekTab === 'stats' ? 'Stats' : weekOfText(weekStart)}</h2>
          <button class="wk-arrow" type="button" aria-label="Next week" disabled={weekIndex === session.weeks.length - 1} class:gone={weekTab === 'you' || weekTab === 'stats'} inert={weekTab === 'you' || weekTab === 'stats'}
            onclick={() => selectWeek(weekIndex + 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
          </button>
          <button class="x" type="button" aria-label="Close" onclick={closeWeek}>
            <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg>
          </button>
        </div>
        <div class="tabs four" role="tablist" aria-label="Week sheet">
          {#each [['week', 'Week'], ['people', 'People'], ['you', 'You'], ['stats', 'Stats']] as [id, label]}
            <button type="button" role="tab" id={`wt-${id}`} aria-selected={weekTab === id} aria-controls="wt-panel" onclick={() => (weekTab = id as typeof weekTab)}>{label}</button>
          {/each}
        </div>
        {#if weekTab === 'people'}
          <div class="ws-scroll" id="wt-panel" role="tabpanel" aria-labelledby="wt-people">
            {#if PeoplePanelView}
              <PeoplePanelView
                {week}
                date={selectedDate}
                {hour}
                viewerId={session.person.id}
                {focusId}
                {badges}
                compact
                onFocus={(id: string | null) => (focusId = id)}
                onGo={pickFromSheet}
              />
            {:else}
              <div class="panel-wait" aria-busy="true"></div>
            {/if}
          </div>
        {:else if weekTab === 'you'}
          <div class="ws-scroll" id="wt-panel" role="tabpanel" aria-labelledby="wt-you">
            {@render youBlock(true)}
          </div>
        {:else if weekTab === 'stats'}
          <div class="ws-scroll" id="wt-panel" role="tabpanel" aria-labelledby="wt-stats">
            {#if StatsPanelView}<StatsPanelView {today} onOpenYou={() => (weekTab = 'you')} />{:else}<div class="panel-wait" aria-busy="true"></div>{/if}
          </div>
        {:else}
        <div class="ws-lead" aria-live="polite" id="wt-panel" role="tabpanel" aria-labelledby="wt-week">
          {#if previewCell}
            {@const cell = previewCell}
            <p>
              <b>{dayHourText(cell.date, cell.hour)}</b> ·
              {#if previewClosed !== null}
                closed: {previewClosed}
              {:else if previewWho.length}
                {previewWho.length} in: {#each previewWho as person, i}<span class:you={person.me}>{person.me ? 'You' : person.name}</span>{i < previewWho.length - 1 ? ', ' : ''}{/each}
              {:else}nobody in{/if}
            </p>
            <button type="button" class="ui-btn primary show" onclick={() => pickFromSheet(cell.date, cell.hour)}>Show on map</button>
          {:else}
            <p>People in each hour. Tap a cell to see who.</p>
          {/if}
        </div>
        <WeekHeat
          days={week.days}
          {heat}
          {today}
          nowHour={nowMark}
          day={selectedDate}
          {hour}
          variant="sheet"
          closed={closedMap}
          who={whoFor}
          onPick={pickFromSheet}
          onPreview={(cell) => (previewCell = cell)}
        />
        <div class="ws-myday">{@render myDayBlock(true)}</div>
        {/if}
      {/if}
    </div>
  </div>
{/if}

{#if IntroView}
  <IntroView {phone} seat={session.person.fixedSeat} onClose={() => { IntroView = null; introGone = true; }} />
{/if}

{#if showHelp}
  <ShortcutHelp onClose={() => (showHelp = false)} />
{/if}

{#if PresenceView}
  <PresenceView onClose={() => (PresenceView = null)} />
{/if}

<CharacterEditorHost name={session.person.name} /> <!-- CUSTOM-E4 (18/22): lazy editor, editor flag only -->

{#if toast}
  {#key toast.id}
    <Toast
      text={toast.text}
      undoable={Boolean(toast.undo)}
      {phone}
      onUndo={() => void runUndo()}
      onDismiss={() => (toast = null)}
    />
  {/key}
{/if}

<style>
  /* ---------- shared ---------- */
  .wm {
    margin: 0;
    font: 700 22px/28px var(--font-serif);
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  .wk-arrow {
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 10px;
    background: none;
    color: var(--ink);
    display: grid;
    place-items: center;
    cursor: pointer;
    padding: 0;
  }
  .wk-arrow:hover:not(:disabled) {
    background: var(--surface-2);
  }
  /* The You and Stats tabs are not about one week: the arrows keep their place (the title stays centred) but vanish. */
  .wk-arrow.gone {
    visibility: hidden;
  }
  .wk-arrow:disabled {
    color: var(--line-strong);
    opacity: 0.5;
    cursor: default;
  }
  .wk-arrow svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .now {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px 7px;
    border-radius: 999px;
    border: 0;
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    font: 700 12px/14px var(--font-sans);
  }
  .now.back {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--accent);
    cursor: pointer;
  }
  .now.closed {
    background: var(--surface-2);
    color: var(--muted);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .now svg {
    width: 11px;
    height: 11px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .day {
    position: relative;
    border: 1px solid var(--line);
    background: var(--surface-2);
    border-radius: 10px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 0;
    color: var(--ink);
  }
  .day small {
    font-size: 12px;
    line-height: 14px;
    color: var(--muted);
    font-weight: 500;
  }
  .day b {
    font: 700 17px/19px var(--font-serif);
  }
  .day:hover {
    border-color: var(--line-strong);
  }
  .day[aria-pressed='true'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .day[aria-pressed='true'] small {
    color: var(--on-accent);
  }
  .day.is-today::after {
    content: '';
    position: absolute;
    top: 6px;
    right: 6px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }
  .day.is-past,
  .day.is-closed {
    background-color: var(--surface);
    background-image: repeating-linear-gradient(135deg, var(--past-stripe) 0 3px, transparent 3px 7px);
    color: var(--muted);
  }
  .day.is-past b,
  .day.is-closed b {
    font-weight: 600;
  }
  .day.is-closed {
    border-style: dashed;
    border-color: var(--line-strong);
  }
  .day.is-past[aria-pressed='true'],
  .day.is-closed[aria-pressed='true'] {
    background-color: var(--surface-2);
    border-color: var(--ink);
    border-style: solid;
    border-width: 2px;
    color: var(--ink);
  }
  .day.is-past[aria-pressed='true'] small,
  .day.is-closed[aria-pressed='true'] small {
    color: var(--muted);
  }
  .closed-pill {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    margin: 0;
    padding: 8px 18px;
    border-radius: 999px;
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--line-strong);
    font: 700 16px/22px var(--font-serif);
    white-space: nowrap;
    z-index: 3;
    pointer-events: none;
  }
  .closed-pill.phone {
    /* Sits on the top desks, between the two seat columns, so no seat is covered. */
    top: 16%;
    left: calc(50% - 22px);
    width: 90px;
    transform: translateX(-50%);
    padding: 8px 6px;
    border-radius: 18px;
    font-size: 13.5px;
    line-height: 18px;
    text-align: center;
    white-space: normal;
  }
  .map.is-closed :global(svg.plan .ptile),
  .pmap.is-closed :global(svg.plan .ptile) {
    opacity: 0.4;
    pointer-events: none;
  }
  .panel-wait {
    min-height: 220px;
  }
  .note-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
    padding-top: 10px;
  }
  .note-row .pnote {
    flex: 1;
    margin: 0;
  }
  /* the button is a 44 px hit area, the circle stays 24 px: the negative margin keeps the layout size */
  .key-wrap {
    position: relative;
    flex: none;
    margin: -10px;
  }
  .keybtn {
    position: relative;
    width: 44px;
    height: 44px;
    border: 0;
    background: none;
    color: var(--muted);
    font: 700 13px/1 var(--font-sans);
    cursor: help;
    padding: 0;
    isolation: isolate;
  }
  .keybtn::before {
    content: '';
    position: absolute;
    inset: 10px;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
    background: var(--surface);
    z-index: -1;
  }
  .keybtn:hover,
  .keybtn[aria-expanded='true'] {
    color: var(--ink);
  }
  .keybtn:hover::before,
  .keybtn[aria-expanded='true']::before {
    border-color: var(--ink);
  }
  .keytip {
    position: absolute;
    right: 10px;
    bottom: calc(100% - 2px);
    width: max-content;
    max-width: min(520px, 80vw);
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--card-edge);
    font-size: 13px;
    line-height: 18px;
    z-index: 20;
  }
  .placeholder {
    display: grid;
    place-items: center;
    min-height: 240px;
    color: var(--muted);
    font-size: 14px;
  }
  .alert-bar {
    max-width: calc(var(--main-max) - 48px);
    margin: 0 auto 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 6px 6px 14px;
    border-radius: 12px;
    background: var(--danger-soft);
    color: var(--danger);
    font-size: 14px;
    font-weight: 600;
  }
  .alert-bar span {
    flex: 1;
  }
  /* an owner who is marked away today: said plainly, cleared with one tap */
  .away-bar {
    margin: 0 24px 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 6px 6px 14px;
    border-radius: 12px;
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    font-size: 14px;
    font-weight: 600;
    line-height: 18px;
  }
  .away-bar span {
    flex: 1;
    min-width: 0;
    text-wrap: balance;
  }
  .away-bar .ui-btn {
    flex: none;
    min-width: 80px;
  }
  .alert-bar .retry {
    width: auto;
    padding: 0 12px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 700;
    text-decoration: underline;
  }
  .alert-bar button {
    min-width: 44px;
    height: 44px;
    border: 0;
    background: none;
    color: inherit;
    font-size: 22px;
    cursor: pointer;
  }
  /* ---------- desktop ---------- */
  .r310 {
    /*
     * The plan keeps the real room's proportions (624 x 474 units, aspect 1.316) and fills the map column.
     * The page is one screen high, so the page width is capped by the plan height that fits the viewport
     * (everything around the plan is about 268 px; the page never goes below the 800 px design height):
     * a taller screen widens the page up to 1800 px, a wider one gets side margins, not empty bands.
     * 62 is the map column share and 72 = 2 x 24 px page padding + 24 px gap.
     */
    --plan-h: calc(max(100vh, 800px) - 268px);
    --plan-h: calc(max(100dvh, 800px) - 268px);
    --main-max: min(1800px, max(1440px, calc((var(--plan-h) * 1.3165 + 48px) / 0.62 + 72px)));
    min-height: 100vh;
    min-height: 100dvh;
    background: var(--page);
    font-size: 15px;
    line-height: 1.45;
    font-variant-numeric: tabular-nums;
  }
  .bar {
    max-width: var(--main-max);
    margin: 0 auto;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 24px 10px;
  }
  .brand {
    display: flex;
    /* app.css has a global column .brand for Join and Admin */
    flex-direction: row;
    justify-content: flex-start;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }
  .wk-nav {
    display: flex;
    align-items: center;
    gap: 0;
    min-width: 0;
  }
  .wk-nav .wk-arrow {
    width: 44px;
    height: 44px;
  }
  .wk-text {
    font-size: 13px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
  }
  .helplink {
    display: grid;
    place-items: center;
    min-height: 44px;
    padding: 0 12px;
    border-radius: 999px;
    color: var(--muted);
    font: 600 14px/20px var(--font-sans);
    text-decoration: none;
  }
  .helplink:hover {
    color: var(--ink);
    background: var(--surface-2);
  }
  .layout {
    max-width: var(--main-max);
    margin: 0 auto;
    padding: 0 24px 10px;
    display: grid;
    gap: 24px;
    grid-template-columns: minmax(0, 62fr) minmax(360px, 38fr);
    align-items: stretch;
  }
  .col-main,
  .side {
    display: grid;
    gap: 20px;
    min-width: 0;
  }
  .card {
    background: var(--surface);
    border-radius: 18px;
    box-shadow: var(--shadow-card), inset 0 0 0 1px var(--card-edge);
    position: relative;
  }
  .map-card {
    padding: 20px 24px 14px;
    display: flex;
    flex-direction: column;
  }
  .col-main {
    grid-template-rows: minmax(0, 1fr);
  }
  .flash-ring {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
  }
  .map-card.flash .flash-ring {
    animation: flash 0.8s ease-out;
  }
  @keyframes flash {
    0% {
      box-shadow: 0 0 0 3px var(--accent);
    }
    100% {
      box-shadow: 0 0 0 3px transparent;
    }
  }
  .ctx {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 16px;
    align-items: center;
    margin-bottom: 14px;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(5, 56px);
    gap: 4px;
  }
  .days .day {
    height: 48px;
  }
  .hour {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
  }
  .hour input {
    width: 100%;
    margin: 0;
    height: 44px;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .hour output {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 15px;
    font-weight: 650;
    white-space: nowrap;
  }
  .hour output .now {
    min-height: 0;
  }
  /* the pill stays small (32 px), the button is a 44 px hit area */
  .hour output .now.back {
    position: relative;
    isolation: isolate;
    min-height: 44px;
    min-width: 44px;
    padding: 0 12px;
    background: transparent;
    box-shadow: none;
  }
  .hour output .now.back::before {
    content: '';
    position: absolute;
    inset: 6px 0;
    border-radius: 999px;
    box-shadow: inset 0 0 0 1.5px var(--accent);
    z-index: -1;
  }
  .map {
    position: relative;
    display: flex;
    justify-content: center;
  }
  .view-toggle {
    display: inline-flex;
    gap: 4px;
    margin-bottom: 10px;
  }
  .view-toggle button {
    min-height: 44px;
    padding: 0 16px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--surface);
    cursor: pointer;
  }
  .view-toggle button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--on-accent);
  }
  .seat-card {
    padding: 18px 20px 20px;
    /* the idle state and every seat have the same height, so the card below never moves */
    height: 372px;
    overflow: hidden;
  }
  .idle {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .idle .lead {
    margin-bottom: 0;
  }
  .quick {
    margin-top: 12px;
    display: grid;
    gap: 8px;
  }
  .freenow {
    margin-top: 14px;
  }
  .fcap {
    margin: 0 0 8px;
    font: 600 12px/14px var(--font-sans);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .seat-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .seat-chip {
    width: 44px;
    height: 44px;
    border: 2px solid var(--s-free-line);
    border-radius: var(--r-md);
    background: var(--s-free);
    color: var(--s-free-num);
    font: 700 18px/1 var(--font-serif);
    cursor: pointer;
    transition:
      transform var(--dur-press) var(--ease-standard),
      box-shadow var(--dur-color) var(--ease-standard);
  }
  .seat-chip:hover {
    box-shadow: var(--shadow-seat-hover);
    transform: translateY(-1px);
  }
  .seat-chip:active {
    transform: scale(0.97);
  }
  .idle-day {
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .info-card {
    padding: 12px 20px 20px;
  }
  .info-card .tabs {
    margin: 0 0 14px;
  }
  .tabs.four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .info-body {
    min-width: 0;
  }
  /* wide screens: the page is one screen high, the tab body scrolls inside its card when it must */
  @media (min-width: 960px) {
    .side {
      grid-template-rows: auto minmax(0, 1fr);
    }
    .info-card {
      display: flex;
      flex-direction: column;
      max-height: max(300px, calc(100dvh - 68px - 344px - 20px - 60px));
    }
    .info-body {
      flex: 1;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-gutter: stable;
    }
  }
  .prog {
    position: absolute;
    left: 18px;
    right: 18px;
    top: 0;
    height: 3px;
    border-radius: 0 0 3px 3px;
    overflow: hidden;
    background: var(--accent-soft);
    pointer-events: none;
  }
  .prog::after {
    content: '';
    position: absolute;
    inset: 0;
    width: 40%;
    border-radius: inherit;
    background: var(--accent);
    animation: prog 1.1s var(--ease-standard) infinite;
  }
  @keyframes prog {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(250%);
    }
  }
  .map {
    transition: opacity var(--dur-color) var(--ease-standard);
  }
  .map.stale {
    opacity: 0.55;
    pointer-events: none;
  }
  .side-title {
    margin: 0;
    font: 700 19px/24px var(--font-serif);
    letter-spacing: 0;
  }
  .lead {
    margin: 2px 0 12px;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
  }
  .foot {
    max-width: var(--main-max);
    margin: 0 auto;
    padding: 0 24px 6px;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .foot span {
    margin-right: auto;
  }
  .foot a {
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    min-width: 44px;
    padding: 0 8px;
  }
  .foot a:hover {
    color: var(--ink);
  }
  @media (max-width: 959px) {
    .foot a {
      min-height: 44px;
    }
    /* tablets are touch devices: 44 px targets in the header */
    .wk-nav .wk-arrow {
      width: 44px;
      height: 44px;
    }
    .layout {
      grid-template-columns: minmax(0, 1fr);
      max-width: 776px;
    }
    .col-main,
    .side {
      display: contents;
    }
    .map-card {
      order: 1;
    }
    .seat-card {
      order: 2;
    }
    .info-card {
      order: 3;
    }
  }
  @media (max-width: 760px) {
    .ctx {
      grid-template-columns: 1fr;
    }
    .days {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
    .wk-text {
      display: none;
    }
  }

  /* ---------- phone ---------- */
  .app {
    position: relative;
    height: 100vh;
    height: 100dvh;
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    overflow: hidden;
    background: var(--page);
    font-size: 15px;
    line-height: 1.45;
    font-variant-numeric: tabular-nums;
  }
  :global(html:has(.app)),
  :global(body:has(.app)) {
    height: 100%;
    overflow: hidden;
    overscroll-behavior: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 4px;
    box-sizing: content-box;
    height: 44px;
    /* notch and rounded corners: the header keeps clear of the sensor strip and, turned sideways, of the notch */
    padding: calc(4px + env(safe-area-inset-top)) max(6px, env(safe-area-inset-right)) 4px max(14px, env(safe-area-inset-left));
  }
  .top .wm {
    font-size: 17px;
    line-height: 24px;
  }
  .when {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 6px;
    border: 0;
    background: none;
    padding: 0 4px;
    border-radius: 10px;
    cursor: default;
    text-align: left;
    color: var(--ink);
  }
  .when.can {
    cursor: pointer;
  }
  div.when {
    cursor: default;
  }
  .stage.stale .pmap,
  .stage.stale .room-slot.ready {
    opacity: 0.55;
    pointer-events: none;
  }
  /* The phone 3D room fills the stage; it fades in over the plan once its first frame is drawn. */
  .room-slot {
    position: absolute;
    inset: 0 0 0 0;
    z-index: 1;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--dur-tabs) var(--ease-standard);
  }
  .room-slot.ready {
    opacity: 1;
    pointer-events: auto;
  }
  .stage.room-on .closed-pill.phone {
    top: 12px;
    left: 50%;
    width: auto;
    padding: 6px 14px;
    border-radius: 999px;
    white-space: nowrap;
    z-index: 4;
  }
  .view-toggle.phone {
    flex: none;
    gap: 0;
    margin: 0;
    padding: 0;
    height: 44px;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .view-toggle.phone button {
    min-height: 44px;
    padding: 0 3px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink);
  }
  .view-toggle.phone button[aria-pressed='true'] {
    background: transparent;
    color: var(--on-accent);
  }
  .view-toggle.phone .seg {
    display: block;
    padding: 0 11px;
    border-radius: 999px;
    font: 700 13px/34px var(--font-sans);
  }
  .view-toggle.phone button[aria-pressed='true'] .seg {
    background: var(--accent);
  }
  .pmap {
    transition: opacity var(--dur-color) var(--ease-standard);
  }
  .when-t {
    font-size: 15px;
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .when .now {
    flex: none;
  }
  .phone-alert {
    margin: 0 10px 6px;
  }
  .phone-notes {
    grid-row: 2;
    min-width: 0;
  }
  .phone-notes .away-bar {
    margin: 0 10px 6px;
  }
  .stage {
    position: relative;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    grid-row: 3;
  }
  .pmap {
    position: absolute;
    inset: 0 2px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .map-in {
    transition: transform var(--dur-sheet) var(--ease-sheet-in);
  }
  /* quiet controls in the empty top corner of the room: Help and the light / auto / dark switch */
  .corner {
    position: absolute;
    top: 4px;
    right: 6px;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .help-q {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    color: var(--muted);
    text-decoration: none;
  }
  .help-q span {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
    font: 700 15px/1 var(--font-sans);
  }
  .help-q:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: -4px;
    border-radius: 50%;
  }
  .pop {
    position: absolute;
    left: 50%;
    top: 10px;
    transform: translate(-50%, -6px);
    padding: 6px 14px;
    border-radius: 999px;
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow-pop);
    font: 700 15px/20px var(--font-sans);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--dur-tabs) var(--ease-standard), transform var(--dur-tabs) var(--ease-standard);
    white-space: nowrap;
    z-index: 3;
  }
  .pop.on {
    opacity: 1;
    transform: translate(-50%, 0);
  }
  .dock {
    grid-row: 4;
    position: relative;
    z-index: 2;
    background: var(--surface);
    border-radius: 20px 20px 0 0;
    box-shadow: var(--shadow-dock);
    padding: 8px max(12px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  }
  .dock.under {
    /* the seat sheet covers the dock; keep its top edge from peeking out */
    visibility: hidden;
  }
  .cap {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin: 0 2px 6px;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }
  .cap b {
    color: var(--ink);
    font-weight: 700;
  }
  .scrim {
    position: absolute;
    inset: 0;
    z-index: 5;
    background: var(--scrim);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--dur-tabs) var(--ease-standard);
  }
  .scrim.on {
    opacity: 1;
    pointer-events: auto;
  }
  .sheet {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 6;
    max-height: calc(100% - 52px - env(safe-area-inset-top));
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--surface);
    border-radius: 20px 20px 0 0;
    box-shadow: var(--shadow-pop), inset 0 1px 0 var(--card-edge);
    transform: translateY(105%);
    visibility: hidden;
    transition: transform var(--dur-sheet) var(--ease-sheet-in), visibility 0s var(--dur-sheet);
    padding: 6px max(14px, env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
  }
  .sheet.open {
    transform: none;
    visibility: visible;
    transition: transform var(--dur-sheet) var(--ease-sheet-in);
  }
  .grab {
    width: 36px;
    height: 4px;
    border-radius: 2px;
    background: var(--line-strong);
    opacity: 0.55;
    margin: 0 auto 6px;
  }
  .week-sheet {
    top: calc(10px + env(safe-area-inset-top));
    max-height: none;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding-bottom: calc(10px + env(safe-area-inset-bottom));
  }
  .ws-head {
    display: flex;
    align-items: center;
    gap: 2px;
    margin: 0 -8px 0 -10px;
  }
  .ws-head h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    text-align: center;
    font: 700 17px/22px var(--font-serif);
    letter-spacing: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .x {
    flex: none;
    width: 44px;
    height: 44px;
    border: 0;
    background: none;
    border-radius: 12px;
    display: grid;
    place-items: center;
    cursor: pointer;
    color: var(--muted);
  }
  .x svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  .ws-lead {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 52px;
    flex: none;
    margin: 0 0 6px;
  }
  .ws-lead p {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .ws-lead b {
    color: var(--ink);
  }
  .ws-lead .you {
    color: var(--accent-soft-ink);
    font-weight: 700;
  }
  .ws-myday {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--line);
  }
  /* ---------- round 2: skeleton, notes, tabs, people ---------- */
  .skel {
    position: relative;
    overflow: hidden;
    border-radius: 12px;
    background: var(--m-floor);
    animation: skel 1.5s ease-in-out infinite;
  }
  .skel::before,
  .skel::after {
    content: '';
    position: absolute;
    left: 6%;
    right: 6%;
    height: 17%;
    background: repeating-linear-gradient(90deg, var(--line) 0 14%, transparent 14% 21.5%);
    border-radius: 10px;
    opacity: 0.8;
  }
  .skel::before {
    top: 7%;
  }
  .skel::after {
    bottom: 7%;
  }
  .skel.wide {
    width: 100%;
    aspect-ratio: 624 / 474;
  }
  .skel.phone {
    height: min(calc(100dvh - 250px), 440px);
    aspect-ratio: 474 / 624;
  }
  @keyframes skel {
    50% {
      opacity: 0.62;
    }
  }
  .pnote {
    margin: 8px 0 0;
    min-height: 18px;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
  }
  .off {
    flex: none;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    font: 600 13px/16px var(--font-sans);
    color: var(--ink);
  }
  .kbhint {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 6px;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
  }
  .kbhint:hover {
    color: var(--ink);
  }
  .kbhint kbd {
    min-width: 20px;
    height: 20px;
    display: inline-grid;
    place-items: center;
    border: 1px solid var(--line-strong);
    border-bottom-width: 2px;
    border-radius: 5px;
    background: var(--surface-2);
    font: 650 11px/1 var(--font-sans);
  }
  @media (max-width: 959px) {
    .kbhint {
      display: none;
    }
  }
  .ws-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 2px 4px 8px 0;
  }
  .fpill {
    position: absolute;
    left: 50%;
    top: 4px;
    transform: translateX(-50%);
    z-index: 3;
    min-height: 44px;
    max-width: 150px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 12px 0 16px;
    border: 0;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--shadow-pop);
    font: 700 15px/20px var(--font-sans);
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fpill svg {
    flex: none;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  @media (prefers-reduced-motion: reduce) {
    .skel {
      animation: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .map-in,
    .sheet,
    .scrim,
    .pop {
      transition: none;
    }
    .map-card.flash .flash-ring {
      animation: none;
    }
  }
</style>
