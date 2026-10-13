import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { registerPayment } from '../payments/service.js';
import { cancelBooking } from './cancel.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const START = rome('2026-11-03T18:00');
const before = (minutes: number) => new Date(START.getTime() - minutes * 60_000);

async function bookedAt(now: Date, courtName: 'Tennis 1' | 'Tennis 2' = 'Tennis 1') {
  const t = db();
  const ctx = makeCtx(t.appDb, rome('2026-11-02T10:00'));
  const customerId = await insertCustomer(t.ownerDb);
  const tennis1 = await courtByName(t.ownerDb, courtName);
  const booking = await createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: START });
  ctx.setNow(now);
  return { t, ctx, customerId, tennis1, booking, actor: customerActor(customerId) };
}

describe('cancelBooking', () => {
  it('esattamente 2 ore prima: gratuita e il campo torna libero', async () => {
    const { t, ctx, tennis1, booking, actor } = await bookedAt(before(120));
    const result = await cancelBooking(ctx, actor, booking.id);
    expect(result.kind).toBe('free');
    expect(result.booking).toMatchObject({ state: 'cancelled', payment_state: 'none', cancel_reason: 'cancelled' });
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: START });
  });

  it('meno di 2 ore prima: tardiva, importo dovuto, campo libero, non conta più nel limite', async () => {
    const { t, ctx, customerId, tennis1, booking, actor } = await bookedAt(before(119));
    const result = await cancelBooking(ctx, actor, booking.id);
    expect(result.kind).toBe('late');
    expect(result.booking).toMatchObject({ state: 'late_cancelled', payment_state: 'due' });
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: START });
    for (const day of ['04', '05', '06']) {
      await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${day}T18:00`) });
    }
    const templates = await t.ownerDb.selectFrom('notification_outbox').select('template').where('user_id', '=', customerId).execute();
    expect(templates.map((r) => r.template)).toContain('booking.late_cancelled');
  });

  it("dopo l'inizio non si cancella; una prenotazione cancellata non si ricancella", async () => {
    const started = await bookedAt(START);
    await expectDomainError(cancelBooking(started.ctx, started.actor, started.booking.id), 'CANCEL_NOT_ALLOWED');
    const fresh = await bookedAt(before(300), 'Tennis 2');
    await cancelBooking(fresh.ctx, fresh.actor, fresh.booking.id);
    await expectDomainError(cancelBooking(fresh.ctx, fresh.actor, fresh.booking.id), 'INVALID_STATE');
  });

  it('un cliente non cancella prenotazioni altrui', async () => {
    const { t, ctx, booking } = await bookedAt(before(300));
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(cancelBooking(ctx, customerActor(other), booking.id), 'FORBIDDEN');
  });

  it('prenotazione pagata: il cliente no; la reception rimborsa se gratuita, non rimborsa se tardiva (A1)', async () => {
    const free = await bookedAt(before(300));
    const reception = await insertStaff(free.t.ownerDb, 'reception');
    await registerPayment(free.ctx, reception, { bookingId: free.booking.id });
    await expectDomainError(cancelBooking(free.ctx, free.actor, free.booking.id), 'ALREADY_PAID');
    const refunded = await cancelBooking(free.ctx, reception, free.booking.id);
    expect(refunded.booking).toMatchObject({ state: 'cancelled', payment_state: 'none' });
    expect(refunded.refundId).not.toBeNull();
    const refund = await free.t.ownerDb.selectFrom('payments').selectAll().where('id', '=', refunded.refundId ?? '').executeTakeFirstOrThrow();
    expect(refund).toMatchObject({ kind: 'refund', amount_cents: 1800, received_by: reception.id });

    const late = await bookedAt(before(60));
    const reception2 = await insertStaff(late.t.ownerDb, 'reception');
    await registerPayment(late.ctx, reception2, { bookingId: late.booking.id });
    const kept = await cancelBooking(late.ctx, reception2, late.booking.id);
    expect(kept.booking).toMatchObject({ state: 'late_cancelled', payment_state: 'paid' });
    expect(kept.refundId).toBeNull();
  });
});
