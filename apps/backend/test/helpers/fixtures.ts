import { TIME_ZONE } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import { expect } from 'vitest';
import type { Database } from '../../src/db/database.js';

export type CourtName = 'Calcio' | 'Tennis 1' | 'Tennis 2' | 'Canestro' | 'Bocce';

/** Istante a partire da un orario locale di Roma, es. rome('2026-11-03T18:00'). */
export function rome(local: string): Date {
  const dt = DateTime.fromISO(local, { zone: TIME_ZONE });
  if (!dt.isValid) throw new Error(`Data locale non valida: ${local}`);
  return dt.toJSDate();
}

export async function courtByName(db: Kysely<Database>, name: CourtName) {
  return db.selectFrom('courts').selectAll().where('name', '=', name).executeTakeFirstOrThrow();
}

export interface StaffActor {
  type: 'user';
  id: string;
  role: 'reception' | 'admin';
}

/** Crea un utente staff. Per 'admin' riusa l'unico admin se esiste già. */
export async function insertStaff(db: Kysely<Database>, role: 'reception' | 'admin'): Promise<StaffActor> {
  if (role === 'admin') {
    const existing = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
    if (existing) return { type: 'user', id: existing.id, role };
  }
  const { id } = await db
    .insertInto('users')
    .values({ role, login: `${role}-${crypto.randomUUID().slice(0, 8)}`, password_hash: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { type: 'user', id, role };
}

export async function expectPgError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}
