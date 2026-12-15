import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertBookingRow, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { APP_ORIGIN, authHeaders, COOKIE_NAME, loginAs, makeApp, sessionFor, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const PASSWORD = 'Tennis sul lago 7';

async function setup(cardStatus: 'active' | 'pending' = 'active') {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const customerId = await insertCustomer(t.ownerDb, { cardStatus });
  const session = await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(session), ...(payload ? { payload } : {}) });
  return { t, app, customerId, session, tennis1, call };
}

describe('area cliente', () => {
  it('prenota, vede l\'elenco con lo stato della cancellazione, cancella e sposta', async () => {
    const { tennis1, call } = await setup();
    const created = await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T18:00:00+01:00' });
    expect(created.statusCode).toBe(201);
    const booking: { id: string; priceCents: number; startsAt: string } = created.json();
    expect([booking.priceCents, booking.startsAt]).toEqual([1800, '2026-11-03T17:00:00.000Z']);
    const list: Array<{ id: string; cancellation: string; courtName: string }> = (await call('GET', '/api/me/bookings?scope=upcoming')).json();
    expect(list).toEqual([expect.objectContaining({ id: booking.id, cancellation: 'free', courtName: 'Tennis 1', cancelReason: null })]);
    const moved = await call('POST', `/api/me/bookings/${booking.id}/modify`, { courtId: tennis1.id, startsAt: '2026-11-04T18:00:00+01:00' });
    expect(moved.statusCode).toBe(200);
    const movedId = moved.json<{ id: string }>().id;
    const cancelled = await call('POST', `/api/me/bookings/${movedId}/cancel`);
    expect(cancelled.json()).toMatchObject({ kind: 'free', booking: { state: 'cancelled' } });
  });

  it('input ambiguo o malformato → 400; regole di dominio → 422 con codice', async () => {
    const { tennis1, call } = await setup('pending');
    expect((await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T18:00:00' })).statusCode).toBe(400);
    expect((await call('POST', '/api/me/bookings', { courtId: 'non-uuid', startsAt: '2026-11-03T18:00:00Z' })).statusCode).toBe(400);
    expect((await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z', customerId: tennis1.id })).statusCode).toBe(400);
    const pending = await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' });
    expect([pending.statusCode, pending.json()]).toEqual([422, { error: { code: 'CARD_NOT_ACTIVE' } }]);
    expect((await call('POST', '/api/me/bookings/non-uuid/cancel')).statusCode).toBe(400);
  });

  it('le prenotazioni altrui risultano inesistenti (404)', async () => {
    const { t, tennis1, call } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const other = await sessionFor(t.appDb, { id: otherId, role: 'customer' }, NOW);
    const { app } = await makeApp(t.appDb, NOW);
    const theirs = await app.inject({
      method: 'POST', url: '/api/me/bookings', headers: authHeaders(other),
      payload: { courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' },
    });
    const theirId = theirs.json<{ id: string }>().id;
    for (const action of ['cancel', 'modify']) {
      const res = await call('POST', `/api/me/bookings/${theirId}/${action}`, action === 'modify' ? { courtId: tennis1.id, startsAt: '2026-11-05T17:00:00Z' } : undefined);
      expect([res.statusCode, res.json()], action).toEqual([404, { error: { code: 'NOT_FOUND' } }]);
    }
  });

  it('stato del cliente e modifica del profilo (poi login con la nuova email)', async () => {
    const { t, app, customerId, call } = await setup();
    const status = (await call('GET', '/api/me/status')).json<{ phone: string; card: { status: string }; eligibility: { eligible: boolean } }>();
    expect([status.phone, status.card.status, status.eligibility.eligible]).toEqual(['+390000000000', 'active', true]);
    await setPassword(t.ownerDb, customerId, PASSWORD);
    expect((await call('PATCH', '/api/me/profile', { email: 'nuova@example.test' })).statusCode).toBe(204);
    expect((await call('PATCH', '/api/me/profile', { role: 'admin' })).statusCode).toBe(400);
    await loginAs(app, 'nuova@example.test', PASSWORD);
  });

  it('lo staff non usa l\'area cliente', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
    expect((await app.inject({ method: 'GET', url: '/api/me/status', headers: authHeaders(reception) })).statusCode).toBe(403);
  });
});

describe('rate limit delle scritture di prenotazione', () => {
  it('la 31ª richiesta dello stesso cliente in 10 minuti → 429; un altro cliente non è toccato', async () => {
    const { t, app, call } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const other = await sessionFor(t.appDb, { id: otherId, role: 'customer' }, NOW);
    const unknown = '3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b';
    // Il limite conta le richieste, non le prenotazioni: la cancellazione di un ID sconosciuto (404) basta.
    for (let i = 0; i < 30; i++) expect((await call('POST', `/api/me/bookings/${unknown}/cancel`)).statusCode, `richiesta ${String(i + 1)}`).toBe(404);
    const limited = await call('POST', `/api/me/bookings/${unknown}/cancel`);
    expect([limited.statusCode, limited.json()]).toEqual([429, { error: { code: 'TOO_MANY_REQUESTS' } }]);
    const fromOther = await app.inject({ method: 'POST', url: `/api/me/bookings/${unknown}/cancel`, headers: authHeaders(other) });
    expect(fromOther.statusCode).toBe(404);
  });

  it('creazione, cancellazione e spostamento condividono UN contatore da 30 (chiave = utente, non IP)', async () => {
    const { t, app, call } = await setup();
    const unknown = '3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b';
    // Corpo non valido → 400 (o ID sconosciuto → 404) senza toccare il dominio, ma la richiesta viene contata.
    for (let i = 0; i < 10; i++) {
      expect((await call('POST', '/api/me/bookings', {})).statusCode).toBe(400);
      expect((await call('POST', `/api/me/bookings/${unknown}/cancel`)).statusCode).toBe(404);
      expect((await call('POST', `/api/me/bookings/${unknown}/modify`, {})).statusCode).toBe(400);
    }
    expect((await call('POST', '/api/me/bookings', {})).statusCode).toBe(429);
    expect((await call('POST', `/api/me/bookings/${unknown}/cancel`)).statusCode).toBe(429);
    expect((await call('POST', `/api/me/bookings/${unknown}/modify`, {})).statusCode).toBe(429);
    // Stesso IP (127.0.0.1), altro cliente: la chiave è l'utente, quindi non è limitato.
    const other = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    expect((await app.inject({ method: 'POST', url: '/api/me/bookings', headers: authHeaders(other), payload: {} })).statusCode).toBe(400);
  });
});

describe("cancellazione dell'account", () => {
  it('senza debito: anonimizzato, cookie cancellato, vecchia sessione e vecchie credenziali non valgono più', async () => {
    const { t, app, customerId } = await setup();
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const s = await loginAs(app, login, PASSWORD);
    const res = await app.inject({ method: 'POST', url: '/api/me/account/delete', headers: authHeaders(s) });
    expect([res.statusCode, res.json()]).toEqual([200, { status: 'anonymized' }]);
    expect(String(res.headers['set-cookie'])).toContain(`${COOKIE_NAME}=;`);
    const after = await app.inject({ method: 'GET', url: '/api/me/status', headers: { cookie: s.cookie } });
    expect([after.statusCode, after.json()]).toEqual([401, { error: { code: 'UNAUTHENTICATED' } }]);
    for (const attempt of [{ login, password: PASSWORD }, { login: `deleted:${customerId}`, password: PASSWORD }, { login: `deleted:${customerId}`, password: '!account-deleted' }]) {
      const denied = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: attempt });
      expect([denied.statusCode, denied.json()], attempt.login).toEqual([401, { error: { code: 'INVALID_CREDENTIALS' } }]);
    }
  });

  it("con debito: 409 OPEN_DEBT con l'importo e l'account resta active, anche con una partita in corso non pagata", async () => {
    const { t, customerId, call } = await setup();
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 2500 });
    const res = await call('POST', '/api/me/account/delete');
    expect([res.statusCode, res.json()]).toEqual([409, { error: { code: 'OPEN_DEBT', details: { openDebtCents: 2500 } } }]);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((await call('GET', '/api/me/status')).json()).toMatchObject({ status: 'active', deletionDebtCents: null });

    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T09:30'), courtName: 'Calcio', priceCents: 4000 });
    const again = await call('POST', '/api/me/account/delete');
    expect([again.statusCode, again.json()]).toEqual([409, { error: { code: 'OPEN_DEBT', details: { openDebtCents: 6500 } } }]);
  });

  it('chi è già in deletion_pending vede lo stato, non può rifare la richiesta e può ritirarla', async () => {
    const { t, customerId, call } = await setup();
    await t.ownerDb.updateTable('customers').set({ status: 'deletion_pending' }).where('user_id', '=', customerId).execute();
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 2500 });
    const status = (await call('GET', '/api/me/status')).json<{ status: string; deletionDebtCents: number | null; eligibility: object }>();
    expect([status.status, status.deletionDebtCents, status.eligibility]).toEqual(['deletion_pending', 2500, { eligible: false, reason: 'ACCOUNT_NOT_ACTIVE' }]);
    const again = await call('POST', '/api/me/account/delete');
    expect([again.statusCode, again.json()]).toEqual([409, { error: { code: 'INVALID_STATE' } }]);

    expect((await call('POST', '/api/me/account/delete/withdraw')).statusCode).toBe(204);
    expect((await call('GET', '/api/me/status')).json()).toMatchObject({ status: 'active', deletionDebtCents: null });
    const twice = await call('POST', '/api/me/account/delete/withdraw');
    expect([twice.statusCode, twice.json()]).toEqual([409, { error: { code: 'INVALID_STATE' } }]);
  });

  it('permessi: staff → 403 FORBIDDEN, anonimo → 401, senza token CSRF → 403 e nulla cambia', async () => {
    const { t, app, customerId, session } = await setup();
    for (const role of ['reception', 'admin'] as const) {
      const staff = await sessionFor(t.appDb, await insertStaff(t.ownerDb, role), NOW);
      for (const url of ['/api/me/account/delete', '/api/me/account/delete/withdraw']) {
        const res = await app.inject({ method: 'POST', url, headers: authHeaders(staff) });
        expect([res.statusCode, res.json()], `${role} ${url}`).toEqual([403, { error: { code: 'FORBIDDEN' } }]);
      }
    }
    expect((await app.inject({ method: 'POST', url: '/api/me/account/delete', headers: authHeaders() })).statusCode).toBe(401);
    const noCsrf = await app.inject({ method: 'POST', url: '/api/me/account/delete', headers: { cookie: session.cookie, origin: APP_ORIGIN } });
    expect([noCsrf.statusCode, noCsrf.json()]).toEqual([403, { error: { code: 'CSRF_FAILED' } }]);
    const row = await t.ownerDb.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirstOrThrow();
    expect(row.status).toBe('active');
  });
});
