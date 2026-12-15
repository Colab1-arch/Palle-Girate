import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome,
  type CourtName,
} from '../../../test/helpers/fixtures.js';
import { listRefundsDue, refundClosedBooking } from '../closures/service.js';
import { listCustomerBookings } from '../customers/queries.js';
import { getOpenDebt, registerPayment } from '../payments/service.js';
import { processEndedSlots } from '../strikes/end-of-slot.js';
import { adminCancelBooking, adminMoveBooking, releaseCourt } from './admin-interventions.js';
import { cancelBooking } from './cancel.js';
import { getBookingWithPayments } from './queries.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const START = rome('2026-11-03T18:00');
const before = (minutes: number) => new Date(START.getTime() - minutes * 60_000);

interface SetupOptions {
  now?: Date;
  courtName?: CourtName;
  paymentState?: 'due' | 'paid';
  cardValidUntil?: string;
}

/** Un cliente con una prenotazione standard su Tennis 1 alle 18:00 del 3 novembre; ora predefinita: 30 minuti prima. */
async function setup(options: SetupOptions = {}) {
  const t = db();
  const ctx = makeCtx(t.appDb, options.now ?? before(30));
  const admin = await insertStaff(t.ownerDb, 'admin');
  const customerId = await insertCustomer(t.ownerDb, options.cardValidUntil ? { cardValidUntil: options.cardValidUntil } : {});
  const bookingId = await insertBookingRow(t.ownerDb, {
    customerId, startsAt: START, courtName: options.courtName ?? 'Tennis 1', paymentState: options.paymentState ?? 'due',
  });
  return { t, ctx, admin, customerId, bookingId };
}

async function rowOf(t: ReturnType<typeof db>, id: string) {
  return t.ownerDb.selectFrom('bookings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
}

async function auditActions(t: ReturnType<typeof db>, entityId: string) {
  const rows = await t.ownerDb.selectFrom('audit_log').select(['action', 'reason']).where('entity_id', '=', entityId).orderBy('at').execute();
  return rows;
}

async function outboxTemplates(t: ReturnType<typeof db>) {
  const rows = await t.ownerDb.selectFrom('notification_outbox').select(['template', 'user_id', 'params']).execute();
  return rows;
}

describe('adminCancelBooking', () => {
  it('a meno di 2 ore dall\'inizio cancella senza costi: cancelled/none, cancel_reason admin_cancelled, cancel_note = motivo', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    const booking = await adminCancelBooking(ctx, admin, { bookingId, reason: '  Campo allagato  ' });
    expect(booking).toMatchObject({
      id: bookingId, state: 'cancelled', payment_state: 'none', cancel_reason: 'admin_cancelled', cancel_note: 'Campo allagato',
      cancelled_by: admin.id, cancelled_at: before(30),
    });
    expect(await auditActions(t, bookingId)).toEqual([{ action: 'booking.admin_cancelled', reason: 'Campo allagato' }]);
    expect(await outboxTemplates(t)).toEqual([
      { template: 'booking.cancelled_by_admin', user_id: customerId, params: { bookingId } },
    ]);
    // Il campo torna libero.
    const other = await insertCustomer(t.ownerDb);
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    ctx.setNow(rome('2026-11-02T10:00'));
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: START });
  });

  it('una prenotazione pagata finisce nei rimborsi: closure_cancelled/paid', async () => {
    const { t, ctx, admin, bookingId } = await setup({ paymentState: 'paid' });
    const booking = await adminCancelBooking(ctx, admin, { bookingId, reason: 'Campo allagato' });
    expect(booking).toMatchObject({ state: 'closure_cancelled', payment_state: 'paid', cancel_reason: 'admin_cancelled', cancel_note: 'Campo allagato' });
    expect((await listRefundsDue(t.appDb)).map((r) => [r.bookingId, r.cancelReason])).toEqual([[bookingId, 'admin_cancelled']]);
    const refundId = await refundClosedBooking(ctx, await insertStaff(t.ownerDb, 'reception'), { bookingId });
    const refund = await t.ownerDb.selectFrom('payments').select(['kind', 'amount_cents', 'note']).where('id', '=', refundId).executeTakeFirstOrThrow();
    expect(refund).toEqual({ kind: 'refund', amount_cents: 1800, note: 'Rimborso per cancellazione straordinaria dell\'ASD' });
  });

  it('dopo l\'inizio → CANCEL_NOT_ALLOWED', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: START });
    await expectDomainError(adminCancelBooking(ctx, admin, { bookingId, reason: 'Campo allagato' }), 'CANCEL_NOT_ALLOWED');
    expect(await rowOf(t, bookingId)).toMatchObject({ state: 'active', payment_state: 'due', cancel_note: null });
  });

  it('motivo vuoto → INVALID_INPUT; non admin → FORBIDDEN; prenotazione con etichetta → INVALID_STATE', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    await expectDomainError(adminCancelBooking(ctx, admin, { bookingId, reason: '   ' }), 'INVALID_INPUT');
    await expectDomainError(adminCancelBooking(ctx, admin, { bookingId, reason: 'x'.repeat(501) }), 'INVALID_INPUT');
    const reception = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(adminCancelBooking(ctx, reception, { bookingId, reason: 'Campo allagato' }), 'FORBIDDEN');
    await expectDomainError(adminCancelBooking(ctx, customerActor(customerId), { bookingId, reason: 'Campo allagato' }), 'FORBIDDEN');
    const labelled = await insertBookingRow(t.ownerDb, { startsAt: START, courtName: 'Tennis 2', label: 'Corso' });
    await expectDomainError(adminCancelBooking(ctx, admin, { bookingId: labelled, reason: 'Campo allagato' }), 'INVALID_STATE');
    await expectDomainError(adminCancelBooking(ctx, admin, { bookingId: crypto.randomUUID(), reason: 'Campo allagato' }), 'NOT_FOUND');
    await adminCancelBooking(ctx, admin, { bookingId, reason: 'Campo allagato' });
    await expectDomainError(adminCancelBooking(ctx, admin, { bookingId, reason: 'Di nuovo' }), 'INVALID_STATE');
  });

  it('non crea strike né debito: il job di fine fascia la ignora', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    await adminCancelBooking(ctx, admin, { bookingId, reason: 'Campo allagato' });
    expect(await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T20:00'))))
      .toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0, failedBookingIds: [], failures: [] });
    expect(await t.ownerDb.selectFrom('strikes').selectAll().execute()).toEqual([]);
    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ totalCents: 0, bookingIds: [] });
  });
});

describe('adminMoveBooking', () => {
  it('ignora 2 ore, 14 giorni e limite di 3: sposta a 30 minuti dall\'inizio verso un giorno a 20 giorni', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    for (const day of ['04', '05', '06']) {
      await insertBookingRow(t.ownerDb, { customerId, startsAt: rome(`2026-11-${day}T18:00`), courtName: 'Tennis 2' });
    }
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const target = rome('2026-11-23T18:00');
    const moved = await adminMoveBooking(ctx, admin, { bookingId, courtId: tennis1.id, startsAt: target, reason: 'Manutenzione rete' });
    expect(moved).toMatchObject({
      id: bookingId, court_id: tennis1.id, starts_at: target, ends_at: rome('2026-11-23T19:00'), state: 'active', payment_state: 'due',
    });
    expect(await rowOf(t, bookingId)).toMatchObject({ starts_at: target, ends_at: rome('2026-11-23T19:00') });
    // La vecchia fascia torna libera.
    const other = await insertCustomer(t.ownerDb);
    ctx.setNow(rome('2026-11-02T10:00'));
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: START });
  });

  it('rispetta il campo occupato (SLOT_TAKEN) e le sovrapposizioni del cliente (CUSTOMER_OVERLAP), lasciando tutto com\'era', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    const original = await rowOf(t, bookingId);
    const other = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId: other, startsAt: rome('2026-11-04T18:00'), courtName: 'Tennis 2' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T19:00'), courtName: 'Tennis 2' });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    await expectDomainError(
      adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Manutenzione' }),
      'SLOT_TAKEN',
    );
    await expectDomainError(
      adminMoveBooking(ctx, admin, { bookingId, courtId: calcio.id, startsAt: rome('2026-11-05T18:30'), reason: 'Manutenzione' }),
      'CUSTOMER_OVERLAP',
    );
    expect(await rowOf(t, bookingId)).toEqual(original);
    expect(await t.ownerDb.selectFrom('booking_moves').selectAll().execute()).toEqual([]);
    expect(await auditActions(t, bookingId)).toEqual([]);
    expect(await outboxTemplates(t)).toEqual([]);
  });

  it('rispetta la scadenza della tessera (CARD_EXPIRES_BEFORE_SLOT) e le chiusure (COURT_CLOSED)', async () => {
    const { t, ctx, admin, bookingId } = await setup({ cardValidUntil: '2026-11-10' });
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    await expect(
      adminMoveBooking(ctx, admin, { bookingId, courtId: tennis1.id, startsAt: rome('2026-11-11T18:00'), reason: 'Manutenzione' }),
    ).rejects.toMatchObject({ code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2026-11-10' } });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    await t.ownerDb.insertInto('court_closures').values({
      court_id: tennis2.id, starts_at: rome('2026-11-04T08:00'), ends_at: rome('2026-11-04T23:00'), reason: 'Lavori', created_by: admin.id,
    }).execute();
    await expectDomainError(
      adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Manutenzione' }),
      'COURT_CLOSED',
    );
    expect(await rowOf(t, bookingId)).toMatchObject({ court_id: tennis1.id, starts_at: START });
  });

  it('da Tennis 1 (60 min) a Calcio (90 min): la fine segue il campo nuovo, il prezzo resta quello originale', async () => {
    const { t, ctx, admin, bookingId } = await setup();
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    const moved = await adminMoveBooking(ctx, admin, { bookingId, courtId: calcio.id, startsAt: rome('2026-11-04T18:30'), reason: 'Rete rotta' });
    expect(moved).toMatchObject({ court_id: calcio.id, starts_at: rome('2026-11-04T18:30'), ends_at: rome('2026-11-04T20:00'), price_cents: 1800 });
    expect(await rowOf(t, bookingId)).toMatchObject({ court_id: calcio.id, ends_at: rome('2026-11-04T20:00'), price_cents: 1800 });
  });

  it('una prenotazione pagata si sposta e il pagamento resta valido (stesso id)', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: rome('2026-11-02T10:00') });
    const reception = await insertStaff(t.ownerDb, 'reception');
    const { paymentId } = await registerPayment(ctx, reception, { bookingId });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const moved = await adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Rete rotta' });
    expect(moved).toMatchObject({ id: bookingId, court_id: tennis2.id, payment_state: 'paid' });
    const detail = await getBookingWithPayments(t.appDb, bookingId);
    expect(detail.payments).toEqual([expect.objectContaining({ id: paymentId, kind: 'payment', amountCents: 1800, voidedAt: null })]);
    // Pagata e spostata: a fine fascia nessuno strike.
    expect((await processEndedSlots(makeCtx(t.appDb, rome('2026-11-04T20:00')))).strikesAssigned).toBe(0);
  });

  it('salva il movimento in booking_moves con il motivo', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    await t.ownerDb.updateTable('bookings').set({ reminder_sent_at: before(60) }).where('id', '=', bookingId).execute();
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const moved = await adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: '  Rete rotta ' });
    expect(moved.reminder_sent_at).toBeNull();
    const moves = await t.ownerDb.selectFrom('booking_moves').selectAll().execute();
    expect(moves).toEqual([{
      id: expect.any(String) as unknown, booking_id: bookingId,
      from_court_id: tennis1.id, from_starts_at: START, from_ends_at: rome('2026-11-03T19:00'),
      to_court_id: tennis2.id, to_starts_at: rome('2026-11-04T18:00'), to_ends_at: rome('2026-11-04T19:00'),
      reason: 'Rete rotta', moved_by: admin.id, moved_at: before(30),
    }]);
    expect(await auditActions(t, bookingId)).toEqual([{ action: 'booking.admin_moved', reason: 'Rete rotta' }]);
    expect(await outboxTemplates(t)).toEqual([
      { template: 'booking.moved_by_admin', user_id: customerId, params: { bookingId, moveId: moves[0]?.id } },
    ]);
  });

  it('dopo l\'inizio, motivo vuoto, stesso campo e stessa ora → errori (MODIFY_NOT_ALLOWED, INVALID_INPUT)', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup();
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const move = (input: { courtId?: string; startsAt?: Date; reason?: string; bookingId?: string }) =>
      adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Rete rotta', ...input });

    await expectDomainError(move({ reason: '  ' }), 'INVALID_INPUT');
    await expectDomainError(move({ reason: 'x'.repeat(501) }), 'INVALID_INPUT');
    await expectDomainError(move({ courtId: tennis1.id, startsAt: START }), 'INVALID_INPUT');
    await expectDomainError(move({ startsAt: rome('2026-11-04T18:10') }), 'SLOT_NOT_ON_GRID');
    await expectDomainError(move({ startsAt: rome('2026-11-03T09:00') }), 'SLOT_IN_PAST');
    await expectDomainError(move({ courtId: crypto.randomUUID() }), 'NOT_FOUND');
    await t.ownerDb.updateTable('courts').set({ active: false }).where('id', '=', tennis2.id).execute();
    await expectDomainError(move({}), 'COURT_INACTIVE');
    await t.ownerDb.updateTable('courts').set({ active: true }).where('id', '=', tennis2.id).execute();

    const reception = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(
      adminMoveBooking(ctx, reception, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Rete rotta' }),
      'FORBIDDEN',
    );
    await expectDomainError(
      adminMoveBooking(ctx, customerActor(customerId), { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Rete rotta' }),
      'FORBIDDEN',
    );
    const labelled = await insertBookingRow(t.ownerDb, { startsAt: START, courtName: 'Tennis 2', label: 'Corso' });
    await expectDomainError(move({ bookingId: labelled, courtId: tennis1.id, startsAt: rome('2026-11-05T18:00') }), 'INVALID_STATE');

    ctx.setNow(START);
    await expectDomainError(move({}), 'MODIFY_NOT_ALLOWED');
    expect(await rowOf(t, bookingId)).toMatchObject({ court_id: tennis1.id, starts_at: START });
    expect(await t.ownerDb.selectFrom('booking_moves').selectAll().execute()).toEqual([]);
  });

  it('sposta a qualsiasi quarto d\'ora (18:15), non fuori dai quarti (18:10)', async () => {
    const { t, ctx, admin, bookingId } = await setup();
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const move = (startsAt: Date) => adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt, reason: 'Rete rotta' });
    await expectDomainError(move(rome('2026-11-04T18:10')), 'SLOT_NOT_ON_GRID');
    const moved = await move(rome('2026-11-04T18:15'));
    expect(moved).toMatchObject({ id: bookingId, court_id: tennis2.id, starts_at: rome('2026-11-04T18:15'), ends_at: rome('2026-11-04T19:15') });
  });

  it('non sposta una prenotazione cancellata o con una multa', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, before(30));
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const cancelled = await insertBookingRow(t.ownerDb, { customerId, startsAt: START, state: 'late_cancelled' });
    const strike = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T20:00'), paymentState: 'unpaid_strike' });
    for (const bookingId of [cancelled, strike]) {
      await expectDomainError(
        adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Rete rotta' }),
        'INVALID_STATE',
      );
    }
    await expect(
      adminMoveBooking(ctx, admin, { bookingId: strike, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Rete rotta' }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE', message: 'Solo le prenotazioni da pagare o già pagate' });
  });

  it('in concorrenza con una nuova prenotazione sulla stessa fascia: ne vince una sola (SLOT_TAKEN)', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: rome('2026-11-02T10:00') });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const other = await insertCustomer(t.ownerDb);
    const target = rome('2026-11-04T18:00');
    const results = await Promise.allSettled([
      adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: target, reason: 'Rete rotta' }),
      createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis2.id, startsAt: target }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ name: 'DomainError', code: 'SLOT_TAKEN' });
    const active = await t.ownerDb.selectFrom('bookings').select('id').where('court_id', '=', tennis2.id).where('state', '=', 'active').execute();
    expect(active).toHaveLength(1);
  });
});

describe('cancellazione del cliente dopo uno spostamento dell\'admin', () => {
  it('il cliente cancella gratis la prenotazione spostata a meno di 2 ore, purché prima dell\'inizio', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup({ now: rome('2026-11-02T10:00') });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const target = rome('2026-11-04T18:00');
    await adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: target, reason: 'Rete rotta' });
    const actor = customerActor(customerId);

    ctx.setNow(target);
    await expectDomainError(cancelBooking(ctx, actor, bookingId), 'CANCEL_NOT_ALLOWED');
    ctx.setNow(new Date(target.getTime() - 30 * 60_000));
    const result = await cancelBooking(ctx, actor, bookingId);
    expect(result.kind).toBe('free');
    expect(result.booking).toMatchObject({ state: 'cancelled', payment_state: 'none', cancel_reason: 'cancelled' });

    // Una prenotazione non spostata, a meno di 2 ore, resta tardiva.
    const plain = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-04T19:00'), courtName: 'Tennis 1' });
    expect((await cancelBooking(ctx, actor, plain)).kind).toBe('late');
  });

  it('listCustomerBookings riporta adminNote, adminMove e cancellation \'free\' per la prenotazione spostata', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup({ now: rome('2026-11-02T10:00') });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    await adminMoveBooking(ctx, admin, { bookingId, courtId: tennis2.id, startsAt: rome('2026-11-04T18:00'), reason: 'Primo spostamento' });
    await adminMoveBooking(ctx, admin, { bookingId, courtId: calcio.id, startsAt: rome('2026-11-04T18:30'), reason: 'Rete rotta' });
    const cancelled = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await adminCancelBooking(ctx, admin, { bookingId: cancelled, reason: 'Campo allagato' });
    const plain = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-04T21:00') });

    const list = await listCustomerBookings(t.appDb, customerId, rome('2026-11-04T18:00'), 'upcoming');
    expect(list).toEqual([
      expect.objectContaining({
        id: bookingId, courtName: 'Calcio', cancellation: 'free', adminNote: null,
        adminMove: { reason: 'Rete rotta', fromCourtName: 'Tennis 2', fromStartsAt: rome('2026-11-04T18:00').toISOString() },
      }),
      expect.objectContaining({ id: plain, cancellation: 'free', adminNote: null, adminMove: null }),
      expect.objectContaining({
        id: cancelled, state: 'cancelled', cancellation: 'not_allowed', cancelReason: 'admin_cancelled', adminNote: 'Campo allagato', adminMove: null,
      }),
    ]);
  });
});

describe('releaseCourt («Libera il campo», M5)', () => {
  const during = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

  it('a partita in corso il campo è libero dal quarto d\'ora successivo; resta dovuta con il suo prezzo', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: during(25) }); // 18:25
    const released = await releaseCourt(ctx, admin, { bookingId });
    expect(released.ends_at.toISOString()).toBe(rome('2026-11-03T18:30').toISOString());
    expect(released.original_ends_at?.toISOString()).toBe(rome('2026-11-03T19:00').toISOString());
    expect(released).toMatchObject({ state: 'active', payment_state: 'due', price_cents: 1800 });
    const audit = await t.ownerDb.selectFrom('audit_log').select('action').where('entity_id', '=', bookingId).execute();
    expect(audit.map((a) => a.action)).toContain('booking.court_released');
  });

  it('esattamente su un quarto d\'ora libera dal quarto successivo', async () => {
    const { ctx, admin, bookingId } = await setup({ now: during(15) }); // 18:15
    const released = await releaseCourt(ctx, admin, { bookingId });
    expect(released.ends_at.toISOString()).toBe(rome('2026-11-03T18:30').toISOString());
  });

  it('chi subentra prenota il tempo liberato come una prenotazione normale', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: during(25) });
    await releaseCourt(ctx, admin, { bookingId });
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const other = await insertCustomer(t.ownerDb);
    const next = await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: rome('2026-11-03T18:30') });
    expect(next.starts_at.toISOString()).toBe(rome('2026-11-03T18:30').toISOString());
  });

  it('non pagata: lo strike arriva alla nuova fine, come per ogni partita finita', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup({ now: during(25) });
    await releaseCourt(ctx, admin, { bookingId });
    await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T18:31')));
    expect((await rowOf(t, bookingId)).payment_state).toBe('unpaid_strike');
    const strikes = await t.ownerDb.selectFrom('strikes').select('id').where('customer_id', '=', customerId).where('cleared_at', 'is', null).execute();
    expect(strikes).toHaveLength(1);
  });

  it('pagata: resta pagata e non riceve strike', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: during(25), paymentState: 'paid' });
    await releaseCourt(ctx, admin, { bookingId });
    await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T18:31')));
    expect((await rowOf(t, bookingId)).payment_state).toBe('paid');
  });

  it('prima dell\'inizio non si libera (vale la cancellazione straordinaria)', async () => {
    const { ctx, admin, bookingId } = await setup({ now: before(10) });
    await expectDomainError(releaseCourt(ctx, admin, { bookingId }), 'INVALID_STATE');
  });

  it('a meno di un quarto d\'ora dalla fine non c\'è niente da liberare', async () => {
    const { ctx, admin, bookingId } = await setup({ now: during(50) }); // 18:50: il quarto successivo è già la fine
    await expectDomainError(releaseCourt(ctx, admin, { bookingId }), 'INVALID_STATE');
  });

  it('si libera una volta sola', async () => {
    const { ctx, admin, bookingId } = await setup({ now: during(5) });
    await releaseCourt(ctx, admin, { bookingId });
    await expectDomainError(releaseCourt(ctx, admin, { bookingId }), 'INVALID_STATE');
  });

  it('solo l\'admin', async () => {
    const { t, ctx, admin, customerId, bookingId } = await setup({ now: during(5) });
    const staff = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(releaseCourt(ctx, staff, { bookingId }), 'FORBIDDEN');
    await expectDomainError(releaseCourt(ctx, customerActor(customerId), { bookingId }), 'FORBIDDEN');
    await expectDomainError(releaseCourt(ctx, admin, { bookingId: crypto.randomUUID() }), 'NOT_FOUND');
  });

  it('il database accetta original_ends_at solo da «Libera il campo» e poi blocca la fine', async () => {
    const { t, ctx, admin, bookingId } = await setup({ now: during(25) });
    await expect(
      t.appDb.updateTable('bookings').set({ original_ends_at: rome('2026-11-03T21:00') }).where('id', '=', bookingId).execute(),
    ).rejects.toThrow(/non si può liberare/);
    await releaseCourt(ctx, admin, { bookingId });
    await expect(
      t.appDb.updateTable('bookings').set({ ends_at: rome('2026-11-03T19:00') }).where('id', '=', bookingId).execute(),
    ).rejects.toThrow(/già liberato/);
  });
});
