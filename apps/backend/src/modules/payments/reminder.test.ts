import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome, testCipher,
} from '../../../test/helpers/fixtures.js';
import { getCustomerOverview } from '../customers/queries.js';
import { listUnpaid } from '../bookings/queries.js';
import { waiveBookingDebt } from '../strikes/service.js';
import { clearPaymentReminderIfSettled, sendPaymentReminder } from './reminder.js';
import { registerPayment, settleAllDebts } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const LATER = rome('2026-11-02T12:00');

async function setup() {
  const t = db();
  const admin = await insertStaff(t.ownerDb, 'admin');
  const reception = await insertStaff(t.ownerDb, 'reception');
  const customerId = await insertCustomer(t.ownerDb);
  const fineA = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 1800 });
  const fineB = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-31T18:00'), paymentState: 'unpaid_strike', priceCents: 1000 });
  await insertStrikeRow(t.ownerDb, customerId, { bookingId: fineA });
  await insertStrikeRow(t.ownerDb, customerId, { bookingId: fineB });
  const reminderAt = async () =>
    (await t.ownerDb.selectFrom('customers').select('payment_reminder_at').where('user_id', '=', customerId).executeTakeFirstOrThrow()).payment_reminder_at;
  return { t, ctx: makeCtx(t.appDb, NOW), admin, reception, customerId, fineA, fineB, reminderAt };
}

describe('avviso di pagamento', () => {
  it('con un debito l\'avviso salva la data; premere di nuovo la aggiorna', async () => {
    const { t, ctx, admin, customerId, reminderAt } = await setup();
    expect(await sendPaymentReminder(ctx, admin, customerId)).toEqual({ remindedAt: NOW.toISOString() });
    expect((await reminderAt())?.toISOString()).toBe(NOW.toISOString());
    expect(await sendPaymentReminder(makeCtx(t.appDb, LATER), admin, customerId)).toEqual({ remindedAt: LATER.toISOString() });
    expect((await reminderAt())?.toISOString()).toBe(LATER.toISOString());
    const audit = await t.ownerDb.selectFrom('audit_log').select('details').where('action', '=', 'customer.payment_reminded').execute();
    expect(audit).toHaveLength(2);
    expect(audit[0]?.details).toEqual({ totalCents: 2800 });
  });

  it('senza debito è rifiutato con PAYMENT_NOT_DUE', async () => {
    const { t, ctx, admin } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(sendPaymentReminder(ctx, admin, other), 'PAYMENT_NOT_DUE');
  });

  it('solo l\'admin: la reception riceve FORBIDDEN', async () => {
    const { ctx, reception, customerId } = await setup();
    await expectDomainError(sendPaymentReminder(ctx, reception, customerId), 'FORBIDDEN');
  });

  it('l\'overview riporta importo e prenotazioni interessate', async () => {
    const { t, ctx, admin, customerId, fineA, fineB } = await setup();
    expect((await getCustomerOverview(t.appDb, testCipher, customerId, NOW)).paymentReminder).toBeNull();
    await sendPaymentReminder(ctx, admin, customerId);
    const { paymentReminder } = await getCustomerOverview(t.appDb, testCipher, customerId, NOW);
    expect(paymentReminder).toEqual({
      remindedAt: NOW.toISOString(),
      totalCents: 2800,
      bookings: [
        { id: fineA, courtName: 'Tennis 1', startsAt: rome('2026-10-30T18:00').toISOString(), priceCents: 1800 },
        { id: fineB, courtName: 'Tennis 1', startsAt: rome('2026-10-31T18:00').toISOString(), priceCents: 1000 },
      ],
    });
  });

  it('dopo «Salda tutto» l\'avviso sparisce (payment_reminder_at nullo)', async () => {
    const { ctx, admin, reception, customerId, reminderAt } = await setup();
    await sendPaymentReminder(ctx, admin, customerId);
    await settleAllDebts(ctx, reception, customerId);
    expect(await reminderAt()).toBeNull();
  });

  it('dopo il pagamento di una sola multa su due l\'avviso resta', async () => {
    const { ctx, admin, reception, customerId, fineA, fineB, reminderAt } = await setup();
    await sendPaymentReminder(ctx, admin, customerId);
    await registerPayment(ctx, reception, { bookingId: fineA });
    expect(await reminderAt()).not.toBeNull();
    await registerPayment(ctx, reception, { bookingId: fineB });
    expect(await reminderAt()).toBeNull();
  });

  it('il condono dell\'ultimo debito toglie l\'avviso', async () => {
    const { ctx, admin, customerId, fineA, fineB, reminderAt } = await setup();
    await sendPaymentReminder(ctx, admin, customerId);
    await waiveBookingDebt(ctx, admin, { bookingId: fineA, note: 'Errore' });
    expect(await reminderAt()).not.toBeNull();
    await waiveBookingDebt(ctx, admin, { bookingId: fineB, note: 'Errore' });
    expect(await reminderAt()).toBeNull();
  });

  it('la lista dei non pagati riporta remindedAt per il cliente e null per le prenotazioni con etichetta', async () => {
    const { t, ctx, admin, customerId } = await setup();
    await insertBookingRow(t.ownerDb, { startsAt: rome('2026-10-29T18:00'), paymentState: 'unpaid_strike' });
    await sendPaymentReminder(ctx, admin, customerId);
    const list = await listUnpaid(t.appDb, NOW);
    expect(list.filter((e) => e.customerId === customerId).map((e) => e.remindedAt)).toEqual([NOW.toISOString(), NOW.toISOString()]);
    expect(list.filter((e) => e.customerId === null).map((e) => e.remindedAt)).toEqual([null]);
  });

  it('clearPaymentReminderIfSettled non tocca l\'avviso con debito aperto', async () => {
    const { t, ctx, admin, customerId, reminderAt } = await setup();
    await sendPaymentReminder(ctx, admin, customerId);
    await t.appDb.transaction().execute((trx) => clearPaymentReminderIfSettled(trx, customerId));
    expect(await reminderAt()).not.toBeNull();
  });
});
