import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';

const COURT_COLUMNS = ['id', 'name', 'sport', 'slot_minutes', 'active'] as const;

export type CourtRow = Awaited<ReturnType<typeof lockCourtShared>> & object;

/** FOR SHARE: le prenotazioni concorrenti non si bloccano tra loro, ma attendono una chiusura in corso. */
export async function lockCourtShared(trx: Kysely<Database>, courtId: string) {
  return trx.selectFrom('courts').select(COURT_COLUMNS).where('id', '=', courtId).forShare().executeTakeFirst();
}

/** FOR UPDATE: usato dalle chiusure per attendere le prenotazioni in corso di inserimento. */
export async function lockCourtExclusive(trx: Kysely<Database>, courtId: string) {
  return trx.selectFrom('courts').select(COURT_COLUMNS).where('id', '=', courtId).forUpdate().executeTakeFirst();
}
