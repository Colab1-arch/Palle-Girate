import type { Insertable, Kysely, Selectable } from 'kysely';
import type { BookingsTable, Database } from '../../db/database.js';

export type Booking = Selectable<BookingsTable>;

export async function lockBooking(trx: Kysely<Database>, bookingId: string): Promise<Booking | undefined> {
  return trx.selectFrom('bookings').selectAll().where('id', '=', bookingId).forUpdate().executeTakeFirst();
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

/** Prenotazioni attive del cliente con inizio in [from, to] (D3). Dopo la 0007 sono tutte standard. */
export async function countActiveStandardBookings(trx: Kysely<Database>, customerId: string, from: Date, to: Date): Promise<number> {
  const row = await trx
    .selectFrom('bookings')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('customer_id', '=', customerId)
    .where('state', '=', 'active')
    .where('starts_at', '>=', from)
    .where('starts_at', '<=', to)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}
