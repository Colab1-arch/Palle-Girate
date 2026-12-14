import { FEATURES, type FeatureName } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const ID = '3f0c2b7e-8d5a-4c1e-9a64-5b2f7d1e0a11';

/** Un esempio concreto per ogni riga della tabella delle funzioni. */
const GATED: ReadonlyArray<readonly ['GET' | 'POST' | 'PUT' | 'PATCH', string]> = [
  ['POST', '/api/auth/register'],
  ['GET', '/api/admin/staff'],
  ['POST', '/api/admin/staff'],
  ['POST', `/api/admin/staff/${ID}/disable`],
  ['POST', `/api/admin/staff/${ID}/enable`],
  ['POST', `/api/admin/staff/${ID}/temporary-password`],
  ['POST', '/api/me/disputes'],
  ['GET', '/api/me/disputes'],
  ['GET', '/api/staff/disputes'],
  ['POST', `/api/staff/disputes/${ID}/resolve`],
  ['POST', '/api/staff/closures'],
  ['POST', `/api/staff/customers/${ID}/strikes`],
  ['POST', `/api/staff/customers/${ID}/replace-card`],
  ['POST', '/api/staff/series/preview'],
  ['POST', '/api/staff/series'],
  ['PUT', `/api/admin/courts/${ID}/price`],
  ['PATCH', '/api/admin/settings'],
];

/** La tabella delle funzioni (spec §5) applicata a una route. */
function expectedFeature(method: string, url: string): FeatureName | undefined {
  if (url.startsWith('/api/admin/staff')) return 'reception';
  if (url.startsWith('/api/me/disputes') || url.startsWith('/api/staff/disputes')) return 'disputes';
  if (url.startsWith('/api/staff/series')) return 'series';
  if (method === 'POST' && url === '/api/auth/register') return 'registration';
  if (method === 'POST' && url === '/api/staff/closures') return 'closures';
  if (method === 'POST' && url === '/api/staff/customers/:id/strikes') return 'manual_strikes';
  if (method === 'POST' && url === '/api/staff/customers/:id/replace-card') return 'card_replacement';
  if (method === 'PUT' && url === '/api/admin/courts/:id/price') return 'price_hours';
  if (method === 'PATCH' && url === '/api/admin/settings') return 'price_hours';
  return undefined;
}

describe('interruttori delle funzioni', () => {
  it('ogni route della tabella dichiara la sua funzione, e nessun\'altra ne dichiara una', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    for (const r of app.routeTable) expect(r.feature, `${r.method} ${r.url}`).toBe(expectedFeature(r.method, r.url));
  });

  it.each(GATED)('con le funzioni spente %s %s risponde 404 anche da anonimo e da admin', async (method, url) => {
    const { app } = await makeApp(db().appDb, NOW, undefined, { features: [] });
    const admin = await sessionFor(db().appDb, await insertStaff(db().ownerDb, 'admin'), NOW);
    for (const headers of [authHeaders(), authHeaders(admin)]) {
      const res = await app.inject({ method, url, headers, ...(method === 'GET' ? {} : { payload: {} }) });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: { code: 'NOT_FOUND' } });
    }
  });

  it('con la funzione accesa la route risponde come oggi (non 404)', async () => {
    const { app } = await makeApp(db().appDb, NOW, undefined, { features: ['registration'] });
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', headers: authHeaders(), payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('GET /api/public/features elenca solo le funzioni accese, nell\'ordine di FEATURES', async () => {
    const { app } = await makeApp(db().appDb, NOW, undefined, { features: ['disputes', 'registration'] });
    expect((await app.inject({ method: 'GET', url: '/api/public/features' })).json()).toEqual({ enabled: ['registration', 'disputes'] });
  });

  it('senza opzioni tutte le funzioni sono accese', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/public/features' })).json()).toEqual({ enabled: [...FEATURES] });
  });

  it('senza customer_special una prenotazione speciale con customerId è rifiutata come campo sconosciuto', async () => {
    const { app } = await makeApp(db().appDb, NOW, undefined, { features: [] });
    const admin = await sessionFor(db().appDb, await insertStaff(db().ownerDb, 'admin'), NOW);
    const customerId = await insertCustomer(db().ownerDb);
    const court = await courtByName(db().ownerDb, 'Calcio');
    const body = { courtId: court.id, startsAt: '2026-11-07T07:00:00Z', slotCount: 1, priceCents: 1000, priceNote: 'Accordo' };
    const rejected = await app.inject({ method: 'POST', url: '/api/staff/bookings/special', headers: authHeaders(admin), payload: { ...body, customerId } });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({ error: { code: 'INVALID_INPUT', details: { fields: ['customerId'] } } });
    const ok = await app.inject({ method: 'POST', url: '/api/staff/bookings/special', headers: authHeaders(admin), payload: { ...body, label: 'Torneo' } });
    expect(ok.statusCode).toBe(201);
  });

  it('con customer_special una prenotazione speciale con customerId è accettata', async () => {
    const { app } = await makeApp(db().appDb, NOW, undefined, { features: ['customer_special'] });
    const admin = await sessionFor(db().appDb, await insertStaff(db().ownerDb, 'admin'), NOW);
    const customerId = await insertCustomer(db().ownerDb);
    const court = await courtByName(db().ownerDb, 'Calcio');
    const res = await app.inject({
      method: 'POST', url: '/api/staff/bookings/special', headers: authHeaders(admin),
      payload: { courtId: court.id, startsAt: '2026-11-07T07:00:00Z', slotCount: 1, priceCents: 1000, priceNote: 'Accordo', customerId },
    });
    expect(res.statusCode).toBe(201);
  });

  it('senza facility_info /api/public/info restituisce facilityInfo: null', async () => {
    const t = db();
    await t.ownerDb.updateTable('settings').set({ facility_info: JSON.stringify({ parcheggio: 'Dietro il campo' }) }).execute();
    const off = await makeApp(t.appDb, NOW, undefined, { features: [] });
    expect((await off.app.inject({ method: 'GET', url: '/api/public/info' })).json()).toMatchObject({ facilityInfo: null });
    const on = await makeApp(t.appDb, NOW, undefined, { features: ['facility_info'] });
    expect((await on.app.inject({ method: 'GET', url: '/api/public/info' })).json()).toMatchObject({ facilityInfo: { parcheggio: 'Dietro il campo' } });
  });
});
