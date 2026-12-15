import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { setCourtPrice } from '../courts/pricing.js';
import { registerPayment } from '../payments/service.js';
import { modifyBooking } from './modify.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const ctx = makeCtx(t.appDb, NOW);
  const customerId = await insertCustomer(t.ownerDb);
  const actor = customerActor(customerId);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
  const booking = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
  return { t, ctx, customerId, actor, tennis1, tennis2, booking };
}

async function stateOf(t: ReturnType<typeof db>, id: string) {
  return t.ownerDb.selectFrom('bookings').select(['state', 'payment_state', 'cancel_reason']).where('id', '=', id).executeTakeFirstOrThrow();
}

describe('modifyBooking', () => {
  it('sposta atomicamente con il prezzo attuale (D12)', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    await setCourtPrice(ctx, admin, tennis2.id, 2000);
    const moved = await modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') });
    expect(moved).toMatchObject({ state: 'active', court_id: tennis2.id, price_cents: 2000, rescheduled_from: booking.id });
    expect(await stateOf(t, booking.id)).toEqual({ state: 'cancelled', payment_state: 'none', cancel_reason: 'rescheduled' });
  });

  it('sposta a qualsiasi quarto d\'ora (18:15), non fuori dai quarti (18:10)', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T18:10') }), 'SLOT_NOT_ON_GRID');
    expect((await stateOf(t, booking.id)).state).toBe('active');
    const moved = await modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T18:15') });
    expect(moved).toMatchObject({ state: 'active', court_id: tennis2.id, starts_at: rome('2026-11-04T18:15'), ends_at: rome('2026-11-04T19:15') });
  });

  it('se la nuova fascia è occupata resta la vecchia prenotazione', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') });
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'SLOT_TAKEN');
    expect(await stateOf(t, booking.id)).toEqual({ state: 'active', payment_state: 'due', cancel_reason: null });
  });

  it("se la nuova fascia si sovrappone a un'altra prenotazione del cliente resta la vecchia", async () => {
    const { t, ctx, customerId, actor, tennis1, tennis2, booking } = await setup();
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-05T18:00') }), 'CUSTOMER_OVERLAP');
    expect((await stateOf(t, booking.id)).state).toBe('active');
  });

  it('con 3 prenotazioni attive si può comunque spostarne una', async () => {
    const { ctx, customerId, actor, tennis1, booking } = await setup();
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T18:00') });
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-05T18:00') });
    const moved = await modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis1.id, startsAt: rome('2026-11-06T18:00') });
    expect(moved.state).toBe('active');
  });

  it('sotto le 2 ore o se già pagata non si modifica', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    ctx.setNow(rome('2026-11-03T16:01'));
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'MODIFY_NOT_ALLOWED');
    ctx.setNow(NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    await registerPayment(ctx, reception, { bookingId: booking.id });
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'ALREADY_PAID');
  });

  it('un cliente non modifica prenotazioni altrui', async () => {
    const { t, ctx, tennis2, booking } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(modifyBooking(ctx, customerActor(other), { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'FORBIDDEN');
  });
});

describe('modifyBooking e scadenza della tessera', () => {
  it('lo spostamento del cliente verso una data dopo la scadenza è rifiutato e la prenotazione resta', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb, { cardValidUntil: '2026-11-05' });
    const actor = customerActor(customerId);
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const booking = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-05T18:00') });
    const attempt = modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis1.id, startsAt: rome('2026-11-06T18:00') });
    await expect(attempt).rejects.toMatchObject({ code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2026-11-05' } });
    expect(await stateOf(t, booking.id)).toEqual({ state: 'active', payment_state: 'due', cancel_reason: null });
  });
});
