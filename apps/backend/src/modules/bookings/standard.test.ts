import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { setCourtPrice } from '../courts/pricing.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00'); // lunedì

async function setup(options: Parameters<typeof insertCustomer>[1] = {}) {
  const t = db();
  const customerId = await insertCustomer(t.ownerDb, options);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  return { t, ctx: makeCtx(t.appDb, NOW), customerId, actor: customerActor(customerId), tennis1 };
}

describe('createStandardBooking', () => {
  it('prenota una fascia libera: stato, prezzo, fine, audit e notifiche', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const booking = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    expect(booking).toMatchObject({
      state: 'active', payment_state: 'due', kind: 'standard', price_cents: 1800, customer_id: customerId, created_by: customerId,
    });
    expect(booking.ends_at.toISOString()).toBe(rome('2026-11-03T19:00').toISOString());
    const audit = await t.ownerDb.selectFrom('audit_log').select('action').where('entity_id', '=', booking.id).execute();
    expect(audit).toEqual([{ action: 'booking.created' }]);
    const outbox = await t.ownerDb.selectFrom('notification_outbox').select(['channel', 'template', 'user_id', 'params']).orderBy('channel').execute();
    expect(outbox).toEqual([
      { channel: 'customer', template: 'booking.confirmed', user_id: customerId, params: { bookingId: booking.id } },
      { channel: 'staff', template: 'staff.booking_created', user_id: null, params: { bookingId: booking.id } },
    ]);
  });

  it('conserva il prezzo della conferma anche se il prezzo cambia dopo (priorità 3)', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const first = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    const admin = await insertStaff(t.ownerDb, 'admin');
    ctx.setNow(new Date(NOW.getTime() + 60_000));
    await setCourtPrice(ctx, admin, tennis1.id, 2500);
    const second = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T18:00') });
    const reread = await t.ownerDb.selectFrom('bookings').select('price_cents').where('id', '=', first.id).executeTakeFirstOrThrow();
    expect([reread.price_cents, second.price_cents]).toEqual([1800, 2500]);
  });

  it('tessera non attivata, tessera bloccata, 2 strike, account in cancellazione (priorità 4)', async () => {
    const cases: Array<[Parameters<typeof insertCustomer>[1], string]> = [
      [{ cardStatus: 'pending' }, 'CARD_NOT_ACTIVE'],
      [{ cardStatus: 'blocked' }, 'CARD_NOT_ACTIVE'],
      [{ status: 'deletion_pending' }, 'ACCOUNT_NOT_ACTIVE'],
    ];
    for (const [options, code] of cases) {
      const { ctx, customerId, actor, tennis1 } = await setup(options);
      await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), code);
    }
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    await insertStrikeRow(t.ownerDb, customerId);
    await insertStrikeRow(t.ownerDb, customerId);
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'STRIKE_BLOCKED');
    const count = await t.ownerDb.selectFrom('bookings').select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow();
    expect(count.n).toBe('0');
  });

  it('M1: inizi ogni 15 minuti; ogni partita finisce entro le 23:00', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    for (const [courtId, local] of [
      [tennis1.id, '2026-11-03T18:10'], [tennis1.id, '2026-11-03T22:15'], [tennis1.id, '2026-11-03T23:00'], [tennis1.id, '2026-11-03T07:45'],
      [calcio.id, '2026-11-03T21:45'],
    ] as const) {
      await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId, startsAt: rome(local) }), 'SLOT_NOT_ON_GRID');
    }
    const last = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T22:00') });
    expect(last.ends_at.toISOString()).toBe(rome('2026-11-03T23:00').toISOString());
    const quarter = await createStandardBooking(ctx, actor, { customerId, courtId: calcio.id, startsAt: rome('2026-11-04T18:15') });
    expect(quarter.ends_at.toISOString()).toBe(rome('2026-11-04T19:45').toISOString());
    const lastCalcio = await createStandardBooking(ctx, actor, { customerId, courtId: calcio.id, startsAt: rome('2026-11-05T21:30') });
    expect(lastCalcio.ends_at.toISOString()).toBe(rome('2026-11-05T23:00').toISOString());
  });

  it('M1: i buchi tra le prenotazioni si accettano, le sovrapposizioni no', async () => {
    const { t, ctx, actor, customerId, tennis1 } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T18:00') });
    await expectDomainError(
      createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: rome('2026-11-04T18:45') }),
      'SLOT_TAKEN',
    );
    const after = await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: rome('2026-11-04T19:15') });
    expect(after.starts_at.toISOString()).toBe(rome('2026-11-04T19:15').toISOString());
  });

  it('niente passato; orizzonte di 14 giorni con limite incluso', async () => {
    const { ctx, customerId, actor, tennis1 } = await setup();
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-02T09:00') }), 'SLOT_IN_PAST');
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-02T10:00') }), 'SLOT_IN_PAST');
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-16T10:00') });
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-16T11:00') }), 'SLOT_OUTSIDE_HORIZON');
  });

  it('limite 3 in 14 giorni: contano solo le attive future standard', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00') }); // giocata
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00'), state: 'late_cancelled' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-06T18:00'), state: 'cancelled', paymentState: 'none' });
    await insertBookingRow(t.ownerDb, { customerId, kind: 'special', startsAt: rome('2026-11-07T18:00') });
    for (const day of ['03', '04', '05']) {
      await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${day}T20:00`) });
    }
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-06T20:00') }), 'BOOKING_LIMIT_REACHED');
  });

  it('fascia già presa da altri; fascia sovrapposta dello stesso cliente su altro sport', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'SLOT_TAKEN');
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    await createStandardBooking(ctx, actor, { customerId, courtId: calcio.id, startsAt: rome('2026-11-04T18:30') });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'CUSTOMER_OVERLAP');
  });

  it('campo disattivato o chiuso', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    await t.ownerDb.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-03T14:00'), ends_at: rome('2026-11-03T18:30'), reason: 'Manutenzione', created_by: admin.id,
    }).execute();
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'COURT_CLOSED');
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T19:00') });
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    await t.ownerDb.updateTable('courts').set({ active: false }).where('id', '=', bocce.id).execute();
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: bocce.id, startsAt: rome('2026-11-04T18:00') }), 'COURT_INACTIVE');
  });

  it('il cliente prenota solo per sé; la reception per conto di un cliente', async () => {
    const { t, ctx, customerId, tennis1 } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(createStandardBooking(ctx, customerActor(other), { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'FORBIDDEN');
    const reception = await insertStaff(t.ownerDb, 'reception');
    const booking = await createStandardBooking(ctx, reception, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    expect(booking.created_by).toBe(reception.id);
  });
});

describe('createStandardBooking e scadenza della tessera', () => {
  const BEFORE_EXPIRY = rome('2027-12-10T10:00');

  async function expiringCustomer(cardValidUntil: string, now: Date) {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb, { cardValidUntil });
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    return { t, ctx: makeCtx(t.appDb, now), customerId, actor: customerActor(customerId), tennis1 };
  }

  it('si prenota la partita del giorno di scadenza alle 21:00', async () => {
    const { ctx, customerId, actor, tennis1 } = await expiringCustomer('2027-12-13', BEFORE_EXPIRY);
    const booking = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2027-12-13T21:00') });
    expect(booking.state).toBe('active');
  });

  it('una partita il giorno dopo la scadenza → CARD_EXPIRES_BEFORE_SLOT con details.validUntil', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await expiringCustomer('2027-12-13', BEFORE_EXPIRY);
    const attempt = createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2027-12-14T09:00') });
    await expect(attempt).rejects.toMatchObject({ code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2027-12-13' } });
    const count = await t.ownerDb.selectFrom('bookings').select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow();
    expect(count.n).toBe('0');
  });

  it('con tessera scaduta la prenotazione è rifiutata con CARD_EXPIRED, prima di ogni altro controllo sullo slot', async () => {
    // La fascia è valida e libera, ma è anche dopo la scadenza: vince CARD_EXPIRED, non CARD_EXPIRES_BEFORE_SLOT.
    const { ctx, customerId, actor, tennis1 } = await expiringCustomer('2026-11-01', NOW);
    const attempt = createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    await expect(attempt).rejects.toMatchObject({ code: 'CARD_EXPIRED', details: { validUntil: '2026-11-01' } });
  });
});
