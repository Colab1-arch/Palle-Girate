import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { courtByName, expectPgError, insertStaff } from '../../test/helpers/fixtures.js';

const db = useTestDatabase();

describe('schema di base', () => {
  it('il seed crea 5 campi con i prezzi iniziali', async () => {
    const rows = await db()
      .ownerDb.selectFrom('courts')
      .innerJoin('court_prices', 'court_prices.court_id', 'courts.id')
      .select(['courts.name', 'courts.slot_minutes', 'court_prices.price_cents'])
      .orderBy('courts.sort_order')
      .execute();
    expect(rows).toEqual([
      { name: 'Calcio', slot_minutes: 90, price_cents: 6000 },
      { name: 'Tennis 1', slot_minutes: 60, price_cents: 1800 },
      { name: 'Tennis 2', slot_minutes: 60, price_cents: 1800 },
      { name: 'Canestro', slot_minutes: 60, price_cents: 2500 },
      { name: 'Bocce', slot_minutes: 60, price_cents: 1000 },
    ]);
  });

  it('impostazioni di default e una sola riga', async () => {
    const s = await db().ownerDb.selectFrom('settings').selectAll().executeTakeFirstOrThrow();
    expect([s.open_time, s.close_time, s.cancellation_window_minutes, s.booking_horizon_days, s.max_active_bookings, s.strike_block_threshold])
      .toEqual(['08:00:00', '23:00:00', 120, 14, 3, 2]);
    await expectPgError(sql`INSERT INTO settings DEFAULT VALUES`.execute(db().ownerDb), '23505');
  });

  it('esiste un solo amministratore', async () => {
    await insertStaff(db().ownerDb, 'admin');
    await expectPgError(
      db().ownerDb.insertInto('users').values({ role: 'admin', login: 'secondo-admin', password_hash: 'x' }).execute(),
      '23505',
    );
  });

  it('la durata delle fasce è vincolata allo sport', async () => {
    await expectPgError(
      db().ownerDb.insertInto('courts').values({ name: 'Calcio 2', sport: 'calcio', slot_minutes: 60 }).execute(),
      '23514',
    );
  });

  it('il ruolo applicativo non può cambiare la durata né cancellare utenti', async () => {
    const calcio = await courtByName(db().ownerDb, 'Calcio');
    await expectPgError(
      db().appDb.updateTable('courts').set({ slot_minutes: 60 }).where('id', '=', calcio.id).execute(),
      '42501',
    );
    await expectPgError(db().appDb.deleteFrom('users').execute(), '42501');
  });

  it('lo storico è append-only per il ruolo applicativo', async () => {
    const { id } = await db()
      .appDb.insertInto('audit_log')
      .values({ at: new Date(), actor_type: 'system', action: 'test', entity_type: 'test' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await expectPgError(db().appDb.updateTable('audit_log').set({ action: 'x' }).where('id', '=', id).execute(), '42501');
    await expectPgError(db().appDb.deleteFrom('audit_log').where('id', '=', id).execute(), '42501');
  });

  it('il numero tessera deve rispettare l\'alfabeto Crockford', async () => {
    const { id } = await db()
      .ownerDb.insertInto('users')
      .values({ role: 'customer', login: 'a@b.it', password_hash: 'x' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db()
      .ownerDb.insertInto('customers')
      .values({ user_id: id, first_name: 'A', last_name: 'B', birth_date: '1990-01-01', email: 'a@b.it', phone_enc: 'v1:a:b:c' })
      .execute();
    await expectPgError(
      db().ownerDb.insertInto('cards').values({ customer_id: id, number: 'ILOU000000' }).execute(),
      '23514',
    );
  });
});
