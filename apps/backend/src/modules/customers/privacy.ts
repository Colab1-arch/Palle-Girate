import { writeAudit } from '../../domain/audit.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockCustomerOrFail } from './repository.js';

/** Il cliente conferma di aver letto l'informativa privacy. La data si salva una sola volta. */
export async function markPrivacyRead(ctx: ServiceContext, actor: Actor): Promise<void> {
  if (actor.type !== 'user' || actor.role !== 'customer') throw new DomainError('FORBIDDEN');
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, actor.id);
    const updated = await trx
      .updateTable('customers')
      .set({ privacy_read_at: now })
      .where('user_id', '=', actor.id)
      .where('privacy_read_at', 'is', null)
      .returning('user_id')
      .executeTakeFirst();
    if (updated) {
      await writeAudit(trx, actor, now, { action: 'customer.privacy_read', entityType: 'customer', entityId: actor.id });
    }
  });
}
