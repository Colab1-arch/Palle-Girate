import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { getOpenDebt } from './service.js';

/** L'admin avvisa il cliente del debito: la data resta nell'area finché c'è qualcosa da pagare (M4). */
export async function sendPaymentReminder(ctx: ServiceContext, actor: Actor, customerId: string): Promise<{ remindedAt: string }> {
  requireAdmin(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const debt = await getOpenDebt(trx, customerId);
    if (debt.totalCents === 0) throw new DomainError('PAYMENT_NOT_DUE');
    await trx.updateTable('customers').set({ payment_reminder_at: now }).where('user_id', '=', customerId).execute();
    await writeAudit(trx, actor, now, {
      action: 'customer.payment_reminded', entityType: 'customer', entityId: customerId, details: { totalCents: debt.totalCents },
    });
    return { remindedAt: now.toISOString() };
  });
}

/** Azzera l'avviso quando il debito aperto è zero (pagamento, saldo complessivo o condono). */
export async function clearPaymentReminderIfSettled(trx: Kysely<Database>, customerId: string): Promise<void> {
  const debt = await getOpenDebt(trx, customerId);
  if (debt.totalCents > 0) return;
  await trx.updateTable('customers').set({ payment_reminder_at: null }).where('user_id', '=', customerId).where('payment_reminder_at', 'is not', null).execute();
}
