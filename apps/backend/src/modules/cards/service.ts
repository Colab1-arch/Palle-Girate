import { cardValidUntil, localDateOf, renewCardValidity } from '@palle/shared';
import type { Kysely, Selectable } from 'kysely';
import type { CardsTable, Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext, Trx } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { findCurrentCard, lockCustomerOrFail } from '../customers/repository.js';
import { generateCardNumber } from './card-number.js';

export type CardBlockReason = 'lost' | 'other';

export interface CardValidity {
  validFrom: string;
  validUntil: string;
}

/** Validità di una tessera attivata oggi (ora di Roma): un anno meno un giorno. */
function validityFrom(now: Date): CardValidity {
  const validFrom = localDateOf(now);
  return { validFrom, validUntil: cardValidUntil(validFrom) };
}

/** Una tessera attiva ha sempre le date: `validity` se data, altrimenti un anno da oggi. Una in attesa non ne ha. */
export async function insertNewCard(
  trx: Kysely<Database>,
  customerId: string,
  status: 'pending' | 'active',
  activatedBy: string | null,
  now: Date,
  validity?: CardValidity,
): Promise<{ id: string; number: string; validUntil: string | null }> {
  const active = status === 'active';
  const dates = active ? (validity ?? validityFrom(now)) : null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await trx
      .insertInto('cards')
      .values({
        customer_id: customerId,
        number: generateCardNumber(),
        status,
        activated_at: active ? now : null,
        activated_by: active ? activatedBy : null,
        valid_from: dates?.validFrom ?? null,
        valid_until: dates?.validUntil ?? null,
      })
      .onConflict((oc) => oc.column('number').doNothing())
      .returning(['id', 'number', 'valid_until as validUntil'])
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
    const { validFrom, validUntil } = validityFrom(now);
    await trx
      .updateTable('cards')
      .set({ status: 'active', activated_at: now, activated_by: actor.id, valid_from: validFrom, valid_until: validUntil })
      .where('id', '=', cardId)
      .execute();
    await writeAudit(trx, actor, now, { action: 'card.activated', entityType: 'card', entityId: cardId });
  });
}

/** Rinnovo annuale, solo dall'admin: stesso numero; dalla fine se non è scaduta, da oggi se lo è. */
export async function renewCard(ctx: ServiceContext, actor: Actor, cardId: string): Promise<CardValidity> {
  requireAdmin(actor);
  const now = ctx.now();
  return withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'active' || card.valid_from === null || card.valid_until === null) {
      throw new DomainError('INVALID_STATE', 'Si possono rinnovare solo tessere attive');
    }
    const renewed = renewCardValidity({ validFrom: card.valid_from, validUntil: card.valid_until }, localDateOf(now));
    await trx
      .updateTable('cards')
      .set({ valid_from: renewed.validFrom, valid_until: renewed.validUntil })
      .where('id', '=', cardId)
      .execute();
    await writeAudit(trx, actor, now, {
      action: 'card.renewed', entityType: 'card', entityId: cardId,
      details: { previousValidUntil: card.valid_until, validUntil: renewed.validUntil },
    });
    return renewed;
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
    // La nuova tessera eredita il periodo di validità; se la vecchia era in attesa, vale un anno da oggi.
    const validity = current.valid_from !== null && current.valid_until !== null
      ? { validFrom: current.valid_from, validUntil: current.valid_until }
      : undefined;
    const fresh = await insertNewCard(trx, customerId, 'active', actor.id, now, validity);
    await writeAudit(trx, actor, now, {
      action: 'card.replaced', entityType: 'card', entityId: fresh.id,
      details: { previousCardId: current.id, previousStatus: current.status },
    });
    return { cardId: fresh.id, cardNumber: fresh.number };
  });
}
