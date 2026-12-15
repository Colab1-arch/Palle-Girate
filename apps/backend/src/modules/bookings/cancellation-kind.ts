import { classifyCancellation, type BookingRules, type CancellationKind } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import type { Booking } from './repository.js';

/**
 * Come si può cancellare una prenotazione attiva. Dopo uno spostamento straordinario dell'admin il cliente la cancella
 * gratis fino all'inizio, anche a meno di 2 ore (spec §7.3); altrimenti valgono le regole di sempre. Una prenotazione con
 * etichetta (senza cliente) l'admin la cancella gratis finché la fascia non è finita, anche in corso (E7).
 */
export function cancellationKindFor(
  booking: Pick<Booking, 'starts_at' | 'ends_at' | 'customer_id'>,
  movedByAdmin: boolean,
  now: Date,
  rules: BookingRules,
): CancellationKind {
  if (booking.customer_id === null) return now.getTime() < booking.ends_at.getTime() ? 'free' : 'not_allowed';
  if (movedByAdmin) return now.getTime() < booking.starts_at.getTime() ? 'free' : 'not_allowed';
  return classifyCancellation(booking.starts_at, now, rules);
}

/** Vero se l'admin ha spostato la prenotazione almeno una volta. */
export async function isMovedByAdmin(db: Kysely<Database>, bookingId: string): Promise<boolean> {
  const row = await db.selectFrom('booking_moves').select('id').where('booking_id', '=', bookingId).limit(1).executeTakeFirst();
  return row !== undefined;
}
