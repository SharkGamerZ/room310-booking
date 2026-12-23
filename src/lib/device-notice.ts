/** Words of the "new device signed in as you" notice (src/components/DeviceNotice.svelte). Times are office times. */
import type { NewDevice } from './api';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Rome'
});

/** "Tue 22 Dec, 14:05" */
export function noticeTime(iso: string): string {
  const part = Object.fromEntries(WHEN.formatToParts(new Date(iso)).map((entry) => [entry.type, entry.value]));
  return `${part.weekday} ${part.day} ${part.month}, ${part.hour}:${part.minute}`;
}

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function deviceNoticeText(notice: Omit<NewDevice, 'id'>): string {
  // Only the day: this device is not confirmed and that sign-in was before its own.
  const dayOnly = notice.at.length === 10;
  const when = dayOnly ? DAY.format(new Date(`${notice.at}T00:00:00Z`)).replace(',', '') : noticeTime(notice.at);
  const what = notice.device ? `${notice.device}, ${when}` : when;
  if (!notice.active) {
    const visits = notice.total > 1 ? `${notice.total} devices signed in as you and signed out again, the last one` : 'A device signed in as you and signed out again';
    return `${visits}: ${what}. Not you? Tell the admin.`;
  }
  const lead = notice.earlier ? 'Another device is signed in as you, since' : 'New device signed in as you:';
  const text = notice.earlier ? `${lead} ${when}${notice.device ? ` (${notice.device})` : ''}.` : `${lead} ${what}.`;
  return notice.canRemove ? text : `${text} Not you? Ask the admin to remove it.`;
}
