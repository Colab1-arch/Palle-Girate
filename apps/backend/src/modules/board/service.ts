import { localDateOf, slotsForDay, TIME_ZONE, type Slot, type Sport } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import { listCurrentPrices } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';

/** Oggi più le due settimane successive (spec §2.2). */
export const MAX_BOARD_DAYS = 15;

export type SlotStatus = 'free' | 'booked' | 'closed' | 'past';

export interface BoardSlot {
  startsAt: string;
  endsAt: string;
  status: SlotStatus;
}

export interface BoardDay {
  date: string;
  slots: BoardSlot[];
}

export interface BoardCourt {
  courtId: string;
  name: string;
  sport: Sport;
  slotMinutes: number;
  priceCents: number;
  days: BoardDay[];
}

interface Interval {
  starts_at: Date;
  ends_at: Date;
}

const overlaps = (slot: Slot, r: Interval) =>
  r.starts_at.getTime() < slot.endsAt.getTime() && r.ends_at.getTime() > slot.startsAt.getTime();

function groupByCourt<T extends Interval & { court_id: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(row.court_id, [...(map.get(row.court_id) ?? []), row]);
  return map;
}

/** Solo intervalli e stati: nessun dato su chi ha prenotato (spec §2.2). */
export async function getAvailability(db: Kysely<Database>, input: { from: string; days: number }, now: Date): Promise<BoardCourt[]> {
  const today = DateTime.fromISO(localDateOf(now), { zone: TIME_ZONE });
  const from = DateTime.fromISO(input.from, { zone: TIME_ZONE });
  if (!from.isValid || !Number.isInteger(input.days) || input.days < 1 || input.days > MAX_BOARD_DAYS) {
    throw new DomainError('INVALID_INPUT', 'Intervallo non valido');
  }
  const last = from.plus({ days: input.days - 1 });
  if (from.toMillis() < today.toMillis() || last.toMillis() > today.plus({ days: MAX_BOARD_DAYS - 1 }).toMillis()) {
    throw new DomainError('INVALID_INPUT', 'Si possono consultare solo oggi e le due settimane successive');
  }
  const dates = Array.from({ length: input.days }, (_, i) => from.plus({ days: i }).toISODate());
  const rangeStart = from.startOf('day').toJSDate();
  const rangeEnd = last.plus({ days: 1 }).startOf('day').toJSDate();

  const { hours } = await getSettings(db);
  const courts = await listCurrentPrices(db, now);
  const [bookings, closures] = await Promise.all([
    db.selectFrom('bookings').select(['court_id', 'starts_at', 'ends_at'])
      .where('state', '=', 'active').where('starts_at', '<', rangeEnd).where('ends_at', '>', rangeStart).execute(),
    db.selectFrom('court_closures').select(['court_id', 'starts_at', 'ends_at'])
      .where('starts_at', '<', rangeEnd).where('ends_at', '>', rangeStart).execute(),
  ]);
  const bookingsByCourt = groupByCourt(bookings);
  const closuresByCourt = groupByCourt(closures);

  return courts.map((court) => {
    const courtBookings = bookingsByCourt.get(court.courtId) ?? [];
    const courtClosures = closuresByCourt.get(court.courtId) ?? [];
    const statusOf = (slot: Slot): SlotStatus => {
      if (slot.startsAt.getTime() <= now.getTime()) return 'past';
      if (!court.active || courtClosures.some((c) => overlaps(slot, c))) return 'closed';
      if (courtBookings.some((b) => overlaps(slot, b))) return 'booked';
      return 'free';
    };
    return {
      courtId: court.courtId,
      name: court.name,
      sport: court.sport,
      slotMinutes: court.slotMinutes,
      priceCents: court.priceCents,
      days: dates.map((date) => ({
        date,
        slots: slotsForDay(date, court.slotMinutes, hours).map((slot) => ({
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
          status: statusOf(slot),
        })),
      })),
    };
  });
}
