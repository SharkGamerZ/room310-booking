import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  hoursInRange,
  seatStatus,
  type RoomState
} from '../../worker/rules';
import type { WeekData } from './api';

export interface Occupant {
  name: string;
  isGuest: boolean;
  personId: string | null;
}

/**
 * Who sits in each seat at one hour of one day.
 *
 * A fixed seat belongs to its owner unless they released that hour as away;
 * during released hours a booking on that seat shows instead. Every other seat
 * follows its booking. Hours are whole numbers from 08 through 19, and a
 * booking covers startHour <= hour < endHour. Seats with nobody are absent.
 */
export function occupantsAt(
  week: WeekData,
  date: string,
  hour: number
): Map<number, Occupant> {
  const occupants = new Map<number, Occupant>();
  if (
    !Number.isInteger(hour) ||
    hour < DAY_START_HOUR ||
    hour >= DAY_END_HOUR
  ) {
    return occupants;
  }

  const state: RoomState = {
    people: week.people,
    bookings: week.bookings.map((booking) => ({
      id: booking.id,
      personId: booking.personId,
      date: booking.date,
      seat: booking.seat,
      startHour: booking.startHour,
      endHour: booking.endHour,
      isGuest: booking.isGuest,
      guestName: booking.guestName
    })),
    away: week.away.flatMap((range) =>
      hoursInRange(range.startHour, range.endHour).map((released) => ({
        personId: range.personId,
        date: range.date,
        hour: released
      }))
    )
  };

  const seats = new Set<number>();
  for (const person of week.people) {
    if (person.fixedSeat !== null) seats.add(person.fixedSeat);
  }
  for (const booking of week.bookings) {
    if (booking.date === date) seats.add(booking.seat);
  }

  const peopleNames = new Map(
    week.people.map((person) => [person.id, person.name])
  );
  const bookingNames = new Map(
    week.bookings.map((booking) => [booking.id, booking.name])
  );
  const slotIndex = hour - DAY_START_HOUR;

  for (const seat of seats) {
    const status = seatStatus(state, seat, date, null);
    const slot = status.slots[slotIndex];
    if (!slot) continue;

    if (slot.state === 'fixed' || slot.state === 'mine-fixed') {
      const owner = status.owner;
      if (!owner) continue;
      occupants.set(seat, {
        name: owner.name,
        isGuest: false,
        personId: owner.id
      });
      continue;
    }

    const booked = slot.booking;
    if (!booked) continue;
    occupants.set(seat, {
      name: booked.isGuest
        ? booked.guestName ?? 'Guest'
        : peopleNames.get(booked.personId) ??
          bookingNames.get(booked.id) ??
          'Guest',
      isGuest: booked.isGuest,
      personId: booked.personId
    });
  }

  return occupants;
}
