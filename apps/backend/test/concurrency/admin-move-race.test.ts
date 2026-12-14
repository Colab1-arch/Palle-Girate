import type { Kysely } from 'kysely';
import { describe, expect, it } from 'vitest';
import type { Database } from '../../src/db/database.js';
import { registerPayment, voidPayment } from '../../src/modules/payments/service.js';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

/**
 * Simula uno spostamento straordinario in corso: tiene il lock del cliente (come adminMoveBooking, che lo prende dopo
 * i campi) e cambia il campo della prenotazione. Chi ha già letto il campo vecchio lo blocca, poi attende il cliente.
 */
async function whileMoving(ownerDb: Kysely<Database>, customerId: string, bookingId: string, run: () => Promise<unknown>): Promise<{ pending: Promise<unknown> }> {
  const tennis2 = await courtByName(ownerDb, 'Tennis 2');
  const trx = await ownerDb.startTransaction().execute();
  let open = true;
  let pending: Promise<unknown> | undefined;
  try {
    await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
    await trx.updateTable('bookings').set({ court_id: tennis2.id }).where('id', '=', bookingId).execute();
    pending = run();
    pending.catch(() => undefined);
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    open = false;
    return { pending };
  } finally {
    if (open) {
      await trx.rollback().execute();
      await pending?.catch(() => undefined);
    }
  }
}

describe('concorrenza: spostamento straordinario durante la cassa', () => {
  it('incasso su una prenotazione spostata dopo la lettura del campo: rifiutato, nessun pagamento', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const bookingId = await insertBookingRow(ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const reception = await insertStaff(ownerDb, 'reception');
    const { pending } = await whileMoving(ownerDb, customerId, bookingId, () => registerPayment(makeCtx(appDb, NOW), reception, { bookingId }));
    await expectDomainError(pending, 'INVALID_STATE');
    expect(await ownerDb.selectFrom('payments').selectAll().execute()).toEqual([]);
    // Riprovando, il campo letto è quello nuovo e l'incasso riesce.
    await registerPayment(makeCtx(appDb, NOW), reception, { bookingId });
  });

  it('annullamento di un pagamento su una prenotazione spostata dopo la lettura del campo: rifiutato', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const bookingId = await insertBookingRow(ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const { paymentId } = await registerPayment(makeCtx(appDb, NOW), await insertStaff(ownerDb, 'reception'), { bookingId });
    const admin = await insertStaff(ownerDb, 'admin');
    const { pending } = await whileMoving(ownerDb, customerId, bookingId, () => voidPayment(makeCtx(appDb, NOW), admin, { paymentId, reason: 'Errore' }));
    await expectDomainError(pending, 'INVALID_STATE');
    const payment = await ownerDb.selectFrom('payments').select('voided_at').where('id', '=', paymentId).executeTakeFirstOrThrow();
    expect(payment.voided_at).toBeNull();
  });
});
