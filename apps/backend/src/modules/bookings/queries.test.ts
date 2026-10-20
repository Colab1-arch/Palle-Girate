import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, rome } from '../../../test/helpers/fixtures.js';
import { listAgenda, listUnpaid } from './queries.js';

const db = useTestDatabase();

describe('query del gestionale', () => {
  it('agenda del giorno locale con nome cliente e tessera', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-03T08:00') });
    const other = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId: other, courtName: 'Calcio', startsAt: rome('2026-11-03T22:00'), minutes: 60 });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-04T00:30'), minutes: 60 });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-03T12:00'), state: 'cancelled', paymentState: 'none' });
    const agenda = await listAgenda(t.appDb, '2026-11-03');
    expect(agenda.map((a) => [a.courtName, a.customerName])).toEqual([
      ['Tennis 1', expect.stringMatching(/^Mario Rossi/) as unknown],
      ['Calcio', expect.stringMatching(/^Mario Rossi/) as unknown],
    ]);
    expect(agenda[0]?.cardNumber).toMatch(/^[0-9A-Z]{10}$/);
  });

  it('non pagate: fasce finite ancora dovute, multe e cancellazioni tardive', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const ended = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-02T08:00') });
    const fine = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T08:00'), paymentState: 'unpaid_strike' });
    const late = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-02T11:00'), state: 'late_cancelled' });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-02T15:00') });
    const unpaid = await listUnpaid(t.appDb, rome('2026-11-02T10:00'));
    expect(unpaid.map((u) => u.bookingId).sort()).toEqual([ended, fine, late].sort());
  });
});
