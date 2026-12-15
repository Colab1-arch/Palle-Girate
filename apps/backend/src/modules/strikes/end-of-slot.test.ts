import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, insertStrikeRow, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { getOpenDebt } from '../payments/service.js';
import { processEndedSlots } from './end-of-slot.js';

const db = useTestDatabase();

async function outboxTemplates(t: ReturnType<typeof db>) {
  const rows = await t.ownerDb.selectFrom('notification_outbox').select('template').execute();
  return rows.map((r) => r.template).sort();
}

describe('processEndedSlots', () => {
  it('fascia terminata senza pagamento: strike, multa e notifiche', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const result = await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T19:00')));
    expect(result).toEqual({ strikesAssigned: 1, unpaidSpecialAlerts: 0, failedBookingIds: [], failures: [] });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('unpaid_strike');
    const strikes = await t.ownerDb.selectFrom('strikes').select(['kind', 'booking_id', 'created_by']).execute();
    expect(strikes).toEqual([{ kind: 'automatic', booking_id: booking, created_by: null }]);
    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ fineCents: 1800 });
    expect(await outboxTemplates(t)).toEqual(['staff.booking_unpaid', 'staff.strike', 'strike.assigned']);
  });

  it('pagata o non ancora terminata: nessuno strike', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T17:00'), paymentState: 'paid' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    expect(await processEndedSlots(makeCtx(t.appDb, new Date(rome('2026-11-03T19:00').getTime() - 1))))
      .toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0, failedBookingIds: [], failures: [] });
  });

  it('cancellazione tardiva non pagata: strike solo alla fine della fascia originale (D4)', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), state: 'late_cancelled' });
    expect((await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T18:30')))).strikesAssigned).toBe(0);
    expect((await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T19:00')))).strikesAssigned).toBe(1);
  });

  it('speciale con sola etichetta: nessuno strike, un solo avviso allo staff', async () => {
    const t = db();
    await insertBookingRow(t.ownerDb, { label: 'Evento scuola', startsAt: rome('2026-11-03T18:00') });
    const ctx = makeCtx(t.appDb, rome('2026-11-03T20:00'));
    expect(await processEndedSlots(ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 1, failedBookingIds: [], failures: [] });
    expect(await processEndedSlots(ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0, failedBookingIds: [], failures: [] });
    expect(await outboxTemplates(t)).toEqual(['staff.special_unpaid']);
  });

  it('idempotente anche con due esecuzioni parallele', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const ctx = makeCtx(t.appDb, rome('2026-11-03T19:05'));
    const [a, b] = await Promise.all([processEndedSlots(ctx), processEndedSlots(ctx)]);
    expect(a.strikesAssigned + b.strikesAssigned).toBe(1);
    expect((await processEndedSlots(ctx)).strikesAssigned).toBe(0);
    expect(await t.ownerDb.selectFrom('strikes').select('id').execute()).toHaveLength(1);
  });

  it('dopo ore di fermo recupera tutto e notifica il blocco una sola volta (Review Focus 5)', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    for (const day of ['2026-10-30', '2026-10-31', '2026-11-01']) {
      await insertBookingRow(t.ownerDb, { customerId, startsAt: rome(`${day}T18:00`) });
    }
    const result = await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T09:00')));
    expect(result.strikesAssigned).toBe(3);
    const templates = await outboxTemplates(t);
    expect(templates.filter((x) => x === 'strike.blocked')).toHaveLength(1);
    expect(templates.filter((x) => x === 'strike.assigned')).toHaveLength(3);
  });

  it('una prenotazione che fallisce non ferma le altre: viene riportata in failedBookingIds con la causa in failures', async () => {
    const t = db();
    const poisonCustomer = await insertCustomer(t.ownerDb);
    const normalCustomer = await insertCustomer(t.ownerDb);
    // Veleno: ha già uno strike automatico attivo, quindi un secondo strike viola strikes_one_active_automatic_per_booking.
    const poison = await insertBookingRow(t.ownerDb, { customerId: poisonCustomer, startsAt: rome('2026-11-02T18:00') });
    await insertStrikeRow(t.ownerDb, poisonCustomer, { bookingId: poison });
    const normal = await insertBookingRow(t.ownerDb, { customerId: normalCustomer, startsAt: rome('2026-11-03T18:00') });

    const result = await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T19:00')));
    expect(result).toMatchObject({ strikesAssigned: 1, unpaidSpecialAlerts: 0, failedBookingIds: [poison] });
    // La causa è il messaggio dell'errore del database (nome del vincolo), senza dati personali.
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.bookingId).toBe(poison);
    expect(result.failures[0]?.error).toContain('strikes_one_active_automatic_per_booking');
    const rows = await t.ownerDb.selectFrom('bookings').select(['id', 'payment_state']).where('id', 'in', [poison, normal]).execute();
    expect(rows.find((r) => r.id === normal)?.payment_state).toBe('unpaid_strike');
    expect(rows.find((r) => r.id === poison)?.payment_state).toBe('due');
  });

  it('una prenotazione di un cliente a 0 € finita non genera strike e resta com\'è', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), priceCents: 0 });
    const result = await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T21:00')));
    expect(result.strikesAssigned).toBe(0);
    expect(await t.ownerDb.selectFrom('strikes').select('id').where('booking_id', '=', booking).execute()).toEqual([]);
    expect((await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow()).payment_state).toBe('due');
  });
});
