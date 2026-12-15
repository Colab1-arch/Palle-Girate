import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockCourtForBooking } from '../courts/repository.js';
import { lockBookingOnCourt, type Booking } from './repository.js';

/** Limite del CHECK su bookings.price_cents: oltre, il database darebbe un errore grezzo (23514). */
const MAX_PRICE_CENTS = 10_000_000;

export interface PriceChangeInput {
  bookingId: string;
  priceCents: number;
  note: string;
}

/**
 * Cambio di prezzo (E7): solo admin, solo per una prenotazione con etichetta attiva e non pagata. La nota è obbligatoria
 * e ogni cambio lascia la sua traccia (prezzo di prima, nuovo, quando, chi). A 0 € non c'è niente da incassare.
 * Ordine dei lock: campo, poi prenotazione (come registerPayment: l'admin può spostare la prenotazione di campo).
 */
export async function changeBookingPrice(ctx: ServiceContext, actor: Actor, input: PriceChangeInput): Promise<Booking> {
  requireAdmin(actor);
  const note = input.note.trim();
  if (note.length === 0 || note.length > 500) throw new DomainError('INVALID_INPUT', 'Nota obbligatoria (max 500 caratteri)');
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0 || input.priceCents > MAX_PRICE_CENTS) {
    throw new DomainError('INVALID_INPUT', 'Prezzo non valido');
  }
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select('court_id').where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    await lockCourtForBooking(trx, head.court_id);
    const booking = await lockBookingOnCourt(trx, input.bookingId, head.court_id);
    if (!booking) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (booking.customer_id !== null) throw new DomainError('INVALID_STATE', 'Solo le prenotazioni con etichetta');
    if (booking.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');
    if (booking.payment_state === 'paid') throw new DomainError('ALREADY_PAID');
    if (booking.payment_state !== 'due') throw new DomainError('INVALID_STATE');
    if (input.priceCents === booking.price_cents) throw new DomainError('INVALID_INPUT', 'Il prezzo è già questo');

    const updated = await trx
      .updateTable('bookings')
      .set({ price_cents: input.priceCents })
      .where('id', '=', booking.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('booking_price_changes')
      .values({
        booking_id: booking.id, old_price_cents: booking.price_cents, new_price_cents: input.priceCents, note,
        changed_by: actor.id, changed_at: now,
      })
      .execute();
    await writeAudit(trx, actor, now, {
      action: 'booking.price_changed', entityType: 'booking', entityId: booking.id, reason: note,
      details: { oldPriceCents: booking.price_cents, newPriceCents: input.priceCents },
    });
    return updated;
  });
}
