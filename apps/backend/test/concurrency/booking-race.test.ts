import { describe, expect, it } from 'vitest';
import type { DomainError } from '../../src/domain/errors.js';
import { createStandardBooking } from '../../src/modules/bookings/standard.js';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStrikeRow, makeCtx, rome, type CourtName } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function codesOf(results: PromiseSettledResult<unknown>[]): string[] {
  return results
    .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    .map((r) => (r.reason as DomainError).code)
    .sort();
}

describe('concorrenza: doppie prenotazioni (priorità 1)', () => {
  it('20 clienti sulla stessa fascia: ne vince esattamente uno (5 round)', async () => {
    const { ownerDb, appDb } = db();
    const ctx = makeCtx(appDb, NOW);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');
    for (const hour of ['10', '11', '12', '13', '14']) {
      const customers = await Promise.all(Array.from({ length: 20 }, () => insertCustomer(ownerDb)));
      const startsAt = rome(`2026-11-03T${hour}:00`);
      const results = await Promise.allSettled(
        customers.map((id) => createStandardBooking(ctx, customerActor(id), { customerId: id, courtId: tennis1.id, startsAt })),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(codesOf(results)).toEqual(Array<string>(19).fill('SLOT_TAKEN'));
    }
    const active = await ownerDb.selectFrom('bookings').select('id').where('court_id', '=', tennis1.id).where('state', '=', 'active').execute();
    expect(active).toHaveLength(5);
  });
});

describe('concorrenza: limiti per cliente (priorità 2)', () => {
  it('6 richieste parallele dello stesso cliente: ne passano esattamente 3', async () => {
    const { ownerDb, appDb } = db();
    const ctx = makeCtx(appDb, NOW);
    const customerId = await insertCustomer(ownerDb);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');
    const days = ['03', '04', '05', '06', '07', '08'];
    const results = await Promise.allSettled(
      days.map((d) => createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${d}T18:00`) })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(codesOf(results)).toEqual(['BOOKING_LIMIT_REACHED', 'BOOKING_LIMIT_REACHED', 'BOOKING_LIMIT_REACHED']);
  });

  it('stessa ora su 4 campi diversi in parallelo: ne passa una sola', async () => {
    const { ownerDb, appDb } = db();
    const ctx = makeCtx(appDb, NOW);
    const customerId = await insertCustomer(ownerDb);
    const names: CourtName[] = ['Tennis 1', 'Tennis 2', 'Canestro', 'Bocce'];
    const courts = await Promise.all(names.map((n) => courtByName(ownerDb, n)));
    const results = await Promise.allSettled(
      courts.map((c) => createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: c.id, startsAt: rome('2026-11-03T18:00') })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(codesOf(results)).toEqual(['CUSTOMER_OVERLAP', 'CUSTOMER_OVERLAP', 'CUSTOMER_OVERLAP']);
  });
});

describe('concorrenza: blocco durante la prenotazione (priorità 4)', () => {
  it('il secondo strike viene confermato mentre la prenotazione attende: prenotazione rifiutata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    await insertStrikeRow(ownerDb, customerId);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    let open = true;
    let pending: Promise<unknown> | undefined;
    try {
      await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
      await trx.insertInto('strikes').values({ customer_id: customerId, kind: 'manual', reason: 'concorrenza' }).execute();

      pending = createStandardBooking(makeCtx(appDb, NOW), customerActor(customerId), {
        customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00'),
      });
      await waitForLockWaiters(ownerDb);
      await trx.commit().execute();
      open = false;
      await expectDomainError(pending, 'STRIKE_BLOCKED');
    } finally {
      if (open) await trx.rollback().execute();
      await pending?.catch(() => undefined);
    }
  });

  it('la tessera viene bloccata mentre la prenotazione attende: prenotazione rifiutata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    let open = true;
    let pending: Promise<unknown> | undefined;
    try {
      await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
      await trx.updateTable('cards').set({ status: 'blocked', block_reason: 'lost' }).where('customer_id', '=', customerId).execute();

      pending = createStandardBooking(makeCtx(appDb, NOW), customerActor(customerId), {
        customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00'),
      });
      await waitForLockWaiters(ownerDb);
      await trx.commit().execute();
      open = false;
      await expectDomainError(pending, 'CARD_NOT_ACTIVE');
    } finally {
      if (open) await trx.rollback().execute();
      await pending?.catch(() => undefined);
    }
  });
});
