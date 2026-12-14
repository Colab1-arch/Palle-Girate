import type { Insertable, Kysely, Selectable } from 'kysely';
import type { BookingsTable, Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';

export type Booking = Selectable<BookingsTable>;

export async function lockBooking(trx: Kysely<Database>, bookingId: string): Promise<Booking | undefined> {
  return trx.selectFrom('bookings').selectAll().where('id', '=', bookingId).forUpdate().executeTakeFirst();
}

/**
 * Lock della prenotazione per chi ha letto il suo campo e lo ha bloccato prima (ordine campo → cliente → prenotazione).
 * Lo spostamento straordinario dell'admin cambia `court_id`: se è avvenuto tra la lettura e il lock, il campo bloccato
 * non è più il suo e si rifiuta, invece di aggiornare la prenotazione senza il lock del suo campo.
 */
export async function lockBookingOnCourt(trx: Kysely<Database>, bookingId: string, lockedCourtId: string): Promise<Booking | undefined> {
  const booking = await lockBooking(trx, bookingId);
  if (booking && booking.court_id !== lockedCourtId) throw new DomainError('INVALID_STATE', 'Prenotazione spostata nel frattempo: riprova');
  return booking;
}

export async function insertBooking(trx: Kysely<Database>, values: Insertable<BookingsTable>): Promise<Booking> {
  return trx.insertInto('bookings').values(values).returningAll().executeTakeFirstOrThrow();
}

export async function hasOverlappingClosure(trx: Kysely<Database>, courtId: string, startsAt: Date, endsAt: Date): Promise<boolean> {
  const row = await trx
    .selectFrom('court_closures')
    .select('id')
    .where('court_id', '=', courtId)
    .where('starts_at', '<', endsAt)
    .where('ends_at', '>', startsAt)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

/** Prenotazioni standard attive con inizio in [from, to] (D3). */
export async function countActiveStandardBookings(trx: Kysely<Database>, customerId: string, from: Date, to: Date): Promise<number> {
  const row = await trx
    .selectFrom('bookings')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('customer_id', '=', customerId)
    .where('kind', '=', 'standard')
    .where('state', '=', 'active')
    .where('starts_at', '>=', from)
    .where('starts_at', '<=', to)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}
