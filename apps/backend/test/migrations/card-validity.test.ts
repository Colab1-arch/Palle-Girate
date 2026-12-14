import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateTo, migrateToLatest } from '../../src/db/migrate.js';
import { createEmptyDatabase, type TestDatabase } from '../helpers/db.js';
import { expectPgError } from '../helpers/fixtures.js';

let current: TestDatabase | undefined;
const db = () => {
  if (!current) throw new Error('Database di test non inizializzato');
  return current.ownerDb;
};

beforeEach(async () => {
  current = await createEmptyDatabase();
  await migrateTo(current.ownerDb, '0007_privacy_read');
});

afterEach(async () => {
  await current?.destroy();
  current = undefined;
});

let seq = 0;

interface OldCard {
  status: 'pending' | 'active' | 'blocked' | 'replaced' | 'deactivated';
  activatedAt?: Date | null;
  createdAt?: Date;
}

/** Inserisce un cliente con una tessera secondo lo schema della 0007 (senza date di validità). */
async function insertOldCard(card: OldCard): Promise<string> {
  seq += 1;
  const login = `cliente${seq}@example.test`;
  const { id: customerId } = await db()
    .insertInto('users')
    .values({ role: 'customer', login, password_hash: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db()
    .insertInto('customers')
    .values({
      user_id: customerId,
      first_name: 'Mario',
      last_name: `Rossi${seq}`,
      birth_date: '1990-01-01',
      email: login,
      phone_enc: 'x',
    })
    .execute();
  const { id } = await db()
    .insertInto('cards')
    .values({
      customer_id: customerId,
      number: `00000000${String(seq).padStart(2, '0')}`,
      status: card.status,
      block_reason: card.status === 'blocked' ? 'lost' : null,
      activated_at: card.activatedAt ?? null,
      ...(card.createdAt ? { created_at: card.createdAt } : {}),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function validity(cardId: string) {
  return db()
    .selectFrom('cards')
    .select(['valid_from', 'valid_until'])
    .where('id', '=', cardId)
    .executeTakeFirstOrThrow();
}

describe('migrazione 0008_card_validity', () => {
  it('le tessere attive e bloccate prendono le date dal giorno di attivazione a Roma', async () => {
    // 22:30 UTC è già le 23:30 a Roma, ma lo stesso giorno: la data non deve slittare.
    const active = await insertOldCard({ status: 'active', activatedAt: new Date('2026-12-14T22:30:00Z') });
    // 23:30 UTC è già il giorno dopo a Roma.
    const blocked = await insertOldCard({ status: 'blocked', activatedAt: new Date('2026-12-14T23:30:00Z') });

    expect(await migrateToLatest(db())).toContain('0008_card_validity');

    expect(await validity(active)).toEqual({ valid_from: '2026-12-14', valid_until: '2027-12-13' });
    expect(await validity(blocked)).toEqual({ valid_from: '2026-12-15', valid_until: '2027-12-14' });
  });

  it('una tessera attivata più di un anno fa risulta scaduta', async () => {
    const card = await insertOldCard({ status: 'active', activatedAt: new Date('2025-11-01T09:00:00Z') });

    await migrateToLatest(db());

    expect(await validity(card)).toEqual({ valid_from: '2025-11-01', valid_until: '2026-10-31' });
  });

  it('senza activated_at si usa created_at', async () => {
    const card = await insertOldCard({ status: 'active', activatedAt: null, createdAt: new Date('2026-03-10T10:00:00Z') });

    await migrateToLatest(db());

    expect(await validity(card)).toEqual({ valid_from: '2026-03-10', valid_until: '2027-03-09' });
  });

  it('le tessere in attesa restano senza date', async () => {
    const pending = await insertOldCard({ status: 'pending' });
    // Le tessere sostituite conservano le date del loro periodo, come tutte quelle non in attesa.
    const replaced = await insertOldCard({ status: 'replaced', activatedAt: new Date('2026-05-02T08:00:00Z') });

    await migrateToLatest(db());

    expect(await validity(pending)).toEqual({ valid_from: null, valid_until: null });
    expect(await validity(replaced)).toEqual({ valid_from: '2026-05-02', valid_until: '2027-05-01' });
  });

  it('il vincolo vieta una tessera attiva senza date', async () => {
    const card = await insertOldCard({ status: 'active', activatedAt: new Date('2026-12-01T09:00:00Z') });
    await migrateToLatest(db());

    await expectPgError(
      db().updateTable('cards').set({ valid_from: null, valid_until: null }).where('id', '=', card).execute(),
      '23514',
    );
    await expectPgError(
      db().updateTable('cards').set({ valid_until: null }).where('id', '=', card).execute(),
      '23514',
    );
    await expectPgError(
      db().updateTable('cards').set({ valid_until: '2026-11-30' }).where('id', '=', card).execute(),
      '23514',
    );
  });

  it('il ruolo applicativo può aggiornare le date', async () => {
    await migrateToLatest(db());
    const { rows } = await sql<{ allowed: boolean }>`
      SELECT has_column_privilege('palle_app', 'cards', 'valid_from', 'UPDATE')
         AND has_column_privilege('palle_app', 'cards', 'valid_until', 'UPDATE') AS allowed`.execute(db());
    expect(rows[0]?.allowed).toBe(true);
  });
});
