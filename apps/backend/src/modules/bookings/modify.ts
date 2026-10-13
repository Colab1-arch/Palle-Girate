import { canModify } from '@palle/shared';
import { writeAudit } from '../../domain/audit.js';
import { requireSelfOrStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { insertBooking, lockBooking, type Booking } from './repository.js';
import { assertStandardBookable, prepareStandardSlot } from './standard.js';

export interface ModifyBookingInput {
  bookingId: string;
  courtId: string;
  startsAt: Date;
}

/** D12: spostamento atomico. Qualsiasi errore annulla tutto e lascia la vecchia prenotazione. */
export async function modifyBooking(ctx: ServiceContext, actor: Actor, input: ModifyBookingInput): Promise<Booking> {
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const head = await trx.selectFrom('bookings').select(['customer_id', 'kind']).where('id', '=', input.bookingId).executeTakeFirst();
      if (!head?.customer_id || head.kind !== 'standard') throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
      const customerId = head.customer_id;
      requireSelfOrStaff(actor, customerId);

      const prepared = await prepareStandardSlot(trx, input.courtId, input.startsAt, now);
      await lockCustomerOrFail(trx, customerId);
      const old = await lockBooking(trx, input.bookingId);
      if (old?.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');
      if (old.payment_state === 'paid') throw new DomainError('ALREADY_PAID');
      if (old.payment_state !== 'due') throw new DomainError('INVALID_STATE');
      if (!canModify(old.starts_at, now, prepared.settings.rules)) throw new DomainError('MODIFY_NOT_ALLOWED');

      await trx
        .updateTable('bookings')
        .set({ state: 'cancelled', payment_state: 'none', cancelled_at: now, cancelled_by: actor.id, cancel_reason: 'rescheduled' })
        .where('id', '=', old.id)
        .execute();
      await assertStandardBookable(trx, customerId, prepared, now);
      const priceCents = await getCurrentPriceCents(trx, prepared.court.id, now);
      const booking = await insertBooking(trx, {
        court_id: prepared.court.id,
        customer_id: customerId,
        kind: 'standard',
        rescheduled_from: old.id,
        starts_at: prepared.slot.startsAt,
        ends_at: prepared.slot.endsAt,
        price_cents: priceCents,
        created_by: actor.id,
        created_at: now,
      });
      await writeAudit(trx, actor, now, {
        action: 'booking.rescheduled', entityType: 'booking', entityId: booking.id,
        details: { previousBookingId: old.id, courtId: booking.court_id, startsAt: booking.starts_at.toISOString(), priceCents },
      });
      await enqueueNotification(trx, {
        channel: 'customer', userId: customerId, template: TEMPLATES.bookingRescheduled,
        params: { bookingId: booking.id, previousBookingId: old.id }, scheduledFor: now,
      });
      await enqueueNotification(trx, {
        channel: 'staff', template: TEMPLATES.staffBookingRescheduled,
        params: { bookingId: booking.id, previousBookingId: old.id }, scheduledFor: now,
      });
      return booking;
    }),
  );
}
