import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';

const COURT_COLUMNS = ['id', 'name', 'sport', 'slot_minutes', 'active'] as const;

export type CourtRow = Awaited<ReturnType<typeof lockCourtForBooking>> & object;

/**
 * FOR NO KEY UPDATE: serializza le prenotazioni dello stesso campo (evita i deadlock del vincolo EXCLUDE
 * quando più inserimenti si sovrappongono) e le fa attendere una chiusura in corso.
 */
export async function lockCourtForBooking(trx: Kysely<Database>, courtId: string) {
  return trx.selectFrom('courts').select(COURT_COLUMNS).where('id', '=', courtId).forNoKeyUpdate().executeTakeFirst();
}

/** FOR UPDATE: usato dalle chiusure per attendere le prenotazioni in corso di inserimento. */
export async function lockCourtExclusive(trx: Kysely<Database>, courtId: string) {
  return trx.selectFrom('courts').select(COURT_COLUMNS).where('id', '=', courtId).forUpdate().executeTakeFirst();
}
