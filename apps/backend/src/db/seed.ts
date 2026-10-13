import type { Sport } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from './database.js';

export const INITIAL_COURTS: ReadonlyArray<{
  name: string;
  sport: Sport;
  slotMinutes: 60 | 90;
  priceCents: number;
}> = [
  { name: 'Calcio', sport: 'calcio', slotMinutes: 90, priceCents: 6000 },
  { name: 'Tennis 1', sport: 'tennis', slotMinutes: 60, priceCents: 1800 },
  { name: 'Tennis 2', sport: 'tennis', slotMinutes: 60, priceCents: 1800 },
  { name: 'Canestro', sport: 'canestro', slotMinutes: 60, priceCents: 2500 },
  { name: 'Bocce', sport: 'bocce', slotMinutes: 60, priceCents: 1000 },
];

const INITIAL_PRICE_FROM = new Date('2000-01-01T00:00:00Z');

/** Idempotente: inserisce campi e prezzi solo se non esiste ancora nessun campo. */
export async function seedInitialData(db: Kysely<Database>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const existing = await trx.selectFrom('courts').select('id').limit(1).executeTakeFirst();
    if (existing) return;
    for (const [index, court] of INITIAL_COURTS.entries()) {
      const { id } = await trx
        .insertInto('courts')
        .values({ name: court.name, sport: court.sport, slot_minutes: court.slotMinutes, sort_order: index + 1 })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('court_prices')
        .values({ court_id: id, price_cents: court.priceCents, valid_from: INITIAL_PRICE_FROM })
        .execute();
    }
  });
}
