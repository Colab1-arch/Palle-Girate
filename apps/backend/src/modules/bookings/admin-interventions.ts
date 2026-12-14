import { findSlot } from '@palle/shared';
import type { BookingState, PaymentState } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockCourtForBooking, type CourtRow } from '../courts/repository.js';
import { getSettings } from '../courts/settings.js';
import { assertCardCoversSlot } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { hasOverlappingClosure, lockBooking, type Booking } from './repository.js';

export interface AdminCancelInput {
  bookingId: string;
  reason: string;
}

export interface AdminMoveInput {
  bookingId: string;
  courtId: string;
  startsAt: Date;
  reason: string;
}

/** Il motivo degli interventi straordinari è obbligatorio e il cliente lo vede nella sua area. */
function requiredReason(raw: string): string {
  const reason = raw.trim();
  if (reason.length === 0 || reason.length > 500) throw new DomainError('INVALID_INPUT', 'Motivo obbligatorio (max 500 caratteri)');
  return reason;
}

/**
 * Cancellazione straordinaria (spec §7.3): solo admin, prima dell'inizio, anche a meno di 2 ore. Il cliente non paga
 * niente (nessun debito, nessuno strike); una prenotazione già pagata finisce in «Rimborsi da effettuare».
 * Ordine dei lock: cliente, poi prenotazione.
 */
export async function adminCancelBooking(ctx: ServiceContext, actor: Actor, input: AdminCancelInput): Promise<Booking> {
  requireAdmin(actor);
  const reason = requiredReason(input.reason);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (!head.customer_id) throw new DomainError('INVALID_STATE', 'Solo le prenotazioni di un cliente');
    const customerId = head.customer_id;
    await lockCustomerOrFail(trx, customerId);
    const booking = await lockBooking(trx, input.bookingId);
    if (booking?.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');
    if (now.getTime() >= booking.starts_at.getTime()) throw new DomainError('CANCEL_NOT_ALLOWED');

    let next: { state: BookingState; paymentState: PaymentState };
    if (booking.payment_state === 'due') next = { state: 'cancelled', paymentState: 'none' };
    else if (booking.payment_state === 'paid') next = { state: 'closure_cancelled', paymentState: 'paid' };
    else throw new DomainError('INVALID_STATE');

    const updated = await trx
      .updateTable('bookings')
      .set({
        state: next.state,
        payment_state: next.paymentState,
        cancelled_at: now,
        cancelled_by: actor.id,
        cancel_reason: 'admin_cancelled',
        cancel_note: reason,
      })
      .where('id', '=', booking.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAudit(trx, actor, now, {
      action: 'booking.admin_cancelled', entityType: 'booking', entityId: booking.id, reason,
      details: { refundDue: next.paymentState === 'paid' },
    });
    await enqueueNotification(trx, {
      channel: 'customer', userId: customerId, template: TEMPLATES.bookingCancelledByAdmin,
      params: { bookingId: booking.id }, scheduledFor: now,
    });
    return updated;
  });
}

/**
 * Spostamento straordinario (spec §7.3): solo admin, su una fascia libera della griglia, senza le regole del socio
 * (2 ore, 14 giorni, limite di 3). La prenotazione cambia sul posto: stesso id, stesso prezzo, stesso stato del
 * pagamento, così pagamenti, strike e storico restano attaccati. Campo occupato e sovrapposizioni del cliente li
 * rifiuta il database (vincoli EXCLUDE). Ordine dei lock: i due campi per id, poi il cliente, poi la prenotazione.
 */
export async function adminMoveBooking(ctx: ServiceContext, actor: Actor, input: AdminMoveInput): Promise<Booking> {
  requireAdmin(actor);
  const reason = requiredReason(input.reason);
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const head = await trx.selectFrom('bookings').select(['customer_id', 'kind', 'court_id']).where('id', '=', input.bookingId).executeTakeFirst();
      if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
      if (head.kind !== 'standard' || !head.customer_id) throw new DomainError('INVALID_STATE', 'Solo le prenotazioni standard di un cliente');
      const customerId = head.customer_id;

      // Si blocca anche il campo di partenza, la cui fascia si libera: i due campi in ordine di id, contro i deadlock.
      const targetCourtId = input.courtId.toLowerCase();
      let court: CourtRow | undefined;
      for (const id of [...new Set([head.court_id, targetCourtId])].sort()) {
        const locked = await lockCourtForBooking(trx, id);
        if (id === targetCourtId) court = locked;
      }
      if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
      if (!court.active) throw new DomainError('COURT_INACTIVE');

      await lockCustomerOrFail(trx, customerId);
      const booking = await lockBooking(trx, input.bookingId);
      if (!booking) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
      // Spostata nel frattempo da un'altra richiesta: il campo di partenza bloccato non è più il suo.
      if (booking.court_id !== head.court_id) throw new DomainError('INVALID_STATE', 'La prenotazione è cambiata, riprova');
      if (booking.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');
      if (now.getTime() >= booking.starts_at.getTime()) throw new DomainError('MODIFY_NOT_ALLOWED');
      if (booking.payment_state !== 'due' && booking.payment_state !== 'paid') throw new DomainError('INVALID_STATE');

      const { hours } = await getSettings(trx);
      const slot = findSlot(input.startsAt, court.slot_minutes, hours);
      if (!slot) throw new DomainError('SLOT_NOT_ON_GRID');
      if (slot.startsAt.getTime() <= now.getTime()) throw new DomainError('SLOT_IN_PAST');
      if (await hasOverlappingClosure(trx, court.id, slot.startsAt, slot.endsAt)) throw new DomainError('COURT_CLOSED');
      await assertCardCoversSlot(trx, customerId, slot.startsAt);
      if (court.id === booking.court_id && slot.startsAt.getTime() === booking.starts_at.getTime()) {
        throw new DomainError('INVALID_INPUT', 'La prenotazione è già in questa fascia');
      }

      const updated = await trx
        .updateTable('bookings')
        .set({ court_id: court.id, starts_at: slot.startsAt, ends_at: slot.endsAt, reminder_sent_at: null })
        .where('id', '=', booking.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      const { id: moveId } = await trx
        .insertInto('booking_moves')
        .values({
          booking_id: booking.id,
          from_court_id: booking.court_id,
          from_starts_at: booking.starts_at,
          from_ends_at: booking.ends_at,
          to_court_id: updated.court_id,
          to_starts_at: updated.starts_at,
          to_ends_at: updated.ends_at,
          reason,
          moved_by: actor.id,
          moved_at: now,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await writeAudit(trx, actor, now, {
        action: 'booking.admin_moved', entityType: 'booking', entityId: booking.id, reason,
        details: {
          moveId,
          fromCourtId: booking.court_id, fromStartsAt: booking.starts_at.toISOString(),
          toCourtId: updated.court_id, toStartsAt: updated.starts_at.toISOString(),
        },
      });
      await enqueueNotification(trx, {
        channel: 'customer', userId: customerId, template: TEMPLATES.bookingMovedByAdmin,
        params: { bookingId: booking.id, moveId }, scheduledFor: now,
      });
      return updated;
    }),
  );
}
