import type { Sport } from '@palle/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';

export interface CourtPrice {
  courtId: string;
  name: string;
  sport: Sport;
  slotMinutes: number;
  active: boolean;
  priceCents: number;
}

export async function getCurrentPriceCents(db: Kysely<Database>, courtId: string, at: Date): Promise<number> {
  const row = await db
    .selectFrom('court_prices')
    .select('price_cents')
    .where('court_id', '=', courtId)
    .where('valid_from', '<=', at)
    .orderBy('valid_from', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!row) throw new DomainError('NOT_FOUND', 'Prezzo non configurato per il campo');
  return row.price_cents;
}

export async function listCurrentPrices(db: Kysely<Database>, at: Date): Promise<CourtPrice[]> {
  const rows = await db
    .selectFrom('courts')
    .select(['courts.id', 'courts.name', 'courts.sport', 'courts.slot_minutes', 'courts.active'])
    .select(
      sql<number>`(
        SELECT p.price_cents FROM court_prices p
        WHERE p.court_id = courts.id AND p.valid_from <= ${at}
        ORDER BY p.valid_from DESC, p.id DESC LIMIT 1
      )`.as('price_cents'),
    )
    .orderBy('courts.sort_order')
    .execute();
  return rows.map((r) => ({
    courtId: r.id, name: r.name, sport: r.sport, slotMinutes: r.slot_minutes, active: r.active, priceCents: r.price_cents,
  }));
}

export async function setCourtPrice(ctx: ServiceContext, actor: Actor, courtId: string, priceCents: number): Promise<void> {
  requireAdmin(actor);
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 1_000_000) {
    throw new DomainError('INVALID_INPUT', 'Prezzo non valido');
  }
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const court = await trx.selectFrom('courts').select('id').where('id', '=', courtId).executeTakeFirst();
    if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
    const fromCents = await getCurrentPriceCents(trx, courtId, now);
    await trx.insertInto('court_prices').values({ court_id: courtId, price_cents: priceCents, valid_from: now, created_by: actor.id }).execute();
    await writeAudit(trx, actor, now, {
      action: 'court.price_changed', entityType: 'court', entityId: courtId,
      details: { courtId, fromCents, toCents: priceCents },
    });
  });
}
