import type { Kysely, Selectable } from 'kysely';
import type { CardsTable, Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';

/** Lock di riga del cliente: serializza prenotazioni, strike, pagamenti e blocchi dello stesso cliente. */
export async function lockCustomerOrFail(trx: Kysely<Database>, customerId: string): Promise<void> {
  const row = await trx
    .selectFrom('customers')
    .select('user_id')
    .where('user_id', '=', customerId)
    .forUpdate()
    .executeTakeFirst();
  if (!row) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
}

/** La tessera valida (non sostituita né disattivata) del cliente, se esiste. */
export async function findCurrentCard(db: Kysely<Database>, customerId: string): Promise<Selectable<CardsTable> | undefined> {
  return db
    .selectFrom('cards')
    .selectAll()
    .where('customer_id', '=', customerId)
    .where('status', 'in', ['pending', 'active', 'blocked'])
    .executeTakeFirst();
}

export async function countActiveStrikes(db: Kysely<Database>, customerId: string): Promise<number> {
  const row = await db
    .selectFrom('strikes')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('customer_id', '=', customerId)
    .where('cleared_at', 'is', null)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}
