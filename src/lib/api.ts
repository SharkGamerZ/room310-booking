import { net, OFFLINE_MESSAGE } from './net.svelte';
import type { BadgeSummary, PersonStats } from '../../worker/stats';
import type { OfficeStats } from '../../worker/office-stats';
import { withoutVisitors } from './visitors';

export { startLiveUpdates, type LiveOptions } from './live';

export interface Person {
  id: string;
  name: string;
  fixedSeat: number | null;
  /** Own colour slot 0..10 (src/lib/people-colors.ts), null or missing = automatic. */
  color?: number | null;
}

/** One entry of the "choose your fighter" screen (POST /api/characters). */
export interface CharacterEntry {
  id: string;
  name: string;
  color: number | null;
  /** 'berlusconi' for a character added in the app that has no look yet. */
  defaultLook: string | null;
}

/** A person in the admin list: bookingCount is all-time, a character can be removed at 0. */
export interface AdminPerson extends Person {
  defaultLook: string | null;
  bookingCount: number;
}

export interface BookingView {
  id: string;
  personId: string;
  name: string;
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest: boolean;
  guestName: string | null;
}

export interface AwayRangeView {
  personId: string;
  date: string;
  startHour: number;
  endHour: number;
}

export interface HourRangeView {
  startHour: number;
  endHour: number;
}

export interface MeData {
  person: Person;
  today: string;
  nowHour: number;
  weeks: string[];
  windowEnd: string;
}

/** A day the office is closed: a holiday or an admin closure. */
export interface ClosedDayView {
  date: string;
  label: string;
}

export interface AdminClosedDay extends ClosedDayView {
  /** 'national' is a built-in holiday, 'admin' was added by hand. */
  source: 'national' | 'admin';
}

export interface WeekData {
  weekStart: string;
  days: string[];
  today: string;
  nowHour: number;
  windowEnd: string;
  me: Person;
  people: Person[];
  bookings: BookingView[];
  away: AwayRangeView[];
  /** Closed days of this week, to grey them in the UI (the server always sends it). */
  closed?: ClosedDayView[];
  /** Newer devices that signed in as this person and that this device has not answered yet (worker/device-notices.ts). */
  newDevices?: NewDevice[];
}

export interface NewDevice {
  id: string;
  at: string;
  /** Coarse kind ("iPhone, Safari"), null when unknown or when this device is not trusted. */
  device: string | null;
  /** False when it has signed out already. */
  active: boolean;
  /** It was there before this device. */
  earlier: boolean;
  /** This device is trusted: it can confirm that one or sign it out. Else the admin decides. */
  canRemove: boolean;
  /** Active: devices this line stands for (trusted: all that nobody confirmed). Ended: visits told by this one line. */
  total: number;
  /** Visits that ended, told by the same line. Only for a device that is not trusted. */
  ended: number;
  /** One of the devices of this line is a confirmed one. Only for a device that is not. */
  confirmed: boolean;
}

export interface WeekPlanResult {
  booked: string[];
  skipped: Array<{ date: string; code: string; reason: string }>;
}

export interface AwayWeekResult {
  booked: string[];
  skipped: Array<{ date: string; code: string; reason: string }>;
}

export interface AwayUndoResult {
  ok: true;
  removed: HourRangeView[];
  kept: HourRangeView[];
}

export interface AdminDevice {
  id: string;
  personId: string;
  personName: string;
  createdAt: string;
  lastSeenAt: string | null;
  /** Coarse kind ("iPhone, Safari"), null for older sign-ins. */
  device: string | null;
  /** Confirmed: it can confirm and sign out the person's other devices. */
  trusted: boolean;
}

export interface AdminRelease extends AwayRangeView {
  personName: string;
}

export interface AdminData {
  today: string;
  windowEnd: string;
  people: AdminPerson[];
  devices: AdminDevice[];
  bookings: BookingView[];
  releases: AdminRelease[];
  /** Closed days from today on (built-in holidays and admin closures). */
  closedDays: AdminClosedDay[];
  /** Built-in holidays the admin hid (office open), so they can be restored. */
  hiddenHolidays: ClosedDayView[];
}

export interface DemoSeedResult {
  ok: true;
  bookings: number;
  awayHours: number;
  days: number;
  until: string;
  addedPeople: string[];
}

/** The office dashboard (/tv): its display code and how many displays are paired. */
export interface AdminDisplay {
  code: string | null;
  updatedAt: string | null;
  displays: number;
  lastSeenAt: string | null;
}

export interface DemoClearResult {
  ok: true;
  bookings: number;
  awayHours: number;
}

export interface InsightsData {
  from: string;
  history: Array<{ date: string; seat: number; startHour: number; endHour: number }>;
}

/** The You tab: own stats plus the room's quiet and busy hours (GET /api/stats). */
export interface StatsData {
  stats: PersonStats;
  room: { samples: number[]; avg: number[][] };
  fixedSeat: number | null;
}

/** GET /api/badges: level and earned badge keys per person id, for the People tab. */
export interface BadgesData {
  people: Record<string, BadgeSummary>;
}

export interface WhiteboardState {
  /** Newest save id, or null before anyone drew anything. */
  version: number | null;
  /** False until the first save: the room shows its painted board. */
  drawn: boolean;
  savedAt: string | null;
  by: string | null;
}

export interface WhiteboardSave {
  id: number;
  savedAt: string;
  by: string | null;
  bytes: number;
  restoredFrom: number | null;
}

export function whiteboardImageUrl(version: number): string {
  return `/api/whiteboard/image/${version}`;
}

export class ApiError extends Error {
  status: number;
  code: string;
  extra: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/**
 * Called when a signed-in request comes back 401 (the device was unlinked, or
 * the cookie is gone): the app sends the person back to Join with a message.
 */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

const OPEN_PATHS = ['/api/join', '/api/me', '/api/logout', '/api/admin', '/api/characters'];

async function request<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(0, 'offline', OFFLINE_MESSAGE);
  }
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers
    });
  } catch {
    net.markResponse(true);
    throw new ApiError(0, 'offline', OFFLINE_MESSAGE);
  }
  if (method === 'GET') net.markResponse(response.headers.get('X-Room310-Offline') === '1');

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (response.status === 401 && onUnauthorized && !OPEN_PATHS.some((open) => path.startsWith(open))) {
    onUnauthorized();
  }

  if (!response.ok) {
    const record =
      payload !== null && typeof payload === 'object'
        ? (payload as Record<string, unknown>)
        : {};
    const message =
      typeof record.message === 'string'
        ? record.message
        : `Request failed (${response.status}).`;
    const code =
      typeof record.error === 'string' ? record.error : 'request_failed';
    const extra = { ...record };
    delete extra.error;
    delete extra.message;
    throw new ApiError(response.status, code, message, extra);
  }

  return payload as T;
}

export interface BookInput {
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  guest?: boolean;
  guestName?: string | null;
}

export interface BookWeekInput {
  start: string;
  seat: number;
  startHour: number;
  endHour: number;
  guest?: boolean;
  guestName?: string | null;
}

export interface MoveInput {
  fromId: string;
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
}

export const api = {
  join(code: string, name: string, confirm = false) {
    return request<{ person: Person; linked: boolean }>('/api/join', {
      method: 'POST',
      body: JSON.stringify({ code, name, confirm })
    });
  },

  /** The office code opens the list of every character (visitors excluded). */
  characters(code: string) {
    return request<{ characters: CharacterEntry[] }>('/api/characters', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  },

  /** This device becomes a device of an existing character. */
  joinAs(code: string, personId: string) {
    return request<{ person: Person; linked: boolean }>('/api/join', {
      method: 'POST',
      body: JSON.stringify({ code, personId })
    });
  },

  /** Add character: a new person with the default look. */
  addCharacter(code: string, name: string) {
    return request<{ person: Person; linked: boolean }>('/api/join', {
      method: 'POST',
      body: JSON.stringify({ code, name, create: true })
    });
  },

  /** My own colour slot 0..10, or null for the automatic one. */
  setColor(color: number | null) {
    return request<{ color: number | null }>('/api/me/color', {
      method: 'PUT',
      body: JSON.stringify({ color })
    });
  },

  me() {
    return request<MeData>('/api/me');
  },

  async logout() {
    const result = await request<{ ok: true }>('/api/logout', { method: 'POST' });
    // The offline copy of this person's week must not outlive the sign-in.
    navigator.serviceWorker?.controller?.postMessage('clear-api');
    return result;
  },

  insights() {
    return request<InsightsData>('/api/insights');
  },

  /** Cheap change counter for live updates; see startLiveUpdates. */
  version() {
    return request<{ v: number }>('/api/version');
  },

  stats() {
    return request<StatsData>('/api/stats');
  },

  badges() {
    return request<BadgesData>('/api/badges');
  },

  /** The Stats tab: how full the room is, and the free seats of the next office days. */
  officeStats() {
    return request<OfficeStats>('/api/office-stats');
  },

  async week(start: string) {
    return withoutVisitors(await request<WeekData>(`/api/week?start=${encodeURIComponent(start)}`));
  },

  book(input: BookInput) {
    return request<{ booking: BookingView }>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  bookWeek(input: BookWeekInput) {
    return request<WeekPlanResult>('/api/bookings/week', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  move(input: MoveInput) {
    return request<{ booking: BookingView; from: { id: string; seat: number } }>('/api/bookings/move', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  cancel(bookingId: string) {
    return request<{ ok: true; cutAtHour?: number }>(
      `/api/bookings/${encodeURIComponent(bookingId)}`,
      { method: 'DELETE' }
    );
  },

  /** `wholeDay` (undo only): take back every away hour of the day, the ones already gone too. */
  away(date: string, startHour: number, endHour: number, away = true, wholeDay = false) {
    return request<AwayUndoResult | { ok: true }>('/api/away', {
      method: 'POST',
      body: JSON.stringify({ date, startHour, endHour, away, ...(wholeDay && !away ? { wholeDay: true } : {}) })
    });
  },

  awayWeek(start: string, startHour: number, endHour: number) {
    return request<AwayWeekResult>('/api/away/week', {
      method: 'POST',
      body: JSON.stringify({ start, startHour, endHour })
    });
  },

  /** Answer a new device notice (worker/device-notices.ts). `removed`: how many devices were signed out. */
  answerNewDevice(id: string, answer: { mine: boolean; all?: boolean; visits?: boolean }) {
    return request<{ ok: true; removed: number }>(`/api/device-notices/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify(answer)
    });
  },

  whiteboard() {
    return request<WhiteboardState>('/api/whiteboard');
  },

  /**
   * Save the board. `baseVersion` is the version the drawing started from (0 = nobody had drawn yet): when
   * someone saved in between, the worker answers 409 `board_changed` with the current board in `extra.board`.
   */
  saveWhiteboard(image: Blob, baseVersion?: number) {
    const headers: Record<string, string> = { 'Content-Type': image.type || 'image/png' };
    if (baseVersion !== undefined) headers['X-Board-Version'] = String(baseVersion);
    return request<WhiteboardState>('/api/whiteboard', {
      method: 'PUT',
      headers,
      body: image
    });
  },

  adminWhiteboard() {
    return request<{ saves: WhiteboardSave[] }>('/api/admin/whiteboard');
  },

  adminRestoreWhiteboard(id: number) {
    return request<{ ok: true; version: number | null }>(
      `/api/admin/whiteboard/${id}/restore`,
      { method: 'POST' }
    );
  },

  adminLogin(code: string) {
    return request<{ ok: true }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  },

  /** Ends this admin session on the server, or (everywhere) the one of every browser. */
  adminLogout(everywhere = false) {
    return request<{ ok: true }>('/api/admin/logout', { method: 'POST', body: JSON.stringify({ everywhere }) });
  },

  adminData() {
    return request<AdminData>('/api/admin/data');
  },

  adminRename(personId: string, name: string) {
    return request<{ person: Person }>(
      `/api/admin/people/${encodeURIComponent(personId)}`,
      { method: 'PATCH', body: JSON.stringify({ name }) }
    );
  },

  adminSetFixedSeat(personId: string, fixedSeat: number | null) {
    return request<{ person: Person }>(
      `/api/admin/people/${encodeURIComponent(personId)}`,
      { method: 'PATCH', body: JSON.stringify({ fixedSeat }) }
    );
  },

  adminSetColor(personId: string, color: number | null) {
    return request<{ person: Person }>(
      `/api/admin/people/${encodeURIComponent(personId)}`,
      { method: 'PATCH', body: JSON.stringify({ color }) }
    );
  },

  adminRemovePerson(personId: string) {
    return request<{ ok: true }>(
      `/api/admin/people/${encodeURIComponent(personId)}`,
      { method: 'DELETE' }
    );
  },

  adminMerge(fromId: string, toId: string) {
    return request<{ ok: true }>('/api/admin/merge', {
      method: 'POST',
      body: JSON.stringify({ fromId, toId })
    });
  },

  adminCancelBooking(bookingId: string) {
    return request<{ ok: true }>(
      `/api/admin/bookings/${encodeURIComponent(bookingId)}`,
      { method: 'DELETE' }
    );
  },

  adminAddClosedDay(date: string, label: string) {
    return request<{
      ok: true;
      closed: AdminClosedDay;
      existingBookings: number;
    }>('/api/admin/closed-days', {
      method: 'POST',
      body: JSON.stringify({ date, label })
    });
  },

  adminRemoveClosedDay(date: string) {
    return request<{ ok: true }>(
      `/api/admin/closed-days/${encodeURIComponent(date)}`,
      { method: 'DELETE' }
    );
  },

  adminRestoreHoliday(date: string) {
    return request<{ ok: true }>(
      `/api/admin/closed-days/${encodeURIComponent(date)}/restore`,
      { method: 'POST' }
    );
  },

  adminDemoSeed() {
    return request<DemoSeedResult>('/api/admin/demo/seed', {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  adminDemoClear() {
    return request<DemoClearResult>('/api/admin/demo/clear', { method: 'POST' });
  },

  adminDisplay() {
    return request<AdminDisplay>('/api/admin/display');
  },

  /** No code generates one. Either way every paired display is signed out. */
  adminSetDisplayCode(code?: string) {
    return request<{ code: string; displays: number }>('/api/admin/display', {
      method: 'POST',
      body: JSON.stringify(code === undefined ? {} : { code })
    });
  },

  adminDisableDisplay() {
    return request<{ ok: true }>('/api/admin/display', { method: 'DELETE' });
  },

  adminTrustDevice(deviceId: string) {
    return request<{ ok: true }>(`/api/admin/devices/${encodeURIComponent(deviceId)}/trust`, { method: 'POST' });
  },

  adminUnlinkDevice(deviceId: string) {
    return request<{ ok: true }>(
      `/api/admin/devices/${encodeURIComponent(deviceId)}`,
      { method: 'DELETE' }
    );
  }
};
