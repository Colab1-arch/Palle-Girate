import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, makeCtx, rome } from '../../../test/helpers/fixtures.js';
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
    expect(result).toEqual({ strikesAssigned: 1, unpaidSpecialAlerts: 0 });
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
      .toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0 });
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
    expect(await processEndedSlots(ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 1 });
    expect(await processEndedSlots(ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0 });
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
});
