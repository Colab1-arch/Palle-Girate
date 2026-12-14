import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { checkEligibility } from '../customers/eligibility.js';
import { registerPayment, settleAllDebts, voidPayment } from '../payments/service.js';
import { processEndedSlots } from './end-of-slot.js';
import { assignManualStrike } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-03T19:00');

async function bookingRow(t: ReturnType<typeof db>, id: string) {
  return t.ownerDb
    .selectFrom('bookings')
    .select(['state', 'payment_state', 'cancelled_at', 'cancelled_by', 'cancel_reason'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

const CANCELLED_ON_BLOCK = { state: 'cancelled', payment_state: 'none', cancel_reason: 'strike_blocked' };
const UNTOUCHED_DUE = { state: 'active', payment_state: 'due', cancelled_at: null, cancelled_by: null, cancel_reason: null };

describe('blocco al secondo strike (M6)', () => {
  it('il secondo strike dal job di fine fascia cancella le future non pagate e lascia le pagate', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, customerId);
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    const b = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-06T18:00'), paymentState: 'paid' });
    const c = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const special = await insertBookingRow(t.ownerDb, { customerId, kind: 'special', courtName: 'Calcio', startsAt: rome('2026-11-07T18:00') });

    expect((await processEndedSlots(makeCtx(t.appDb, NOW))).strikesAssigned).toBe(1);

    expect((await bookingRow(t, c)).payment_state).toBe('unpaid_strike');
    for (const id of [a, special]) {
      const row = await bookingRow(t, id);
      expect(row).toMatchObject({ ...CANCELLED_ON_BLOCK, cancelled_by: null });
      expect(row.cancelled_at?.getTime()).toBe(NOW.getTime());
    }
    expect(await bookingRow(t, b)).toMatchObject({ state: 'active', payment_state: 'paid', cancel_reason: null });
  });

  it('con un solo strike non cancella nulla', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });

    expect((await processEndedSlots(makeCtx(t.appDb, NOW))).strikesAssigned).toBe(1);

    expect(await bookingRow(t, a)).toEqual(UNTOUCHED_DUE);
    const audit = await t.ownerDb.selectFrom('audit_log').select('id').where('action', '=', 'bookings.cancelled_on_block').execute();
    expect(audit).toHaveLength(0);
  });

  it('una partita in corso non pagata non si cancella', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, customerId);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T17:00') });
    const running = await insertBookingRow(t.ownerDb, { customerId, courtName: 'Calcio', startsAt: rome('2026-11-03T18:15'), minutes: 60 });
    // Speciale: il vincolo di non sovrapposizione per cliente vale solo per le standard.
    const startingNow = await insertBookingRow(t.ownerDb, { customerId, kind: 'special', courtName: 'Bocce', startsAt: NOW });

    expect((await processEndedSlots(makeCtx(t.appDb, NOW))).strikesAssigned).toBe(1);

    expect(await bookingRow(t, running)).toEqual(UNTOUCHED_DUE);
    expect(await bookingRow(t, startingNow)).toEqual(UNTOUCHED_DUE);
  });

  it('lo strike manuale che porta a 2 cancella le future non pagate', async () => {
    const t = db();
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, customerId);
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });

    const result = await assignManualStrike(makeCtx(t.appDb, NOW), reception, { customerId, reason: 'Danni al campo' });

    expect(result).toMatchObject({ activeStrikes: 2, blocked: true, cancelledBookingIds: [a] });
    expect(await bookingRow(t, a)).toMatchObject({ ...CANCELLED_ON_BLOCK, cancelled_by: reception.id });
  });

  it('l\'annullo di un pagamento che riattiva il secondo strike cancella le future non pagate', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const fine = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: fine });
    await insertStrikeRow(t.ownerDb, customerId);
    const paid = await registerPayment(ctx, reception, { bookingId: fine });
    expect(paid.strikesCleared).toBe(2);
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });

    await voidPayment(ctx, admin, { paymentId: paid.paymentId, reason: 'Pagata per errore' });

    expect(await bookingRow(t, a)).toMatchObject({ ...CANCELLED_ON_BLOCK, cancelled_by: admin.id });
    expect((await bookingRow(t, fine)).payment_state).toBe('unpaid_strike');
  });

  it('dopo «Salda tutto» il blocco cade ma le prenotazioni cancellate restano cancellate', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, customerId);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await processEndedSlots(ctx);

    expect((await settleAllDebts(ctx, reception, customerId)).strikesCleared).toBe(2);

    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: true });
    expect(await bookingRow(t, a)).toMatchObject(CANCELLED_ON_BLOCK);
  });

  it('scrive l\'audit bookings.cancelled_on_block con gli id', async () => {
    const t = db();
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, customerId);
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    const b = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-06T18:00') });

    await assignManualStrike(makeCtx(t.appDb, NOW), reception, { customerId, reason: 'Danni al campo' });

    const audit = await t.ownerDb
      .selectFrom('audit_log')
      .select(['actor_id', 'entity_type', 'entity_id', 'details'])
      .where('action', '=', 'bookings.cancelled_on_block')
      .execute();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_id: reception.id, entity_type: 'customer', entity_id: customerId });
    expect([...(audit[0]?.details as { bookingIds: string[] }).bookingIds].sort()).toEqual([a, b].sort());
    const notices = await t.ownerDb
      .selectFrom('notification_outbox')
      .select(['channel', 'user_id', 'params'])
      .where('template', '=', 'bookings.cancelled_on_block')
      .execute();
    expect(notices).toEqual([{ channel: 'customer', user_id: customerId, params: { count: 2 } }]);
  });
});
