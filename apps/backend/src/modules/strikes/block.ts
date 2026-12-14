import { writeAudit } from '../../domain/audit.js';
import { actorUserId, type Actor, type Trx } from '../../domain/context.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { getSettings } from '../courts/settings.js';
import { countActiveStrikes } from '../customers/repository.js';

/**
 * M6: se il cliente è bloccato per strike, cancella senza costi le sue prenotazioni future non pagate (di ogni tipo).
 * Restano quelle pagate e le partite già iniziate. Idempotente: senza blocco o senza prenotazioni da cancellare non
 * scrive nulla. Il cliente deve essere già bloccato dal chiamante; il lock del campo non serve, perché l'uscita dallo
 * stato `active` non rivaluta il vincolo EXCLUDE (come in `cancelBooking`).
 */
export async function cancelFutureUnpaidOnBlock(trx: Trx, actor: Actor, customerId: string, now: Date): Promise<string[]> {
  const { rules } = await getSettings(trx);
  if ((await countActiveStrikes(trx, customerId)) < rules.strikeBlockThreshold) return [];
  const cancelled = await trx
    .updateTable('bookings')
    .set({ state: 'cancelled', payment_state: 'none', cancelled_at: now, cancelled_by: actorUserId(actor), cancel_reason: 'strike_blocked' })
    .where('customer_id', '=', customerId)
    .where('state', '=', 'active')
    .where('payment_state', '=', 'due')
    .where('starts_at', '>', now)
    .returning('id')
    .execute();
  const bookingIds = cancelled.map((b) => b.id);
  if (bookingIds.length === 0) return [];
  await writeAudit(trx, actor, now, {
    action: 'bookings.cancelled_on_block', entityType: 'customer', entityId: customerId, details: { bookingIds },
  });
  await enqueueNotification(trx, {
    channel: 'customer', userId: customerId, template: TEMPLATES.bookingsCancelledOnBlock,
    params: { count: bookingIds.length }, scheduledFor: now,
  });
  return bookingIds;
}
