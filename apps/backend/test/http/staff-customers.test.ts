import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { VALID_PROFILE, insertBookingRow, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(reception), ...(payload ? { payload } : {}) });
  return { t, app, call };
}

describe('gestionale: clienti e tessere', () => {
  it('crea un cliente in presenza: tessera attiva e password temporanea da cambiare al primo accesso', async () => {
    const { app, call } = await setup();
    const res = await call('POST', '/api/staff/customers', VALID_PROFILE);
    expect(res.statusCode).toBe(201);
    const body: { customerId: string; cardNumber: string; cardValidUntil: string; temporaryPassword: string } = res.json();
    expect(body.temporaryPassword).toHaveLength(16);
    expect(body.cardValidUntil).toBe('2027-11-01');
    const session = await loginAs(app, 'giulia.bianchi@example.test', body.temporaryPassword);
    const me = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: authHeaders(session) })).json<{ user: { mustChangePassword: boolean } }>();
    expect(me.user.mustChangePassword).toBe(true);
    const detail = (await call('GET', `/api/staff/customers/${body.customerId}`)).json<{ card: { status: string } }>();
    expect(detail.card.status).toBe('active');
  });

  it('ricerca per cognome, email o numero tessera; QR → scheda', async () => {
    const { t, call } = await setup();
    const id = await insertCustomer(t.ownerDb);
    const row = await t.ownerDb.selectFrom('customers').innerJoin('cards', 'cards.customer_id', 'customers.user_id')
      .select(['customers.last_name', 'customers.email', 'cards.number']).where('customers.user_id', '=', id).executeTakeFirstOrThrow();
    for (const q of [row.last_name.slice(0, 5), row.email ?? '', row.number.toLowerCase()]) {
      const hits: Array<{ customerId: string }> = (await call('GET', `/api/staff/customers?q=${encodeURIComponent(q)}`)).json();
      expect(hits.map((h) => h.customerId), q).toContain(id);
    }
    expect((await call('GET', '/api/staff/customers?q=%25')).statusCode).toBe(400);
    expect((await call('GET', '/api/staff/customers?q=%25%25')).json()).toEqual([]);
    const byCard = await call('GET', `/api/staff/cards/by-number/${row.number}`);
    expect(byCard.json()).toEqual({ customerId: id, cardStatus: 'active' });
    expect((await call('GET', '/api/staff/cards/by-number/ZZZZZZZZZZ')).statusCode).toBe(404);
  });

  it('la ricerca neutralizza anche _ e \\ come caratteri speciali del LIKE', async () => {
    const { t, call } = await setup();
    await insertCustomer(t.ownerDb);
    for (const q of ['_____', '\\\\', '%a%']) {
      expect((await call('GET', `/api/staff/customers?q=${encodeURIComponent(q)}`)).json(), q).toEqual([]);
    }
  });

  it('scheda cliente con prenotazioni, strike e debito; attivazione, blocco, sostituzione', async () => {
    const { t, call } = await setup();
    const id = await insertCustomer(t.ownerDb, { cardStatus: 'pending' });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const detail = (await call('GET', `/api/staff/customers/${id}`)).json<{ card: { id: string }; upcomingBookings: unknown[]; pastBookings: unknown[]; openDebt: { fineCents: number } }>();
    expect([detail.pastBookings.length, detail.openDebt.fineCents]).toEqual([1, 1800]);
    const cardId = detail.card.id;
    expect((await call('POST', `/api/staff/cards/${cardId}/activate`)).statusCode).toBe(204);
    expect((await call('POST', `/api/staff/cards/${cardId}/block`, { reason: 'lost', note: 'Smarrita' })).statusCode).toBe(204);
    expect((await call('POST', `/api/staff/cards/${cardId}/block`, { reason: 'lost' })).json()).toEqual({ error: { code: 'INVALID_STATE' } });
    const replaced = await call('POST', `/api/staff/customers/${id}/replace-card`);
    expect(replaced.json()).toMatchObject({ cardNumber: expect.stringMatching(/^[0-9A-Z]{10}$/) as unknown });
    expect((await call('POST', `/api/staff/customers/${id}/strikes`, { reason: 'Comportamento scorretto' })).statusCode).toBe(201);
    const settled = await call('POST', `/api/staff/customers/${id}/settle`);
    expect(settled.json()).toMatchObject({ totalCents: 1800, strikesCleared: 1 });
    expect((await call('GET', `/api/staff/customers/${id}/debt`)).json()).toMatchObject({ totalCents: 0 });
  });

  it('password temporanea per un cliente; la reception non può farla per un collega', async () => {
    const { t, call } = await setup();
    const id = await insertCustomer(t.ownerDb);
    expect((await call('POST', `/api/staff/customers/${id}/temporary-password`)).json<{ temporaryPassword: string }>().temporaryPassword).toHaveLength(16);
    const colleague = await insertStaff(t.ownerDb, 'reception');
    expect((await call('POST', `/api/staff/customers/${colleague.id}/temporary-password`)).statusCode).toBe(403);
  });

  it('POST /api/staff/cards/:id/renew da admin → 200 { validFrom, validUntil }; la reception riceve 403', async () => {
    const { t, app, call } = await setup();
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const id = await insertCustomer(t.ownerDb, { cardValidUntil: '2026-11-20' });
    const card = await t.ownerDb.selectFrom('cards').select('id').where('customer_id', '=', id).executeTakeFirstOrThrow();
    const url = `/api/staff/cards/${card.id}/renew`;
    expect((await call('POST', url)).statusCode).toBe(403);
    const renewed = await app.inject({ method: 'POST', url, headers: authHeaders(admin) });
    expect(renewed.statusCode).toBe(200);
    expect(renewed.json()).toEqual({ validFrom: '2020-01-01', validUntil: '2027-11-20' });
  });

  it('POST /api/staff/customers/:id/payment-reminder → 200 { remindedAt }; la reception riceve 403', async () => {
    const { t, app, call } = await setup();
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const id = await insertCustomer(t.ownerDb);
    const url = `/api/staff/customers/${id}/payment-reminder`;
    expect((await call('POST', url)).statusCode).toBe(403);
    const asAdmin = () => app.inject({ method: 'POST', url, headers: authHeaders(admin) });
    expect((await asAdmin()).json()).toEqual({ error: { code: 'PAYMENT_NOT_DUE' } });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const res = await asAdmin();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ remindedAt: NOW.toISOString() });
    const detail = (await call('GET', `/api/staff/customers/${id}`)).json<{ paymentReminder: { totalCents: number } }>();
    expect(detail.paymentReminder.totalCents).toBe(1800);
  });

  it('GET /api/staff/customers/:id riporta validUntil, expired ed expiresSoon', async () => {
    const { t, call } = await setup();
    const card = async (cardValidUntil?: string) => {
      const id = await insertCustomer(t.ownerDb, cardValidUntil ? { cardValidUntil } : { cardStatus: 'pending' });
      return (await call('GET', `/api/staff/customers/${id}`)).json<{ card: object; eligibility: object }>();
    };
    const soon = await card('2026-11-20');
    expect(soon.card).toMatchObject({ validFrom: '2020-01-01', validUntil: '2026-11-20', expired: false, expiresSoon: true });
    expect(soon.eligibility).toEqual({ eligible: true });
    const expired = await card('2026-11-01');
    expect(expired.card).toMatchObject({ validUntil: '2026-11-01', expired: true, expiresSoon: false });
    expect(expired.eligibility).toEqual({ eligible: false, reason: 'CARD_EXPIRED' });
    expect((await card()).card).toMatchObject({ validFrom: null, validUntil: null, expired: false, expiresSoon: false });
  });
});
