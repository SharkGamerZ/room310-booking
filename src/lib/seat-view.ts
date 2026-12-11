import type { HourRange, SeatState } from '../../worker/rules';

export type SeatViewState = SeatState;

export interface SeatViewData {
  number: number;
  state: SeatViewState;
  name?: string;
  freeRanges?: HourRange[];
}

function pad(hour: number): string {
  return String(hour).padStart(2, '0');
}

function fullRange(range: HourRange): string {
  return `${pad(range.startHour)}:00–${pad(range.endHour)}:00`;
}

function compactRange(range: HourRange): string {
  return `${pad(range.startHour)}–${pad(range.endHour)}`;
}

function longestFreeRange(view: SeatViewData): HourRange | undefined {
  return [...(view.freeRanges ?? [])].sort(
    (a, b) => b.endHour - b.startHour - (a.endHour - a.startHour)
  )[0];
}

/** Compact visible free range for a part-free seat, for example 13–20. */
export function seatFreeRange(view: SeatViewData): string | null {
  const range = longestFreeRange(view);
  return range ? compactRange(range) : null;
}

/** Short text inside the seat tile. */
export function seatMapLabel(view: SeatViewData): string {
  switch (view.state) {
    case 'taken':
      return view.name ?? 'Booked';
    case 'mine':
      return 'Yours';
    case 'fixed':
      return view.name ?? 'Fixed';
    case 'mine-fixed':
      return 'Yours';
    case 'released':
      return 'Released';
    case 'partial': {
      const range = seatFreeRange(view);
      return range ? `Free ${range}` : 'Part-free';
    }
    case 'free':
      return 'Free';
  }
}

/** Full accessible label for a seat tile. */
export function seatAccessibleLabel(
  view: SeatViewData,
  past = false
): string {
  let state: string;
  switch (view.state) {
    case 'free':
      state = 'free';
      break;
    case 'taken':
      state = `booked by ${view.name ?? 'someone'}`;
      break;
    case 'mine':
      state = 'yours';
      break;
    case 'fixed':
      state = `fixed seat of ${view.name ?? 'its owner'}`;
      break;
    case 'mine-fixed':
      state = 'your fixed seat';
      break;
    case 'released':
      state = 'released, free';
      break;
    case 'partial': {
      const ranges = (view.freeRanges ?? []).map(fullRange);
      state = ranges.length
        ? `part-free, Free ${ranges.join(', ')}`
        : 'part-free';
      break;
    }
  }
  return `Seat ${view.number}: ${state}${past ? ', read-only' : ''}`;
}

export function seatStateText(view: SeatViewData): string {
  switch (view.state) {
    case 'free':
      return 'Free all day';
    case 'taken':
      return `Booked by ${view.name ?? 'someone else'}`;
    case 'mine':
      return 'Booked by you';
    case 'fixed':
      return `Fixed seat of ${view.name ?? 'its owner'}`;
    case 'mine-fixed':
      return 'Your fixed seat';
    case 'released':
      return view.name
        ? `${view.name} is away: this fixed seat is free all day`
        : 'This fixed seat is free all day';
    case 'partial':
      return view.name
        ? `Partly free: ${view.name.replace(/^free /, '')}`
        : 'Partly free';
  }
}
