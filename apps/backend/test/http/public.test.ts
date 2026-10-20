import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { insertBookingRow, insertCustomer, rome } from '../helpers/fixtures.js';
import { makeApp } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('API pubblica', () => {
  it('disponibilità senza alcun dato personale', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const customer = await t.ownerDb.selectFrom('customers').select(['last_name', 'email']).where('user_id', '=', customerId).executeTakeFirstOrThrow();
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T12:00') });
    await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), courtName: 'Calcio', startsAt: rome('2026-11-02T14:00') });
    const { app } = await makeApp(t.appDb, NOW);
    const res = await app.inject({ method: 'GET', url: '/api/public/availability' });
    expect(res.statusCode).toBe(200);
    for (const secret of [customer.last_name, customer.email ?? '', customerId]) expect(res.body).not.toContain(secret);
    const body: { courts: Array<{ days: Array<{ date: string }> }> } = res.json();
    expect(body.courts[0]?.days.map((d) => d.date)).toEqual(['2026-11-02']);
  });

  it('parametri: giorni fuori intervallo, data non valida, parametri sconosciuti → 400', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    for (const qs of ['days=16', 'days=0', 'from=02-11-2026', 'from=2026-11-01', 'foo=1']) {
      expect((await app.inject({ method: 'GET', url: `/api/public/availability?${qs}` })).statusCode, qs).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: '/api/public/availability?from=2026-11-03&days=7' })).statusCode).toBe(200);
  });

  it('info: orari, regole e prezzi', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const body: { hours: unknown; rules: unknown; courts: Array<{ name: string; priceCents: number }> } =
      (await app.inject({ method: 'GET', url: '/api/public/info' })).json();
    expect(body.hours).toEqual({ open: '08:00', close: '23:00' });
    expect(body.rules).toEqual({ cancellationWindowMinutes: 120, bookingHorizonDays: 14, maxActiveBookings: 3 });
    expect(body.courts.map((c) => [c.name, c.priceCents])).toContainEqual(['Bocce', 1000]);
  });

  it('info: le informazioni sulla struttura vengono dalle impostazioni', async () => {
    const t = db();
    await t.ownerDb.updateTable('settings').set({ facility_info: JSON.stringify({ address: 'Via del Lago 1' }) }).execute();
    const { app } = await makeApp(t.appDb, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/public/info' })).json()).toMatchObject({ facilityInfo: { address: 'Via del Lago 1' } });
  });
});

describe('rate limit pubblico', () => {
  it('disponibilità e info: oltre 120 richieste al minuto → 429', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    for (const url of ['/api/public/info', '/api/public/availability']) {
      const codes: number[] = [];
      for (let i = 0; i < 121; i++) codes.push((await app.inject({ method: 'GET', url })).statusCode);
      expect(codes.slice(0, 120).every((c) => c === 200), url).toBe(true);
      expect(codes[120], url).toBe(429);
    }
  });
});
