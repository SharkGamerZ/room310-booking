/**
 * Date-driven room details. The Christmas tree in the passage (room node
 * `tree`) is shown only when the date on screen is in December (owner,
 * 2026-12-09: "December only, until I say remove").
 */

/** Month (1-12) of a `YYYY-MM-DD` date, or null when the text is not one. */
export function monthOf(date: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!match) {
    return null;
  }
  const month = Number.parseInt(match[2], 10);
  return month >= 1 && month <= 12 ? month : null;
}

/** True when the tree belongs in the room on this date. */
export function isTreeSeason(date: string | null | undefined): boolean {
  return monthOf(date) === 12;
}
