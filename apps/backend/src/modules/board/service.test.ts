import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, expectDomainError, insertBookingRow, insertCustomer, insertStaff, rome } from '../../../test/helpers/fixtures.js';
import { getAvailability } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function dayOf(courts: Awaited<ReturnType<typeof getAvailability>>, name: string) {
  const day = courts.find((c) => c.name === name)?.days[0];
  if (!day) throw new Error(`Nessun giorno per ${name}`);
  return day;
}
const hhmm = (isoString: string) => new Date(isoString).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });

describe('getAvailability', () => {
  it('M1: intervalli occupati (prenotato o chiuso) e inizi liberi ogni 15 minuti dopo adesso', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T12:00') });
    await insertBookingRow(t.ownerDb, { label: 'Evento scuola', courtName: 'Tennis 1', startsAt: rome('2026-11-02T15:00'), minutes: 180 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T20:00'), state: 'cancelled', paymentState: 'none' });
    const admin = await insertStaff(t.ownerDb, 'admin');
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    await t.ownerDb.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-02T21:00'), ends_at: rome('2026-11-02T23:00'), reason: 'Manutenzione', created_by: admin.id,
    }).execute();
    const courts = await getAvailability(t.appDb, { from: '2026-11-02', days: 1 }, NOW);
    expect(courts.map((c) => c.name)).toEqual(['Calcio', 'Tennis 1', 'Tennis 2', 'Canestro', 'Bocce']);
    const tennis = dayOf(courts, 'Tennis 1');
    expect(tennis.busy.map((b) => [hhmm(b.startsAt), hhmm(b.endsAt), b.status])).toEqual([
      ['12:00', '13:00', 'booked'], ['15:00', '18:00', 'booked'], ['21:00', '23:00', 'closed'],
    ]);
    const starts = tennis.starts.map(hhmm);
    expect(starts[0]).toBe('10:15'); // adesso sono le 10:00: il primo inizio libero è il quarto d'ora dopo
    expect(starts).toContain('11:00'); // finisce alle 12:00, quando inizia la prenotazione
    expect(starts).not.toContain('11:15'); // si sovrapporrebbe alla prenotazione delle 12
    expect(starts).toContain('13:00');
    expect(starts).toContain('14:00');
    expect(starts).not.toContain('14:15');
    expect(starts.at(-1)).toBe('20:00'); // poi c'è la chiusura delle 21
    expect(dayOf(courts, 'Tennis 2').busy).toEqual([]);
    expect(dayOf(courts, 'Tennis 2').starts).toHaveLength(48); // 10:15 … 22:00
    expect(courts.find((c) => c.name === 'Calcio')?.priceCents).toBe(6000);
  });

  it('un campo disattivato risulta chiuso', async () => {
    const t = db();
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    await t.ownerDb.updateTable('courts').set({ active: false }).where('id', '=', bocce.id).execute();
    const courts = await getAvailability(t.appDb, { from: '2026-11-03', days: 1 }, NOW);
    expect(dayOf(courts, 'Bocce')).toMatchObject({ starts: [], busy: [{ status: 'closed' }] });
  });

  it('intervallo: da oggi a oggi+14; massimo 15 giorni', async () => {
    const t = db();
    expect((await getAvailability(t.appDb, { from: '2026-11-02', days: 15 }, NOW))[0]?.days).toHaveLength(15);
    expect((await getAvailability(t.appDb, { from: '2026-11-16', days: 1 }, NOW))[0]?.days[0]?.date).toBe('2026-11-16');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-01', days: 1 }, NOW), 'INVALID_INPUT');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-17', days: 1 }, NOW), 'INVALID_INPUT');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-02', days: 16 }, NOW), 'INVALID_INPUT');
  });

  it('giorno del cambio d\'ora: primo inizio alle 08:00 locali', async () => {
    const courts = await getAvailability(db().appDb, { from: '2026-10-25', days: 1 }, rome('2026-10-24T10:00'));
    expect(courts[1]?.days[0]?.starts[0]).toBe('2026-10-25T07:00:00.000Z');
  });

  it('il calcio ha l\'ultimo inizio alle 21:30', async () => {
    const courts = await getAvailability(db().appDb, { from: '2026-11-03', days: 1 }, NOW);
    expect(dayOf(courts, 'Calcio').starts.map(hhmm).at(-1)).toBe('21:30');
  });
});
