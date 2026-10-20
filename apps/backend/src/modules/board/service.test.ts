import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, expectDomainError, insertBookingRow, insertCustomer, insertStaff, rome } from '../../../test/helpers/fixtures.js';
import { getAvailability } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function statusesOf(courts: Awaited<ReturnType<typeof getAvailability>>, name: string) {
  const court = courts.find((c) => c.name === name);
  return court?.days[0]?.slots.map((s) => s.status) ?? [];
}

describe('getAvailability', () => {
  it('passato, libero, prenotato (anche su più fasce) e chiuso', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T12:00') });
    await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), courtName: 'Tennis 1', startsAt: rome('2026-11-02T15:00'), minutes: 180 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T20:00'), state: 'cancelled', paymentState: 'none' });
    const admin = await insertStaff(t.ownerDb, 'admin');
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    await t.ownerDb.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-02T21:00'), ends_at: rome('2026-11-02T23:00'), reason: 'Manutenzione', created_by: admin.id,
    }).execute();
    const courts = await getAvailability(t.appDb, { from: '2026-11-02', days: 1 }, NOW);
    expect(courts.map((c) => c.name)).toEqual(['Calcio', 'Tennis 1', 'Tennis 2', 'Canestro', 'Bocce']);
    expect(statusesOf(courts, 'Tennis 1')).toEqual([
      'past', 'past', 'past', 'free', 'booked', 'free', 'free', 'booked', 'booked', 'booked', 'free', 'free', 'free', 'closed', 'closed',
    ]);
    expect(statusesOf(courts, 'Tennis 2').filter((s) => s === 'free')).toHaveLength(12);
    expect(courts.find((c) => c.name === 'Calcio')?.priceCents).toBe(6000);
  });

  it('un campo disattivato risulta chiuso', async () => {
    const t = db();
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    await t.ownerDb.updateTable('courts').set({ active: false }).where('id', '=', bocce.id).execute();
    const courts = await getAvailability(t.appDb, { from: '2026-11-03', days: 1 }, NOW);
    expect(new Set(statusesOf(courts, 'Bocce'))).toEqual(new Set(['closed']));
  });

  it('intervallo: da oggi a oggi+14; massimo 15 giorni', async () => {
    const t = db();
    expect((await getAvailability(t.appDb, { from: '2026-11-02', days: 15 }, NOW))[0]?.days).toHaveLength(15);
    expect((await getAvailability(t.appDb, { from: '2026-11-16', days: 1 }, NOW))[0]?.days[0]?.date).toBe('2026-11-16');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-01', days: 1 }, NOW), 'INVALID_INPUT');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-17', days: 1 }, NOW), 'INVALID_INPUT');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-02', days: 16 }, NOW), 'INVALID_INPUT');
  });

  it('giorno del cambio d\'ora: prima fascia alle 08:00 locali', async () => {
    const courts = await getAvailability(db().appDb, { from: '2026-10-25', days: 1 }, rome('2026-10-24T10:00'));
    expect(courts[1]?.days[0]?.slots[0]?.startsAt).toBe('2026-10-25T07:00:00.000Z');
  });
});
