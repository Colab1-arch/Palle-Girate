import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor, setPassword } from '../helpers/http.js';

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
    expect(list).toEqual([expect.objectContaining({ id: booking.id, cancellation: 'free', courtName: 'Tennis 1' })]);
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
