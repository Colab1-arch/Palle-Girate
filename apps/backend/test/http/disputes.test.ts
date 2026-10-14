import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, rome } from '../helpers/fixtures.js';
import { APP_ORIGIN, authHeaders, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const customerId = await insertCustomer(t.ownerDb);
  const admin = await insertStaff(t.ownerDb, 'admin');
  const reception = await insertStaff(t.ownerDb, 'reception');
  const sessions = {
    customer: await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW),
    admin: await sessionFor(t.appDb, admin, NOW),
    reception: await sessionFor(t.appDb, reception, NOW),
  };
  const as = (who: keyof typeof sessions) => (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(sessions[who]), ...(payload ? { payload } : {}) });
  return { t, app, customerId, admin, sessions, customer: as('customer'), adminCall: as('admin'), reception: as('reception') };
}

describe('contestazioni: area cliente', () => {
  it('invia (201 con l\'id) e vede solo le proprie, con la prenotazione collegata', async () => {
    const { t, app, customerId, customer } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), courtName: 'Tennis 2' });
    const created = await customer('POST', '/api/me/disputes', { type: 'dispute', message: '  Ho già pagato  ', bookingId: booking });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toEqual({ disputeId: expect.any(String) as unknown });

    const other = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    await app.inject({ method: 'POST', url: '/api/me/disputes', headers: authHeaders(other), payload: { type: 'support', message: 'Altro cliente' } });

    const list = await customer('GET', '/api/me/disputes');
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([{
      id: created.json<{ disputeId: string }>().disputeId, type: 'dispute', status: 'open', message: 'Ho già pagato',
      createdAt: NOW.toISOString(), resolvedAt: null, resolutionNote: null,
      booking: { id: booking, courtName: 'Tennis 2', startsAt: rome('2026-11-01T18:00').toISOString() },
    }]);
  });

  it('input non valido → 400; collegamento altrui → 404', async () => {
    const { t, customer, customerId } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const theirs = await insertBookingRow(t.ownerDb, { customerId: otherId, startsAt: rome('2026-11-01T18:00') });
    const mine = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T20:00') });
    const strike = await insertStrikeRow(t.ownerDb, otherId);
    const post = (payload: object) => customer('POST', '/api/me/disputes', payload);
    for (const bad of [
      {}, { type: 'support', message: '' }, { type: 'support', message: '   ' }, { type: 'support', message: 'a'.repeat(2001) },
      { type: 'altro', message: 'x' }, { type: 'support', message: 'x', customerId: otherId }, { type: 'support', message: 'x', bookingId: 'non-uuid' },
      { type: 'dispute', message: 'x', bookingId: mine, strikeId: strike },
    ]) {
      const res = await post(bad);
      expect([res.statusCode, res.json<{ error: { code: string } }>().error.code], JSON.stringify(bad).slice(0, 60)).toEqual([400, 'INVALID_INPUT']);
    }
    const foreign = await post({ type: 'dispute', message: 'x', bookingId: theirs });
    expect([foreign.statusCode, foreign.json()]).toEqual([404, { error: { code: 'NOT_FOUND' } }]);
    expect((await post({ type: 'dispute', message: 'x', strikeId: strike })).statusCode).toBe(404);
  });

  it('alla sesta richiesta aperta → 429 TOO_MANY_OPEN_REQUESTS (diverso dal rate limit)', async () => {
    const { customer } = await setup();
    for (let i = 0; i < 5; i++) expect((await customer('POST', '/api/me/disputes', { type: 'support', message: `Domanda ${String(i)}` })).statusCode).toBe(201);
    const sixth = await customer('POST', '/api/me/disputes', { type: 'support', message: 'Una di troppo' });
    expect([sixth.statusCode, sixth.json()]).toEqual([429, { error: { code: 'TOO_MANY_OPEN_REQUESTS' } }]);
  });

  it('rate limit: l\'11ª richiesta in un\'ora → 429 TOO_MANY_REQUESTS; un altro cliente non è toccato', async () => {
    const { t, app, customer } = await setup();
    // Corpo non valido → 400 senza toccare il dominio, ma la richiesta viene contata.
    for (let i = 0; i < 10; i++) expect((await customer('POST', '/api/me/disputes', {})).statusCode, `richiesta ${String(i + 1)}`).toBe(400);
    const limited = await customer('POST', '/api/me/disputes', {});
    expect([limited.statusCode, limited.json()]).toEqual([429, { error: { code: 'TOO_MANY_REQUESTS' } }]);
    const other = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const fromOther = await app.inject({ method: 'POST', url: '/api/me/disputes', headers: authHeaders(other), payload: {} });
    expect(fromOther.statusCode).toBe(400);
  });

  it('CSRF: senza token o con Origin estranea → 403 CSRF_FAILED, e nulla viene creato', async () => {
    const { t, app, sessions } = await setup();
    const payload = { type: 'support', message: 'x' };
    const noToken = await app.inject({ method: 'POST', url: '/api/me/disputes', headers: { cookie: sessions.customer.cookie, origin: APP_ORIGIN }, payload });
    expect([noToken.statusCode, noToken.json()]).toEqual([403, { error: { code: 'CSRF_FAILED' } }]);
    const foreignOrigin = await app.inject({ method: 'POST', url: '/api/me/disputes', headers: { ...authHeaders(sessions.customer), origin: 'https://attaccante.example' }, payload });
    expect(foreignOrigin.statusCode).toBe(403);
    expect(await t.ownerDb.selectFrom('disputes').select('id').execute()).toEqual([]);
    const resolveNoToken = await app.inject({
      method: 'POST', url: '/api/staff/disputes/3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b/resolve',
      headers: { cookie: sessions.admin.cookie, origin: APP_ORIGIN }, payload: { outcome: 'rejected', note: 'x' },
    });
    expect(resolveNoToken.json()).toEqual({ error: { code: 'CSRF_FAILED' } });
  });

  it('lo staff e gli anonimi non usano le route del cliente', async () => {
    const { app, reception } = await setup();
    expect((await reception('POST', '/api/me/disputes', { type: 'support', message: 'x' })).statusCode).toBe(403);
    expect((await reception('GET', '/api/me/disputes')).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/me/disputes' })).statusCode).toBe(401);
  });
});

describe('contestazioni: gestionale', () => {
  it('la reception vede tutte le richieste (anche con il filtro open); il cliente non accede', async () => {
    const { t, customer, reception, customerId } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const otherSession = await sessionFor(t.appDb, { id: otherId, role: 'customer' }, NOW);
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-01T18:00'), paymentState: 'unpaid_strike' });
    const mine = (await customer('POST', '/api/me/disputes', { type: 'dispute', message: 'Mia', bookingId: booking })).json<{ disputeId: string }>().disputeId;
    const { app } = await makeApp(t.appDb, NOW);
    const theirs = (await app.inject({
      method: 'POST', url: '/api/me/disputes', headers: authHeaders(otherSession), payload: { type: 'support', message: 'Sua' },
    })).json<{ disputeId: string }>().disputeId;

    const open = await reception('GET', '/api/staff/disputes');
    expect(open.statusCode).toBe(200);
    const rows = open.json<Array<{ id: string; waivable: boolean; linkKind: string | null; customer: { id: string; firstName: string; lastName: string } }>>();
    expect(rows.map((r) => r.id).sort()).toEqual([mine, theirs].sort());
    expect(rows.find((r) => r.id === mine)).toMatchObject({
      waivable: true, linkKind: 'booking', customer: { id: customerId, firstName: 'Mario', lastName: expect.any(String) as unknown },
      type: 'dispute', status: 'open', message: 'Mia', booking: { id: booking },
    });
    expect(rows.find((r) => r.id === theirs)).toMatchObject({ waivable: false, linkKind: null, booking: null });
    expect((await reception('GET', '/api/staff/disputes?status=open')).json<unknown[]>()).toHaveLength(2);
    expect((await reception('GET', '/api/staff/disputes?status=all')).json<unknown[]>()).toHaveLength(2);
    expect((await reception('GET', '/api/staff/disputes?status=boh')).statusCode).toBe(400);
    expect((await reception('GET', '/api/staff/disputes?x=1')).statusCode).toBe(400);
    expect((await customer('GET', '/api/staff/disputes')).statusCode).toBe(403);
  });

  it('permessi sulla risoluzione: la reception chiude le richieste di aiuto ma non decide le contestazioni', async () => {
    const { customer, reception, adminCall } = await setup();
    const support = (await customer('POST', '/api/me/disputes', { type: 'support', message: 'Aiuto' })).json<{ disputeId: string }>().disputeId;
    const dispute = (await customer('POST', '/api/me/disputes', { type: 'dispute', message: 'Contesto' })).json<{ disputeId: string }>().disputeId;

    const denied = await reception('POST', `/api/staff/disputes/${dispute}/resolve`, { outcome: 'accepted', note: 'ok' });
    expect([denied.statusCode, denied.json()]).toEqual([403, { error: { code: 'FORBIDDEN' } }]);
    expect((await customer('POST', `/api/staff/disputes/${dispute}/resolve`, { outcome: 'accepted', note: 'ok' })).statusCode).toBe(403);
    const wrongType = await adminCall('POST', `/api/staff/disputes/${dispute}/resolve`, { outcome: 'closed', note: 'ok' });
    expect([wrongType.statusCode, wrongType.json()]).toEqual([400, { error: { code: 'INVALID_INPUT' } }]);
    for (const bad of [{}, { outcome: 'accepted' }, { outcome: 'accepted', note: '  ' }, { outcome: 'boh', note: 'x' }, { outcome: 'accepted', note: 'x', extra: 1 }]) {
      expect((await adminCall('POST', `/api/staff/disputes/${dispute}/resolve`, bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect((await adminCall('POST', '/api/staff/disputes/non-uuid/resolve', { outcome: 'rejected', note: 'x' })).statusCode).toBe(400);
    expect((await adminCall('POST', '/api/staff/disputes/3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b/resolve', { outcome: 'rejected', note: 'x' })).statusCode).toBe(404);

    const closed = await reception('POST', `/api/staff/disputes/${support}/resolve`, { outcome: 'closed', note: 'Risolto' });
    expect([closed.statusCode, closed.json()]).toEqual([200, { waived: null }]);
    const again = await reception('POST', `/api/staff/disputes/${support}/resolve`, { outcome: 'closed', note: 'Ancora' });
    expect([again.statusCode, again.json()]).toEqual([409, { error: { code: 'INVALID_STATE' } }]);

    const rejected = await adminCall('POST', `/api/staff/disputes/${dispute}/resolve`, { outcome: 'rejected', note: 'Nessuna prova' });
    expect([rejected.statusCode, rejected.json()]).toEqual([200, { waived: null }]);
    const all = (await reception('GET', '/api/staff/disputes?status=all')).json<Array<{ status: string; resolutionNote: string }>>();
    expect(all.map((d) => [d.status, d.resolutionNote]).sort()).toEqual([['closed', 'Risolto'], ['rejected', 'Nessuna prova']]);
    expect((await reception('GET', '/api/staff/disputes')).json()).toEqual([]);
  });

  it('«accogli e condona» via HTTP: 200 { waived }, prenotazione condonata; su debito pagato → 409 e nulla cambia', async () => {
    const { t, customer, adminCall, customerId } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-01T18:00'), paymentState: 'unpaid_strike' });
    const stale = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-02T18:00'), paymentState: 'unpaid_strike' });
    const ok = (await customer('POST', '/api/me/disputes', { type: 'dispute', message: 'a', bookingId: unpaid })).json<{ disputeId: string }>().disputeId;
    const late = (await customer('POST', '/api/me/disputes', { type: 'dispute', message: 'b', bookingId: stale })).json<{ disputeId: string }>().disputeId;
    await t.ownerDb.updateTable('bookings').set({ payment_state: 'paid' }).where('id', '=', stale).execute();

    const waived = await adminCall('POST', `/api/staff/disputes/${ok}/resolve`, { outcome: 'accepted', note: 'Errore nostro', waive: true });
    expect([waived.statusCode, waived.json()]).toEqual([200, { waived: 'booking' }]);
    expect((await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', unpaid).executeTakeFirstOrThrow()).payment_state).toBe('waived');

    const conflict = await adminCall('POST', `/api/staff/disputes/${late}/resolve`, { outcome: 'accepted', note: 'Errore nostro', waive: true });
    expect([conflict.statusCode, conflict.json()]).toEqual([409, { error: { code: 'INVALID_STATE' } }]);
    expect((await t.ownerDb.selectFrom('disputes').select('status').where('id', '=', late).executeTakeFirstOrThrow()).status).toBe('open');
    expect((await adminCall('POST', `/api/staff/disputes/${late}/resolve`, { outcome: 'rejected', note: 'x', waive: true })).statusCode).toBe(400);
  });
});
