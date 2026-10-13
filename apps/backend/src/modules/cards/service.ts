import type { Kysely, Selectable } from 'kysely';
import type { CardsTable, Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext, Trx } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { findCurrentCard, lockCustomerOrFail } from '../customers/repository.js';
import { generateCardNumber } from './card-number.js';

export type CardBlockReason = 'lost' | 'other';

export async function insertNewCard(
  trx: Kysely<Database>,
  customerId: string,
  status: 'pending' | 'active',
  activatedBy: string | null,
  now: Date,
): Promise<{ id: string; number: string }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await trx
      .insertInto('cards')
      .values({
        customer_id: customerId,
        number: generateCardNumber(),
        status,
        activated_at: status === 'active' ? now : null,
        activated_by: status === 'active' ? activatedBy : null,
      })
      .onConflict((oc) => oc.column('number').doNothing())
      .returning(['id', 'number'])
      .executeTakeFirst();
    if (row) return row;
  }
  throw new Error('Impossibile generare un numero tessera univoco');
}

async function withLockedCard<T>(
  ctx: ServiceContext,
  cardId: string,
  fn: (trx: Trx, card: Selectable<CardsTable>) => Promise<T>,
): Promise<T> {
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('cards').select('customer_id').where('id', '=', cardId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Tessera inesistente');
    await lockCustomerOrFail(trx, head.customer_id);
    const card = await trx.selectFrom('cards').selectAll().where('id', '=', cardId).forUpdate().executeTakeFirstOrThrow();
    return fn(trx, card);
  });
}

export async function activateCard(ctx: ServiceContext, actor: Actor, cardId: string): Promise<void> {
  requireStaff(actor);
  const now = ctx.now();
  await withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'pending') throw new DomainError('INVALID_STATE', 'La tessera non è in attesa di attivazione');
    await trx.updateTable('cards').set({ status: 'active', activated_at: now, activated_by: actor.id }).where('id', '=', cardId).execute();
    await writeAudit(trx, actor, now, { action: 'card.activated', entityType: 'card', entityId: cardId });
  });
}

/** Blocco per motivi NON legati agli strike (D7): il blocco da strike è derivato e non passa da qui. */
export async function blockCard(
  ctx: ServiceContext,
  actor: Actor,
  cardId: string,
  input: { reason: CardBlockReason; note?: string | null },
): Promise<void> {
  requireStaff(actor);
  const now = ctx.now();
  await withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'active') throw new DomainError('INVALID_STATE', 'Si possono bloccare solo tessere attive');
    await trx
      .updateTable('cards')
      .set({ status: 'blocked', block_reason: input.reason, block_note: input.note ?? null })
      .where('id', '=', cardId)
      .execute();
    await writeAudit(trx, actor, now, {
      action: 'card.blocked', entityType: 'card', entityId: cardId, reason: input.note ?? null, details: { reason: input.reason },
    });
  });
}

export async function unblockCard(ctx: ServiceContext, actor: Actor, cardId: string, note?: string | null): Promise<void> {
  requireStaff(actor);
  const now = ctx.now();
  await withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'blocked') throw new DomainError('INVALID_STATE', 'La tessera non è bloccata');
    await trx.updateTable('cards').set({ status: 'active', block_reason: null, block_note: null }).where('id', '=', cardId).execute();
    await writeAudit(trx, actor, now, { action: 'card.unblocked', entityType: 'card', entityId: cardId, reason: note ?? null });
  });
}

export async function replaceCard(ctx: ServiceContext, actor: Actor, customerId: string): Promise<{ cardId: string; cardNumber: string }> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const current = await findCurrentCard(trx, customerId);
    if (!current) throw new DomainError('INVALID_STATE', 'Il cliente non ha una tessera da sostituire');
    await trx
      .updateTable('cards')
      .set({ status: 'replaced', block_reason: null, block_note: null })
      .where('id', '=', current.id)
      .execute();
    const fresh = await insertNewCard(trx, customerId, 'active', actor.id, now);
    await writeAudit(trx, actor, now, {
      action: 'card.replaced', entityType: 'card', entityId: fresh.id,
      details: { previousCardId: current.id, previousStatus: current.status },
    });
    return { cardId: fresh.id, cardNumber: fresh.number };
  });
}
