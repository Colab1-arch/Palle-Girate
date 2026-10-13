import { describe, expect, it } from 'vitest';
import { createStandardBooking } from '../../src/modules/bookings/standard.js';
import { createClosure } from '../../src/modules/closures/service.js';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('concorrenza: chiusure contro prenotazioni', () => {
  it('prenotazione in attesa mentre si registra una chiusura: viene rifiutata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const admin = await insertStaff(ownerDb, 'admin');
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('courts').select('id').where('id', '=', tennis1.id).forUpdate().execute();
    await trx.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-03T08:00'), ends_at: rome('2026-11-03T23:00'), reason: 'Lavori', created_by: admin.id,
    }).execute();

    const pending = createStandardBooking(makeCtx(appDb, NOW), customerActor(customerId), {
      customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00'),
    });
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    await expectDomainError(pending, 'COURT_CLOSED');
  });

  it('chiusura in attesa mentre si inserisce una prenotazione: la prenotazione viene annullata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const reception = await insertStaff(ownerDb, 'reception');
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    // Simula una prenotazione in corso con lo stesso lock del percorso di produzione (FOR NO KEY UPDATE).
    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('courts').select('id').where('id', '=', tennis1.id).forNoKeyUpdate().execute();
    const { id } = await trx.insertInto('bookings').values({
      court_id: tennis1.id, customer_id: customerId, kind: 'standard',
      starts_at: rome('2026-11-03T18:00'), ends_at: rome('2026-11-03T19:00'), price_cents: 1800,
    }).returning('id').executeTakeFirstOrThrow();

    const pending = createClosure(makeCtx(appDb, NOW), reception, {
      courtId: tennis1.id, startsAt: rome('2026-11-03T08:00'), endsAt: rome('2026-11-03T23:00'), reason: 'Lavori',
    });
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    const result = await pending;
    expect(result.cancelledBookingIds).toEqual([id]);
  });
});
