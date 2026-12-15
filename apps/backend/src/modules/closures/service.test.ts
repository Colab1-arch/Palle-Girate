import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { createStandardBooking } from '../bookings/standard.js';
import { createClosure, listRefundsDue, refundClosedBooking } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  return {
    t,
    ctx: makeCtx(t.appDb, NOW),
    reception: await insertStaff(t.ownerDb, 'reception'),
    tennis1: await courtByName(t.ownerDb, 'Tennis 1'),
    customerId: await insertCustomer(t.ownerDb),
  };
}

describe('createClosure', () => {
  it('annulla solo le prenotazioni attive sovrapposte, senza debiti, e notifica', async () => {
    const { t, ctx, reception, tennis1, customerId } = await setup();
    const inRange = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T15:00') });
    const paid = await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), startsAt: rome('2026-11-03T16:00'), paymentState: 'paid' });
    const outside = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T19:00') });
    const cancelled = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T17:00'), state: 'cancelled', paymentState: 'none' });
    const otherCourt = await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), courtName: 'Tennis 2', startsAt: rome('2026-11-03T15:00') });

    const result = await createClosure(ctx, reception, {
      courtId: tennis1.id, startsAt: rome('2026-11-03T14:30'), endsAt: rome('2026-11-03T18:00'), reason: 'Rete rotta',
    });
    expect(result.cancelledBookingIds.sort()).toEqual([inRange, paid].sort());
    expect(result.refundsDue).toEqual([paid]);

    const states = await t.ownerDb.selectFrom('bookings').select(['id', 'state', 'payment_state']).execute();
    const byId = new Map(states.map((s) => [s.id, [s.state, s.payment_state]]));
    expect(byId.get(inRange)).toEqual(['closure_cancelled', 'none']);
    expect(byId.get(paid)).toEqual(['closure_cancelled', 'paid']);
    expect(byId.get(outside)).toEqual(['active', 'due']);
    expect(byId.get(cancelled)).toEqual(['cancelled', 'none']);
    expect(byId.get(otherCourt)).toEqual(['active', 'due']);

    const outbox = await t.ownerDb.selectFrom('notification_outbox').select(['channel', 'template']).orderBy('channel').execute();
    expect(outbox).toEqual([
      { channel: 'customer', template: 'booking.closure_cancelled' },
      { channel: 'customer', template: 'booking.closure_cancelled' },
      { channel: 'staff', template: 'staff.closure' },
    ]);
  });

  it('dopo la chiusura le nuove prenotazioni nell\'intervallo sono rifiutate', async () => {
    const { ctx, reception, tennis1, customerId } = await setup();
    await createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T14:00'), endsAt: rome('2026-11-04T08:00'), reason: 'Lavori' });
    await expectDomainError(
      createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T20:00') }),
      'COURT_CLOSED',
    );
    await createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T08:00') });
  });

  it('validazioni e permessi', async () => {
    const { ctx, reception, tennis1, customerId } = await setup();
    await expectDomainError(
      createClosure(ctx, customerActor(customerId), { courtId: tennis1.id, startsAt: rome('2026-11-03T14:00'), endsAt: rome('2026-11-03T15:00'), reason: 'x' }),
      'FORBIDDEN',
    );
    await expectDomainError(
      createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T15:00'), endsAt: rome('2026-11-03T15:00'), reason: 'x' }),
      'INVALID_INPUT',
    );
    await expectDomainError(
      createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-01T08:00'), endsAt: rome('2026-11-02T09:00'), reason: 'x' }),
      'INVALID_INPUT',
    );
    await expectDomainError(
      createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T14:00'), endsAt: rome('2026-11-03T15:00'), reason: '   ' }),
      'INVALID_INPUT',
    );
  });
});

describe('rimborsi dopo una chiusura', () => {
  it('elenco dei rimborsi da effettuare e registrazione del rimborso', async () => {
    const { t, ctx, reception, tennis1, customerId } = await setup();
    const paid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T16:00'), paymentState: 'paid', priceCents: 1800 });
    await createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T08:00'), endsAt: rome('2026-11-03T23:00'), reason: 'Allagamento' });
    expect(await listRefundsDue(t.appDb)).toEqual([
      { bookingId: paid, customerId, priceCents: 1800, startsAt: rome('2026-11-03T16:00'), cancelReason: 'closure' },
    ]);
    const refundId = await refundClosedBooking(ctx, reception, { bookingId: paid });
    const refund = await t.ownerDb.selectFrom('payments').selectAll().where('id', '=', refundId).executeTakeFirstOrThrow();
    expect(refund).toMatchObject({ kind: 'refund', amount_cents: 1800 });
    expect(await listRefundsDue(t.appDb)).toEqual([]);
    await expectDomainError(refundClosedBooking(ctx, reception, { bookingId: paid }), 'INVALID_STATE');
  });
});
