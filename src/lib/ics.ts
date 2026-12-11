/**
 * Calendar file (.ics) for the viewer's bookings. Times are written in UTC so
 * no VTIMEZONE block is needed; the Rome offset of each day is worked out
 * with Intl (it changes on the last Sundays of March and October).
 */
export interface IcsBooking {
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
}

const ROME = 'Europe/Rome';

/** Minutes Rome is ahead of UTC at the given local date and hour. */
export function romeOffsetMinutes(date: string, hour: number): number {
  const [year, month, day] = date.split('-').map(Number);
  // Treat the wall time as UTC first, then see what Rome shows for that instant.
  const guess = Date.UTC(year, month - 1, day, hour, 0, 0);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ROME,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((shown - guess) / 60000);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 20261210T080000Z for a Rome wall time. */
export function icsStamp(date: string, hour: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const offset = romeOffsetMinutes(date, hour);
  const utc = new Date(Date.UTC(year, month - 1, day, hour, 0, 0) - offset * 60000);
  return `${utc.getUTCFullYear()}${pad(utc.getUTCMonth() + 1)}${pad(utc.getUTCDate())}T${pad(utc.getUTCHours())}${pad(utc.getUTCMinutes())}00Z`;
}

function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/** Lines longer than 75 octets are folded with a leading space, as RFC 5545 asks. */
function fold(line: string): string {
  if (line.length <= 74) return line;
  const chunks: string[] = [];
  let rest = line;
  chunks.push(rest.slice(0, 74));
  rest = rest.slice(74);
  while (rest.length > 0) {
    chunks.push(` ${rest.slice(0, 73)}`);
    rest = rest.slice(73);
  }
  return chunks.join('\r\n');
}

export function buildIcs(bookings: IcsBooking[], now: Date = new Date()): string {
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Room 310//Seat booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];
  for (const booking of bookings) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:room310-${booking.date}-s${booking.seat}-${booking.startHour}@room310`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsStamp(booking.date, booking.startHour)}`,
      `DTEND:${icsStamp(booking.date, booking.endHour)}`,
      `SUMMARY:${escapeText(`Room 310, seat ${booking.seat}`)}`,
      `LOCATION:${escapeText('Room 310')}`,
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

/** Offers the text as a file download (browser only). */
export function downloadIcs(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
