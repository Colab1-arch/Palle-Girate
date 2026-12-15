import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { checkEligibility } from '../customers/eligibility.js';
import { processEndedSlots } from '../strikes/end-of-slot.js';
import { getOpenDebt, registerPayment, settleAllDebts, voidPayment } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  return { t, ctx: makeCtx(t.appDb, NOW), reception: await insertStaff(t.ownerDb, 'reception'), customerId: await insertCustomer(t.ownerDb) };
}

describe('registerPayment', () => {
  it('registra l\'importo intero memorizzato, collegato a prenotazione e operatore', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), priceCents: 1800 });
    const result = await registerPayment(ctx, reception, { bookingId: booking, note: 'contanti' });
    expect(result.strikesCleared).toBe(0);
    const payment = await t.ownerDb.selectFrom('payments').selectAll().where('id', '=', result.paymentId).executeTakeFirstOrThrow();
    expect(payment).toMatchObject({ booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: reception.id, note: 'contanti' });
    expect(payment.received_at.toISOString()).toBe(NOW.toISOString());
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('paid');
  });

  it('non si paga due volte, né una prenotazione cancellata; il cliente non registra pagamenti', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    await registerPayment(ctx, reception, { bookingId: booking });
    await expectDomainError(registerPayment(ctx, reception, { bookingId: booking }), 'PAYMENT_NOT_DUE');
    const cancelled = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-04T18:00'), state: 'cancelled', paymentState: 'none' });
    await expectDomainError(registerPayment(ctx, reception, { bookingId: cancelled }), 'PAYMENT_NOT_DUE');
    const other = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(registerPayment(ctx, customerActor(customerId), { bookingId: other }), 'FORBIDDEN');
  });

  it('saldare l\'ultima multa azzera TUTTI gli strike, anche quelli manuali (D6, D18)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: unpaid });
    await insertStrikeRow(t.ownerDb, customerId);
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });

    const result = await registerPayment(ctx, reception, { bookingId: unpaid });
    expect(result.strikesCleared).toBe(2);
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: true });
    const strikes = await t.ownerDb.selectFrom('strikes').select(['clear_reason', 'cleared_by']).execute();
    expect(strikes).toEqual([
      { clear_reason: 'payment', cleared_by: reception.id },
      { clear_reason: 'payment', cleared_by: reception.id },
    ]);
  });

  it('pagare una prenotazione normale non azzera gli strike manuali (D18)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    await insertStrikeRow(t.ownerDb, customerId);
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const result = await registerPayment(ctx, reception, { bookingId: future });
    expect(result.strikesCleared).toBe(0);
    const active = await t.ownerDb.selectFrom('strikes').select('id').where('cleared_at', 'is', null).execute();
    expect(active).toHaveLength(1);
  });

  it('con due multe, il primo pagamento non azzera; il secondo sì', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    const b = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-31T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: a });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: b });
    expect((await registerPayment(ctx, reception, { bookingId: a })).strikesCleared).toBe(0);
    expect((await registerPayment(ctx, reception, { bookingId: b })).strikesCleared).toBe(2);
  });
});

describe('settleAllDebts e getOpenDebt', () => {
  it('salda multe e cancellazioni tardive in un\'unica operazione', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 1800 });
    await insertBookingRow(t.ownerDb, { customerId, courtName: 'Calcio', startsAt: rome('2026-10-31T18:30'), paymentState: 'unpaid_strike', priceCents: 6000 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T11:00'), state: 'late_cancelled', priceCents: 1000 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') }); // futura: non è un debito
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: a });
    await insertStrikeRow(t.ownerDb, customerId);

    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ fineCents: 7800, lateCancellationCents: 1000, totalCents: 8800 });
    const result = await settleAllDebts(ctx, reception, customerId);
    expect(result).toMatchObject({ totalCents: 8800, strikesCleared: 2 });
    expect(result.paymentIds).toHaveLength(3);
    expect(await getOpenDebt(t.appDb, customerId)).toEqual({ fineCents: 0, lateCancellationCents: 0, totalCents: 0, bookingIds: [] });
  });

  it('una multa a 0 € non entra nel debito né fa fallire «Salda tutto»: si paga il resto e gli strike si azzerano', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const zero = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-29T18:00'), paymentState: 'unpaid_strike', priceCents: 0 });
    const fine = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 1800 });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: zero });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: fine });
    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ fineCents: 1800, totalCents: 1800, bookingIds: [fine] });
    const result = await settleAllDebts(ctx, reception, customerId);
    expect(result).toMatchObject({ totalCents: 1800, strikesCleared: 2 });
    expect(result.paymentIds).toHaveLength(1);
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: true });
  });

  it('senza debiti non registra nulla', async () => {
    const { ctx, reception, customerId } = await setup();
    expect(await settleAllDebts(ctx, reception, customerId)).toEqual({ paymentIds: [], totalCents: 0, strikesCleared: 0 });
  });
});

describe('voidPayment', () => {
  it('solo l\'admin annulla un pagamento errato, con motivazione; la prenotazione torna dovuta', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const { paymentId } = await registerPayment(ctx, reception, { bookingId: booking });
    await expectDomainError(voidPayment(ctx, reception, { paymentId, reason: 'errore' }), 'FORBIDDEN');
    await expectDomainError(voidPayment(ctx, admin, { paymentId, reason: '  ' }), 'INVALID_INPUT');
    await voidPayment(ctx, admin, { paymentId, reason: 'Registrato sulla prenotazione sbagliata' });
    const p = await t.ownerDb.selectFrom('payments').selectAll().where('id', '=', paymentId).executeTakeFirstOrThrow();
    expect(p).toMatchObject({ voided_by: admin.id, void_reason: 'Registrato sulla prenotazione sbagliata' });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('due');
    await expectDomainError(voidPayment(ctx, admin, { paymentId, reason: 'di nuovo' }), 'INVALID_STATE');
  });

  it('annullando il pagamento di una multa con strike ancora attivo, la prenotazione torna in multa (D18)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 1800 });
    const b = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-31T18:00'), paymentState: 'unpaid_strike', priceCents: 1000 });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: a });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: b });

    const paidA = await registerPayment(ctx, reception, { bookingId: a });
    expect(paidA.strikesCleared).toBe(0);
    await voidPayment(ctx, admin, { paymentId: paidA.paymentId, reason: 'Errore di cassa' });

    const rowA = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', a).executeTakeFirstOrThrow();
    expect(rowA.payment_state).toBe('unpaid_strike');
    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ fineCents: 2800, totalCents: 2800 });
    expect((await registerPayment(ctx, reception, { bookingId: b })).strikesCleared).toBe(0);
    const active = await t.ownerDb.selectFrom('strikes').select('id').where('cleared_at', 'is', null).execute();
    expect(active).toHaveLength(2);
  });

  it('annullare il pagamento che aveva azzerato gli strike li ripristina, e la multa torna in multa (D18)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const fine = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 1800 });
    const automatic = await insertStrikeRow(t.ownerDb, customerId, { bookingId: fine });
    const manual = await insertStrikeRow(t.ownerDb, customerId);

    const paid = await registerPayment(ctx, reception, { bookingId: fine });
    expect(paid.strikesCleared).toBe(2);
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: true });

    await voidPayment(ctx, admin, { paymentId: paid.paymentId, reason: 'Pagata per errore' });

    const strikes = await t.ownerDb
      .selectFrom('strikes')
      .select(['id', 'cleared_at', 'cleared_by', 'clear_reason', 'clear_note', 'cleared_by_payment_id'])
      .where('id', 'in', [automatic, manual])
      .execute();
    expect(strikes).toHaveLength(2);
    for (const strike of strikes) {
      expect(strike).toMatchObject({ cleared_at: null, cleared_by: null, clear_reason: null, clear_note: null, cleared_by_payment_id: null });
    }
    const row = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', fine).executeTakeFirstOrThrow();
    expect(row.payment_state).toBe('unpaid_strike');
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
    const audit = await t.ownerDb.selectFrom('audit_log').select('details').where('action', '=', 'payment.voided').executeTakeFirstOrThrow();
    expect((audit.details as { restoredStrikeIds: string[] }).restoredStrikeIds.sort()).toEqual([automatic, manual].sort());
  });

  it('annullare un pagamento non ripristina gli strike azzerati da un altro motivo (condono admin)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const waived = await insertStrikeRow(t.ownerDb, customerId, { cleared: true });
    const { paymentId } = await registerPayment(ctx, reception, { bookingId: booking });
    await voidPayment(ctx, admin, { paymentId, reason: 'Errore' });
    const strike = await t.ownerDb.selectFrom('strikes').select(['clear_reason']).where('id', '=', waived).executeTakeFirstOrThrow();
    expect(strike.clear_reason).toBe('admin_waiver');
  });

  it('annullando il pagamento di una prenotazione chiusa per chiusura campo, lo stato torna "none"', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), state: 'closure_cancelled', paymentState: 'paid' });
    const { id: paymentId } = await t.ownerDb
      .insertInto('payments')
      .values({ booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: reception.id, received_at: NOW, note: null })
      .returning('id')
      .executeTakeFirstOrThrow();
    await voidPayment(ctx, admin, { paymentId, reason: 'Errore' });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('none');
  });
});

describe('annullo di pagamenti in sequenza (requisito d\'ingresso del piano 2)', () => {
  async function twoFinesBothPaid() {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const f1 = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    const f2 = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-31T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: f1 });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: f2 });
    const q1 = await registerPayment(ctx, reception, { bookingId: f1 });
    const q2 = await registerPayment(ctx, reception, { bookingId: f2 });
    expect([q1.strikesCleared, q2.strikesCleared]).toEqual([0, 2]);
    const paymentStateOf = async (id: string) =>
      (await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', id).executeTakeFirstOrThrow()).payment_state;
    const activeAutomaticOf = async (id: string) =>
      (await t.ownerDb.selectFrom('strikes').select('id').where('booking_id', '=', id).where('kind', '=', 'automatic').where('cleared_at', 'is', null).execute()).length;
    return { t, ctx, admin, customerId, f1, f2, q1, q2, paymentStateOf, activeAutomaticOf };
  }

  it('senza job in mezzo: annullando Q1 e poi Q2 entrambe tornano multe e il cliente resta bloccato', async () => {
    const s = await twoFinesBothPaid();
    await voidPayment(s.ctx, s.admin, { paymentId: s.q1.paymentId, reason: 'Errore di cassa' });
    expect(await s.paymentStateOf(s.f1)).toBe('due');
    await voidPayment(s.ctx, s.admin, { paymentId: s.q2.paymentId, reason: 'Errore di cassa' });
    expect([await s.paymentStateOf(s.f1), await s.paymentStateOf(s.f2)]).toEqual(['unpaid_strike', 'unpaid_strike']);
    expect(await checkEligibility(s.t.appDb, s.customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
    expect(await getOpenDebt(s.t.appDb, s.customerId)).toMatchObject({ fineCents: 3600 });
    expect((await processEndedSlots(s.ctx)).failedBookingIds).toEqual([]);
  });

  it('con il job in mezzo: nessun errore di indice e un solo strike automatico attivo per multa', async () => {
    const s = await twoFinesBothPaid();
    await voidPayment(s.ctx, s.admin, { paymentId: s.q1.paymentId, reason: 'Errore di cassa' });
    expect((await processEndedSlots(s.ctx)).strikesAssigned).toBe(1);
    await voidPayment(s.ctx, s.admin, { paymentId: s.q2.paymentId, reason: 'Errore di cassa' });
    expect([await s.activeAutomaticOf(s.f1), await s.activeAutomaticOf(s.f2)]).toEqual([1, 1]);
    expect([await s.paymentStateOf(s.f1), await s.paymentStateOf(s.f2)]).toEqual(['unpaid_strike', 'unpaid_strike']);
    expect(await processEndedSlots(s.ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0, failedBookingIds: [], failures: [] });
  });
});
