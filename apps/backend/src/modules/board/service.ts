import { localDateOf, localDateTime, startsForDay, TIME_ZONE, type Slot, type Sport } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import { listCurrentPrices } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';

/** Oggi più le due settimane successive (spec §2.2). */
export const MAX_BOARD_DAYS = 15;

export type BusyStatus = 'booked' | 'closed';

/** Un intervallo occupato del campo: prenotato o chiuso, mai chi (spec §2.2). */
export interface BoardInterval {
  startsAt: string;
  endsAt: string;
  status: BusyStatus;
}

/** M1: gli intervalli occupati e gli inizi liberi (ogni 15 minuti, durata standard del campo) di un giorno. */
export interface BoardDay {
  date: string;
  busy: BoardInterval[];
  starts: string[];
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

  const iso = (d: Date) => d.toISOString();
  return courts.map((court) => {
    const courtBookings = bookingsByCourt.get(court.courtId) ?? [];
    const courtClosures = closuresByCourt.get(court.courtId) ?? [];
    const isFree = (slot: Slot) =>
      slot.startsAt.getTime() > now.getTime()
      && !courtClosures.some((c) => overlaps(slot, c))
      && !courtBookings.some((b) => overlaps(slot, b));
    return {
      courtId: court.courtId,
      name: court.name,
      sport: court.sport,
      slotMinutes: court.slotMinutes,
      priceCents: court.priceCents,
      days: dates.map((date) => {
        const dayStart = localDateTime(date, hours.open);
        const dayEnd = localDateTime(date, hours.close);
        const inDay = (r: Interval) => overlaps({ startsAt: dayStart, endsAt: dayEnd }, r);
        if (!court.active) {
          return { date, busy: [{ startsAt: iso(dayStart), endsAt: iso(dayEnd), status: 'closed' as const }], starts: [] };
        }
        const busy: BoardInterval[] = [
          ...courtBookings.filter(inDay).map((b) => ({ startsAt: iso(b.starts_at), endsAt: iso(b.ends_at), status: 'booked' as const })),
          ...courtClosures.filter(inDay).map((c) => ({ startsAt: iso(c.starts_at), endsAt: iso(c.ends_at), status: 'closed' as const })),
        ].sort((x, y) => x.startsAt.localeCompare(y.startsAt));
        const starts = startsForDay(date, court.slotMinutes, hours).filter(isFree).map((slot) => iso(slot.startsAt));
        return { date, busy, starts };
      }),
    };
  });
}
