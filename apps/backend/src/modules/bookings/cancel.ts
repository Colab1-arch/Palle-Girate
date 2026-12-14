import type { BookingState, PaymentState } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { isStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { getSettings } from '../courts/settings.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { recordRefund } from '../payments/service.js';
import { cancellationKindFor, isMovedByAdmin } from './cancellation-kind.js';
import { lockBooking, type Booking } from './repository.js';

export interface CancelResult {
  booking: Booking;
  kind: 'free' | 'late';
  refundId: string | null;
}

export async function cancelBooking(ctx: ServiceContext, actor: Actor, bookingId: string): Promise<CancelResult> {
  if (actor.type !== 'user') throw new DomainError('FORBIDDEN');
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select(['customer_id', 'kind']).where('id', '=', bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (actor.role === 'customer' && (head.customer_id !== actor.id || head.kind !== 'standard')) {
      throw new DomainError('FORBIDDEN');
    }
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, bookingId);
    if (booking?.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');

    const { rules } = await getSettings(trx);
    const kind = cancellationKindFor(booking, await isMovedByAdmin(trx, bookingId), now, rules);
    if (kind === 'not_allowed') throw new DomainError('CANCEL_NOT_ALLOWED');

    let next: { state: BookingState; paymentState: PaymentState };
    let refundId: string | null = null;
    if (booking.payment_state === 'paid') {
      // A1: le prenotazioni pagate le cancella solo la reception (restituzione dei contanti).
      if (!isStaff(actor)) throw new DomainError('ALREADY_PAID');
      if (kind === 'free') {
        refundId = await recordRefund(trx, actor, booking, now, 'Cancellazione gratuita con rimborso');
        next = { state: 'cancelled', paymentState: 'none' };
      } else {
        next = { state: 'late_cancelled', paymentState: 'paid' };
      }
    } else if (booking.payment_state === 'due') {
      next = kind === 'free' ? { state: 'cancelled', paymentState: 'none' } : { state: 'late_cancelled', paymentState: 'due' };
    } else {
      throw new DomainError('INVALID_STATE');
    }

    const updated = await trx
      .updateTable('bookings')
      .set({
        state: next.state,
        payment_state: next.paymentState,
        cancelled_at: now,
        cancelled_by: actor.id,
        cancel_reason: kind === 'free' ? 'cancelled' : 'late_cancelled',
      })
      .where('id', '=', bookingId)
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAudit(trx, actor, now, {
      action: 'booking.cancelled', entityType: 'booking', entityId: bookingId, details: { kind, refundId },
    });
    if (updated.customer_id) {
      await enqueueNotification(trx, {
        channel: 'customer', userId: updated.customer_id,
        template: kind === 'free' ? TEMPLATES.bookingCancelled : TEMPLATES.bookingLateCancelled,
        params: { bookingId }, scheduledFor: now,
      });
    }
    await enqueueNotification(trx, { channel: 'staff', template: TEMPLATES.staffBookingCancelled, params: { bookingId, kind }, scheduledFor: now });
    return { booking: updated, kind, refundId };
  });
}
