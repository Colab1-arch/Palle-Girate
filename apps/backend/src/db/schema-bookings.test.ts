import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { courtByName, expectPgError, insertBookingRow, insertCustomer, insertStrikeRow, rome } from '../../test/helpers/fixtures.js';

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

  it('le prenotazioni speciali dello stesso cliente possono sovrapporsi', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, courtName: 'Tennis 1', kind: 'special', startsAt: rome('2026-11-03T18:00') });
    await insertBookingRow(ownerDb, { customerId: a, courtName: 'Tennis 2', kind: 'special', startsAt: rome('2026-11-03T18:00') });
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

  it("una prenotazione standard richiede un cliente, una speciale un cliente o un'etichetta", async () => {
    const { ownerDb } = db();
    await expectPgError(
      insertBookingRow(ownerDb, { kind: 'standard', label: 'x', startsAt: rome('2026-11-03T18:00') }),
      '23514',
    );
    const court = await ownerDb.selectFrom('courts').select('id').limit(1).executeTakeFirstOrThrow();
    await expectPgError(
      ownerDb.insertInto('bookings').values({
        court_id: court.id, kind: 'special', customer_id: null, label: null,
        starts_at: rome('2026-11-03T18:00'), ends_at: rome('2026-11-03T19:00'), price_cents: 0,
      }).execute(),
      '23514',
    );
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

  it('il ruolo applicativo non cancella prenotazioni e non altera gli importi pagati né il proprietario della prenotazione', async () => {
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
    await expectPgError(appDb.updateTable('bookings').set({ customer_id: null }).where('id', '=', booking).execute(), '42501');
    await appDb
      .updateTable('payments')
      .set({ voided_at: new Date(), voided_by: staff.id, void_reason: 'errore' })
      .where('id', '=', payment.id)
      .execute();
  });

  it("il prezzo si cambia solo sulle prenotazioni con etichetta attive e da pagare: quello dei clienti resta l'originario", async () => {
    const { ownerDb, appDb } = db();
    const a = await insertCustomer(ownerDb);
    const setPrice = (id: string, cents: number) =>
      appDb.updateTable('bookings').set({ price_cents: cents }).where('id', '=', id).execute();

    const customerBooking = await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    await expectPgError(setPrice(customerBooking, 0), 'PB001');
    // Lo stesso valore non è un cambio: l'aggiornamento passa.
    await setPrice(customerBooking, 1800);

    const labelDue = await insertBookingRow(ownerDb, { label: 'Torneo', startsAt: rome('2026-11-04T18:00') });
    await setPrice(labelDue, 0);
    const labelPaid = await insertBookingRow(ownerDb, { label: 'Torneo', startsAt: rome('2026-11-05T18:00'), paymentState: 'paid' });
    await expectPgError(setPrice(labelPaid, 0), 'PB001');
    const labelCancelled = await insertBookingRow(ownerDb, {
      label: 'Torneo', startsAt: rome('2026-11-06T18:00'), state: 'cancelled', paymentState: 'none',
    });
    await expectPgError(setPrice(labelCancelled, 0), 'PB001');

    const prices = await ownerDb.selectFrom('bookings').select(['id', 'price_cents']).execute();
    const byId = new Map(prices.map((p) => [p.id, p.price_cents]));
    expect(byId.get(customerBooking)).toBe(1800);
    expect(byId.get(labelDue)).toBe(0);
    expect(byId.get(labelPaid)).toBe(1800);
  });

  it('una prenotazione nuova non ha mai original_ends_at: si scrive solo con «Libera il campo», per ogni ruolo', async () => {
    const { ownerDb, appDb } = db();
    const a = await insertCustomer(ownerDb);
    const court = await courtByName(ownerDb, 'Tennis 1');
    const row = (startsAt: Date, originalEndsAt: Date | null) => ({
      court_id: court.id, customer_id: a, kind: 'standard' as const, starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 60 * 60_000),
      original_ends_at: originalEndsAt, price_cents: 1800, state: 'active' as const, payment_state: 'due' as const,
    });
    await expectPgError(appDb.insertInto('bookings').values(row(rome('2026-11-03T18:00'), rome('2026-11-03T20:00'))).execute(), 'PB002');
    await expectPgError(ownerDb.insertInto('bookings').values(row(rome('2026-11-03T18:00'), rome('2026-11-03T20:00'))).execute(), 'PB002');
    await appDb.insertInto('bookings').values(row(rome('2026-11-03T18:00'), null)).execute();
    const rows = await ownerDb.selectFrom('bookings').select('original_ends_at').execute();
    expect(rows).toEqual([{ original_ends_at: null }]);
  });
});
