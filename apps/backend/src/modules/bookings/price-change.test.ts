import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { registerPayment } from '../payments/service.js';
import { processEndedSlots } from '../strikes/end-of-slot.js';
import { cancelBooking } from './cancel.js';
import { changeBookingPrice } from './price-change.js';
import { getBookingWithPayments, listUnpaid } from './queries.js';

const db = useTestDatabase();
const START = rome('2026-11-03T18:00');
const END = new Date(START.getTime() + 90 * 60_000);
const after = (minutes: number) => new Date(END.getTime() + minutes * 60_000);

/** Una prenotazione con etichetta (18,00 €) alle 18:00 del 3 novembre; ora predefinita: 30 minuti prima. */
async function setup(options: { now?: Date; priceCents?: number; paymentState?: 'due' | 'paid' } = {}) {
  const t = db();
  const ctx = makeCtx(t.appDb, options.now ?? new Date(START.getTime() - 30 * 60_000));
  const admin = await insertStaff(t.ownerDb, 'admin');
  const bookingId = await insertBookingRow(t.ownerDb, {
    startsAt: START, priceCents: options.priceCents ?? 1800, paymentState: options.paymentState ?? 'due', minutes: 90,
  });
  return { t, ctx, admin, bookingId };
}

describe('changeBookingPrice', () => {
  it('l\'admin cambia il prezzo di una prenotazione con etichetta non pagata e resta la traccia (vecchio, nuovo, data, nota)', async () => {
    const { t, ctx, admin, bookingId } = await setup();
    const booking = await changeBookingPrice(ctx, admin, { bookingId, priceCents: 2500, note: '  Accordo con la scuola  ' });
    expect(booking).toMatchObject({ id: bookingId, price_cents: 2500, state: 'active', payment_state: 'due' });
    const detail = await getBookingWithPayments(t.appDb, bookingId);
    expect(detail.priceChanges).toEqual([
      { oldPriceCents: 1800, newPriceCents: 2500, note: 'Accordo con la scuola', changedAt: ctx.now().toISOString() },
    ]);
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'reason']).where('entity_id', '=', bookingId).execute();
    expect(audit).toEqual([{ action: 'booking.price_changed', reason: 'Accordo con la scuola' }]);
  });

  it('senza nota → INVALID_INPUT; stesso prezzo → INVALID_INPUT; pagata → ALREADY_PAID; prenotazione di un cliente → INVALID_STATE; non admin → FORBIDDEN', async () => {
    const { t, ctx, admin, bookingId } = await setup();
    await expectDomainError(changeBookingPrice(ctx, admin, { bookingId, priceCents: 2500, note: '   ' }), 'INVALID_INPUT');
    await expectDomainError(changeBookingPrice(ctx, admin, { bookingId, priceCents: 1800, note: 'Uguale' }), 'INVALID_INPUT');
    await expectDomainError(changeBookingPrice(ctx, admin, { bookingId, priceCents: -1, note: 'Negativo' }), 'INVALID_INPUT');
    const reception = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(changeBookingPrice(ctx, reception, { bookingId, priceCents: 2500, note: 'Prova' }), 'FORBIDDEN');
    const paid = await insertBookingRow(t.ownerDb, { startsAt: rome('2026-11-04T18:00'), paymentState: 'paid' });
    await expectDomainError(changeBookingPrice(ctx, admin, { bookingId: paid, priceCents: 2500, note: 'Prova' }), 'ALREADY_PAID');
    const customerId = await insertCustomer(t.ownerDb);
    const standard = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(changeBookingPrice(ctx, admin, { bookingId: standard, priceCents: 2500, note: 'Prova' }), 'INVALID_STATE');
    expect((await getBookingWithPayments(t.appDb, bookingId)).priceChanges).toEqual([]);
  });

  it('una prenotazione con etichetta a 0 € finita non compare tra i non pagati e non genera l\'avviso al personale', async () => {
    const { t, ctx, bookingId } = await setup({ priceCents: 0, now: after(10) });
    expect(await listUnpaid(t.appDb, ctx.now())).toEqual([]);
    expect((await processEndedSlots(ctx)).unpaidSpecialAlerts).toBe(0);
    expect(await t.ownerDb.selectFrom('notification_outbox').select('id').where('dedupe_key', '=', `unpaid_special:${bookingId}`).execute()).toEqual([]);
  });

  it('portata a 0 € dopo la creazione esce dalla lista dei non pagati', async () => {
    const { t, ctx, admin, bookingId } = await setup();
    ctx.setNow(after(10));
    expect((await listUnpaid(t.appDb, ctx.now())).map((e) => e.bookingId)).toEqual([bookingId]);
    ctx.setNow(new Date(START.getTime() + 60_000));
    await changeBookingPrice(ctx, admin, { bookingId, priceCents: 0, note: 'Omaggio' });
    ctx.setNow(after(10));
    expect(await listUnpaid(t.appDb, ctx.now())).toEqual([]);
  });

  it('a 0 € una prenotazione con etichetta finita resta senza strike', async () => {
    const { t, ctx, bookingId } = await setup({ priceCents: 0, now: after(10) });
    const result = await processEndedSlots(ctx);
    expect(result.strikesAssigned).toBe(0);
    expect(await t.ownerDb.selectFrom('strikes').select('id').where('booking_id', '=', bookingId).execute()).toEqual([]);
  });

  it('una prenotazione con etichetta con prezzo, finita e non pagata, compare tra i non pagati come oggi', async () => {
    const { t, ctx, bookingId } = await setup({ now: after(10) });
    expect((await listUnpaid(t.appDb, ctx.now())).map((e) => e.bookingId)).toEqual([bookingId]);
    expect((await processEndedSlots(ctx)).unpaidSpecialAlerts).toBe(1);
  });
});

describe('incasso a 0 €', () => {
  it('registerPayment su una prenotazione a 0 € → PAYMENT_NOT_DUE', async () => {
    const { t, ctx, bookingId } = await setup({ priceCents: 0, now: after(10) });
    const reception = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(registerPayment(ctx, reception, { bookingId }), 'PAYMENT_NOT_DUE');
  });
});

describe('cancellazione di una prenotazione con etichetta', () => {
  it('l\'admin cancella gratis una prenotazione con etichetta a 30 minuti dall\'inizio e anche in corso: cancelled/none', async () => {
    const { ctx, admin, bookingId } = await setup();
    const result = await cancelBooking(ctx, admin, bookingId);
    expect(result).toMatchObject({ kind: 'free', booking: { state: 'cancelled', payment_state: 'none' } });

    const second = await insertBookingRow(db().ownerDb, { startsAt: rome('2026-11-04T18:00'), minutes: 90 });
    ctx.setNow(new Date(rome('2026-11-04T18:00').getTime() + 20 * 60_000));
    const inCorso = await cancelBooking(ctx, admin, second);
    expect(inCorso).toMatchObject({ kind: 'free', booking: { state: 'cancelled', payment_state: 'none' } });
  });

  it('dopo la fine la cancellazione è CANCEL_NOT_ALLOWED', async () => {
    const { ctx, admin, bookingId } = await setup({ now: after(1) });
    await expectDomainError(cancelBooking(ctx, admin, bookingId), 'CANCEL_NOT_ALLOWED');
  });
});
