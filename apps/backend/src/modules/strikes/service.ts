import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext, Trx, UserActor } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockBooking } from '../bookings/repository.js';
import { getSettings } from '../courts/settings.js';
import { countActiveStrikes, lockCustomerOrFail } from '../customers/repository.js';
import { clearPaymentReminderIfSettled } from '../payments/reminder.js';
import { cancelFutureUnpaidOnBlock } from './block.js';

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 500) throw new DomainError('INVALID_INPUT', `${field} obbligatorio (max 500 caratteri)`);
  return trimmed;
}

/**
 * Conteggio, notifiche e cancellazione delle prenotazioni future non pagate (M6) dopo un nuovo strike (manuale o
 * automatico). Il cliente deve essere già bloccato.
 */
export async function afterStrikeAdded(
  trx: Trx,
  actor: Actor,
  customerId: string,
  strikeId: string,
  bookingId: string | null,
  now: Date,
): Promise<{ activeStrikes: number; blocked: boolean; cancelledBookingIds: string[] }> {
  const { rules } = await getSettings(trx);
  const activeStrikes = await countActiveStrikes(trx, customerId);
  await enqueueNotification(trx, {
    channel: 'customer', userId: customerId, template: TEMPLATES.strikeAssigned,
    params: { strikeId, bookingId }, dedupeKey: `strike:${strikeId}`, scheduledFor: now,
  });
  if (activeStrikes === rules.strikeBlockThreshold) {
    await enqueueNotification(trx, {
      channel: 'customer', userId: customerId, template: TEMPLATES.strikeBlocked,
      params: { strikeId }, dedupeKey: `blocked:${strikeId}`, scheduledFor: now,
    });
  }
  await enqueueNotification(trx, {
    channel: 'staff', template: TEMPLATES.staffStrike, params: { strikeId, customerId, activeStrikes }, scheduledFor: now,
  });
  const cancelledBookingIds = await cancelFutureUnpaidOnBlock(trx, actor, customerId, now);
  return { activeStrikes, blocked: activeStrikes >= rules.strikeBlockThreshold, cancelledBookingIds };
}

export async function assignManualStrike(
  ctx: ServiceContext,
  actor: Actor,
  input: { customerId: string; reason: string },
): Promise<{ strikeId: string; activeStrikes: number; blocked: boolean; cancelledBookingIds: string[] }> {
  requireStaff(actor);
  const reason = requiredText(input.reason, 'Motivo');
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, input.customerId);
    const { id } = await trx
      .insertInto('strikes')
      .values({ customer_id: input.customerId, kind: 'manual', reason, created_by: actor.id, created_at: now })
      .returning('id')
      .executeTakeFirstOrThrow();
    const outcome = await afterStrikeAdded(trx, actor, input.customerId, id, null, now);
    await writeAudit(trx, actor, now, { action: 'strike.assigned', entityType: 'customer', entityId: input.customerId, reason, details: { strikeId: id } });
    return { strikeId: id, ...outcome };
  });
}

/** Azzera uno strike in una transazione già aperta (D7). Il cliente viene bloccato prima dello strike. */
export async function clearStrikeInTrx(trx: Trx, actor: UserActor, strikeId: string, note: string, now: Date): Promise<void> {
  const head = await trx.selectFrom('strikes').select('customer_id').where('id', '=', strikeId).executeTakeFirst();
  if (!head) throw new DomainError('NOT_FOUND', 'Strike inesistente');
  await lockCustomerOrFail(trx, head.customer_id);
  const strike = await trx.selectFrom('strikes').selectAll().where('id', '=', strikeId).forUpdate().executeTakeFirstOrThrow();
  if (strike.cleared_at !== null) throw new DomainError('INVALID_STATE', 'Lo strike è già stato rimosso');
  await trx
    .updateTable('strikes')
    .set({ cleared_at: now, cleared_by: actor.id, clear_reason: 'admin_waiver', clear_note: note })
    .where('id', '=', strike.id)
    .execute();
  await writeAudit(trx, actor, now, { action: 'strike.removed', entityType: 'customer', entityId: head.customer_id, reason: note, details: { strikeId: strike.id } });
}

export async function removeStrike(ctx: ServiceContext, actor: Actor, input: { strikeId: string; note: string }): Promise<void> {
  requireAdmin(actor);
  const note = requiredText(input.note, 'Motivazione');
  const now = ctx.now();
  await ctx.db.transaction().execute((trx) => clearStrikeInTrx(trx, actor, input.strikeId, note, now));
}

/** Condona il debito di una prenotazione in una transazione già aperta e azzera i suoi strike automatici. */
export async function waiveBookingDebtInTrx(
  trx: Trx,
  actor: UserActor,
  bookingId: string,
  note: string,
  now: Date,
): Promise<{ strikesCleared: number }> {
  const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', bookingId).executeTakeFirst();
  if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
  if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
  const booking = await lockBooking(trx, bookingId);
  const waivable = booking !== undefined &&
    (booking.payment_state === 'unpaid_strike' || (booking.state === 'late_cancelled' && booking.payment_state === 'due'));
  if (!waivable) throw new DomainError('INVALID_STATE', 'Nessun debito da condonare');
  await trx.updateTable('bookings').set({ payment_state: 'waived' }).where('id', '=', bookingId).execute();
  const cleared = await trx
    .updateTable('strikes')
    .set({ cleared_at: now, cleared_by: actor.id, clear_reason: 'admin_waiver', clear_note: note })
    .where('booking_id', '=', bookingId)
    .where('kind', '=', 'automatic')
    .where('cleared_at', 'is', null)
    .returning('id')
    .execute();
  await writeAudit(trx, actor, now, {
    action: 'booking.debt_waived', entityType: 'booking', entityId: bookingId, reason: note, details: { strikesCleared: cleared.length },
  });
  if (head.customer_id) await clearPaymentReminderIfSettled(trx, head.customer_id);
  return { strikesCleared: cleared.length };
}

export async function waiveBookingDebt(
  ctx: ServiceContext,
  actor: Actor,
  input: { bookingId: string; note: string },
): Promise<{ strikesCleared: number }> {
  requireAdmin(actor);
  const note = requiredText(input.note, 'Motivazione');
  const now = ctx.now();
  return ctx.db.transaction().execute((trx) => waiveBookingDebtInTrx(trx, actor, input.bookingId, note, now));
}
