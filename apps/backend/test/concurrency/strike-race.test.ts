import { describe, expect, it } from 'vitest';
import { processEndedSlots } from '../../src/modules/strikes/end-of-slot.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();

describe('concorrenza: pagamento contro job di fine fascia', () => {
  it('pagamento confermato mentre il job attende il lock del cliente: nessuno strike', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const reception = await insertStaff(ownerDb, 'reception');
    const booking = await insertBookingRow(ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
    await trx.insertInto('payments').values({
      booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: reception.id, received_at: rome('2026-11-03T18:59'),
    }).execute();
    await trx.updateTable('bookings').set({ payment_state: 'paid' }).where('id', '=', booking).execute();

    const pending = processEndedSlots(makeCtx(appDb, rome('2026-11-03T19:00')));
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    expect(await pending).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0, failedBookingIds: [], failures: [] });
    expect(await ownerDb.selectFrom('strikes').select('id').execute()).toHaveLength(0);
  });
});
