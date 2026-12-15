import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Access } from '../../src/http/types.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertBookingRow, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, makeApp, sessionFor, type TestSession } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

// Il logout è pubblico di proposito: con una sessione scaduta o revocata deve comunque cancellare il cookie.
const PUBLIC_URLS = new Set(['/api/health', '/api/ready', '/api/auth/register', '/api/auth/login', '/api/auth/logout']);
// Operazioni del gestionale riservate all'admin: rinnovo della tessera, avviso di pagamento, interventi straordinari.
const ADMIN_STAFF_URLS = new Set([
  '/api/staff/cards/:id/renew', '/api/staff/customers/:id/payment-reminder',
  '/api/staff/bookings/:id/admin-cancel', '/api/staff/bookings/:id/admin-move',
  '/api/staff/bookings/:id/price', '/api/staff/bookings/:id/release',
]);

/** Il prefisso dell'URL determina il livello di accesso atteso: una route "staff" dichiarata pubblica è un errore. */
function expectedAccess(url: string): Access {
  if (PUBLIC_URLS.has(url) || url.startsWith('/api/public/')) return 'public';
  if (url.startsWith('/api/auth/')) return 'authenticated';
  if (url.startsWith('/api/me/')) return 'customer';
  if (ADMIN_STAFF_URLS.has(url)) return 'admin';
  if (url.startsWith('/api/staff/')) return 'staff';
  if (url.startsWith('/api/admin/')) return 'admin';
  throw new Error(`Prefisso sconosciuto: ${url}`);
}

const concreteUrl = (url: string): string => url.replace(':id', randomUUID()).replace(':number', 'ZZZZZZZZZZ');

describe('matrice dei permessi', () => {
  it('ogni route dichiara l\'accesso coerente con il suo prefisso', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const routes = app.routeTable.filter((r) => r.method !== 'HEAD');
    expect(routes.length).toBeGreaterThan(40);
    for (const r of routes) expect(r.access, `${r.method} ${r.url}`).toBe(expectedAccess(r.url));
  });

  it('anonimo, cliente, reception e admin: solo i livelli consentiti superano il controllo di accesso', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    // Con un debito aperto la richiesta di cancellazione dell'account va in attesa invece di anonimizzare il cliente
    // (e revocarne la sessione), così lo sweep prosegue con la stessa sessione.
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    const sessions: Record<'customer' | 'reception' | 'admin', TestSession> = {
      customer: await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW),
      reception: await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW),
      admin: await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW),
    };
    const allowed: Record<Access, readonly (keyof typeof sessions | 'anonymous')[]> = {
      public: ['anonymous', 'customer', 'reception', 'admin'],
      authenticated: ['customer', 'reception', 'admin'],
      customer: ['customer'],
      staff: ['reception', 'admin'],
      admin: ['admin'],
    };
    const failures: string[] = [];
    for (const route of app.routeTable.filter((r) => r.method !== 'HEAD' && !r.url.includes('logout') && !r.url.includes('/auth/login'))) {
      for (const who of ['anonymous', 'customer', 'reception', 'admin'] as const) {
        const res = await app.inject({
          method: route.method as 'GET',
          url: concreteUrl(route.url),
          headers: authHeaders(who === 'anonymous' ? undefined : sessions[who]),
          ...(route.method === 'GET' ? {} : { payload: {} }),
        });
        const blocked = res.statusCode === 401 || (res.statusCode === 403 && res.json<{ error: { code: string } }>().error.code === 'FORBIDDEN');
        if (res.statusCode >= 500) failures.push(`${who} ${route.method} ${route.url} → 5xx (${res.statusCode})`);
        if (blocked === allowed[route.access].includes(who)) failures.push(`${who} ${route.method} ${route.url} → ${res.statusCode}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('nessuna route risponde 500 a input vuoto o ID casuali', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const errors: string[] = [];
    for (const route of app.routeTable.filter((r) => r.method !== 'HEAD' && r.access !== 'customer' && !r.url.includes('logout') && !r.url.includes('/auth/login'))) {
      const res = await app.inject({ method: route.method as 'GET', url: concreteUrl(route.url), headers: authHeaders(admin), ...(route.method === 'GET' ? {} : { payload: {} }) });
      if (res.statusCode >= 500) errors.push(`${route.method} ${route.url} → ${res.statusCode} ${res.body}`);
    }
    expect(errors).toEqual([]);
    // La sessione admin deve essere ancora valida: lo sweep non l'ha revocata.
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: authHeaders(admin) });
    expect(me.statusCode).toBe(200);
  });
});
