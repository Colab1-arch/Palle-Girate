import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { expectPgError, insertBookingRow, insertCustomer, insertStrikeRow, rome } from '../../test/helpers/fixtures.js';

const db = useTestDatabase();

describe('vincoli delle prenotazioni', () => {
  it('stesso campo e fascia sovrapposta: il database rifiuta la seconda', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    const b = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    await expect(
      insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T18:00') }),
    ).rejects.toMatchObject({ code: '23P01', constraint: 'bookings_court_no_overlap' });
  });

  it('fasce adiacenti e prenotazioni non attive non sono in conflitto', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    const b = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    await insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T19:00') });
    await insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T18:00'), state: 'cancelled', paymentState: 'none' });
    await insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T18:00'), state: 'late_cancelled' });
  });

  it('lo stesso cliente non può avere prenotazioni standard sovrapposte su campi diversi', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, courtName: 'Calcio', startsAt: rome('2026-11-03T18:30') });
    await expect(
      insertBookingRow(ownerDb, { customerId: a, courtName: 'Tennis 2', startsAt: rome('2026-11-03T19:00') }),
    ).rejects.toMatchObject({ code: '23P01', constraint: 'bookings_customer_no_overlap' });
  });

  it('combinazioni di stato non ammesse', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    await expectPgError(
      insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00'), state: 'cancelled', paymentState: 'paid' }),
      '23514',
    );
    await expectPgError(
      insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00'), state: 'closure_cancelled', paymentState: 'due' }),
      '23514',
    );
  });

  it('una prenotazione senza cliente viene rifiutata', async () => {
    const { ownerDb } = db();
    const court = await ownerDb.selectFrom('courts').select('id').limit(1).executeTakeFirstOrThrow();
    await expect(
      sql`INSERT INTO bookings (court_id, customer_id, starts_at, ends_at, price_cents)
          VALUES (${court.id}, NULL, ${rome('2026-11-03T18:00')}, ${rome('2026-11-03T19:00')}, 0)`.execute(ownerDb),
    ).rejects.toMatchObject({ code: '23502', column: 'customer_id' });
  });

  it('dopo la 0007 esistono ancora i vincoli delle priorità assolute', async () => {
    const { ownerDb } = db();
    const names = await sql<{ conname: string }>`
      SELECT conname FROM pg_constraint WHERE conrelid = 'bookings'::regclass ORDER BY conname`.execute(ownerDb);
    expect(names.rows.map((r) => r.conname)).toEqual(expect.arrayContaining([
      'bookings_court_no_overlap', 'bookings_customer_no_overlap', 'bookings_state_payment', 'bookings_valid_period',
    ]));
    // Il vincolo per cliente vale ora per tutte le prenotazioni attive, senza eccezioni.
    const def = await sql<{ def: string }>`
      SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'bookings'::regclass AND conname = 'bookings_customer_no_overlap'`.execute(ownerDb);
    expect(def.rows.map((r) => r.def)).toEqual([
      "EXCLUDE USING gist (customer_id WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&) WHERE ((state = 'active'::text))",
    ]);
  });

  it('un solo strike automatico attivo per prenotazione; lo strike manuale richiede un motivo', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    const booking = await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-01T18:00') });
    await insertStrikeRow(ownerDb, a, { bookingId: booking, cleared: true });
    await insertStrikeRow(ownerDb, a, { bookingId: booking });
    await expectPgError(insertStrikeRow(ownerDb, a, { bookingId: booking }), '23505');
    await expectPgError(
      ownerDb.insertInto('strikes').values({ customer_id: a, kind: 'manual', reason: null }).execute(),
      '23514',
    );
  });

  it('il ruolo applicativo non cancella prenotazioni e non altera gli importi pagati', async () => {
    const { ownerDb, appDb } = db();
    const a = await insertCustomer(ownerDb);
    const staff = await ownerDb.insertInto('users').values({ role: 'reception', login: 'rec', password_hash: 'x' }).returning('id').executeTakeFirstOrThrow();
    const booking = await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    const payment = await appDb
      .insertInto('payments')
      .values({ booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: staff.id, received_at: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    await expectPgError(appDb.deleteFrom('bookings').where('id', '=', booking).execute(), '42501');
    await expectPgError(appDb.updateTable('payments').set({ amount_cents: 0 }).where('id', '=', payment.id).execute(), '42501');
    await expectPgError(appDb.updateTable('bookings').set({ price_cents: 0 }).where('id', '=', booking).execute(), '42501');
    await appDb
      .updateTable('payments')
      .set({ voided_at: new Date(), voided_by: staff.id, void_reason: 'errore' })
      .where('id', '=', payment.id)
      .execute();
  });
});
