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

export function deviceNoticeText(notice: Pick<NewDevice, 'at' | 'device'>): string {
  return `New device signed in as you: ${notice.device ?? 'unknown kind'}, ${noticeTime(notice.at)}.`;
}
