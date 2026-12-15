import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockBooking } from '../bookings/repository.js';
import { lockCourtExclusive } from '../courts/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { recordRefund } from '../payments/service.js';

export interface ClosureInput {
  courtId: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
}

/**
 * Registra una chiusura del campo. Blocca il campo in esclusiva (attende le prenotazioni in corso),
 * annulla le prenotazioni attive sovrapposte (senza debiti: le già pagate restano `paid` e finiscono
 * nell'elenco dei rimborsi) e mette in coda le notifiche.
 */
export async function createClosure(
  ctx: ServiceContext,
  actor: Actor,
  input: ClosureInput,
): Promise<{ closureId: string; cancelledBookingIds: string[]; refundsDue: string[] }> {
  requireStaff(actor);
  const now = ctx.now();
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > 500) throw new DomainError('INVALID_INPUT', 'Motivo obbligatorio (max 500 caratteri)');
  if (input.endsAt.getTime() <= input.startsAt.getTime()) throw new DomainError('INVALID_INPUT', 'La fine deve seguire l\'inizio');
  if (input.endsAt.getTime() <= now.getTime()) throw new DomainError('INVALID_INPUT', 'La chiusura non può essere nel passato');

  return ctx.db.transaction().execute(async (trx) => {
    const court = await lockCourtExclusive(trx, input.courtId);
    if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
    const { id: closureId } = await trx
      .insertInto('court_closures')
      .values({ court_id: court.id, starts_at: input.startsAt, ends_at: input.endsAt, reason, created_by: actor.id })
      .returning('id')
      .executeTakeFirstOrThrow();

    const affected = await trx
      .updateTable('bookings')
      .set({
        state: 'closure_cancelled',
        payment_state: sql<'paid' | 'none'>`CASE WHEN payment_state = 'paid' THEN 'paid' ELSE 'none' END`,
        cancelled_at: now,
        cancelled_by: actor.id,
        cancel_reason: 'closure',
      })
      .where('court_id', '=', court.id)
      .where('state', '=', 'active')
      .where('starts_at', '<', input.endsAt)
      .where('ends_at', '>', input.startsAt)
      .where('ends_at', '>', now)
      .returning(['id', 'customer_id', 'payment_state'])
      .execute();

    for (const b of affected) {
      if (b.customer_id) {
        await enqueueNotification(trx, {
          channel: 'customer', userId: b.customer_id, template: TEMPLATES.bookingClosureCancelled,
          params: { bookingId: b.id, closureId }, scheduledFor: now,
        });
      }
    }
    await enqueueNotification(trx, {
      channel: 'staff', template: TEMPLATES.staffClosure,
      params: { closureId, courtId: court.id, cancelledCount: affected.length }, scheduledFor: now,
    });
    await writeAudit(trx, actor, now, {
      action: 'closure.created', entityType: 'court_closure', entityId: closureId, reason,
      details: { courtId: court.id, startsAt: input.startsAt.toISOString(), endsAt: input.endsAt.toISOString(), cancelledBookingIds: affected.map((b) => b.id) },
    });
    return {
      closureId,
      cancelledBookingIds: affected.map((b) => b.id),
      refundsDue: affected.filter((b) => b.payment_state === 'paid').map((b) => b.id),
    };
  });
}

/**
 * Prenotazioni già pagate e poi annullate (per chiusura o con una cancellazione straordinaria dell'ASD): il rimborso
 * non è ancora stato registrato. `cancelReason` dice quale delle due.
 */
export async function listRefundsDue(db: Kysely<Database>) {
  const rows = await db
    .selectFrom('bookings')
    .select(['id', 'customer_id', 'price_cents', 'starts_at', 'cancel_reason'])
    .where('state', '=', 'closure_cancelled')
    .where('payment_state', '=', 'paid')
    .orderBy('starts_at')
    .execute();
  return rows.map((r) => ({
    bookingId: r.id, customerId: r.customer_id, priceCents: r.price_cents, startsAt: r.starts_at, cancelReason: r.cancel_reason,
  }));
}

/** Registra il rimborso di una prenotazione annullata per chiusura. Ordine dei lock: cliente, poi prenotazione. */
export async function refundClosedBooking(ctx: ServiceContext, actor: Actor, input: { bookingId: string; note?: string | null }): Promise<string> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, input.bookingId);
    if (booking?.state !== 'closure_cancelled' || booking.payment_state !== 'paid') {
      throw new DomainError('INVALID_STATE', 'Nessun rimborso dovuto per questa prenotazione');
    }
    const defaultNote = booking.cancel_reason === 'admin_cancelled' ? 'Rimborso per cancellazione straordinaria dell\'ASD' : 'Rimborso per chiusura del campo';
    const refundId = await recordRefund(trx, actor, booking, now, input.note ?? defaultNote);
    await trx.updateTable('bookings').set({ payment_state: 'none' }).where('id', '=', booking.id).execute();
    return refundId;
  });
}
