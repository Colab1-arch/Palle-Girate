import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, rome } from '../helpers/fixtures.js';
import { authHeaders, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(reception), ...(payload ? { payload } : {}) });
  return { t, app, call, tennis1: await courtByName(t.ownerDb, 'Tennis 1'), calcio: await courtByName(t.ownerDb, 'Calcio') };
}

describe('gestionale: prenotazioni e cassa', () => {
  it('prenota per un cliente, incassa, cancella con rimborso; l\'agenda la mostra', async () => {
    const { t, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const created = await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    expect((await call('GET', '/api/staff/agenda?date=2026-11-03')).json<unknown[]>()).toHaveLength(1);
    const paid = await call('POST', `/api/staff/bookings/${id}/payments`, { note: 'contanti' });
    expect([paid.statusCode, paid.json<{ strikesCleared: number }>().strikesCleared]).toEqual([201, 0]);
    expect((await call('POST', `/api/staff/bookings/${id}/payments`, {})).json()).toEqual({ error: { code: 'PAYMENT_NOT_DUE' } });
    const cancelled = await call('POST', `/api/staff/bookings/${id}/cancel`);
    expect(cancelled.json()).toMatchObject({ kind: 'free', refundId: expect.any(String) as unknown });
  });

  it('speciale con etichetta, serie con anteprima dei conflitti, chiusura con rimborsi', async () => {
    const { call, tennis1, calcio } = await setup();
    const special = await call('POST', '/api/staff/bookings/special', { courtId: calcio.id, startsAt: '2026-11-07T07:00:00Z', slotCount: 10, label: 'Torneo scuola' });
    expect(special.json()).toMatchObject({ kind: 'special', priceCents: 60000, label: 'Torneo scuola' });
    expect((await call('POST', '/api/staff/bookings/special', { courtId: calcio.id, startsAt: '2026-11-08T07:00:00Z', slotCount: 1 })).statusCode).toBe(400);
    const series = { courtId: tennis1.id, weekday: 2, startTime: '18:00', slotCount: 1, dateFrom: '2026-11-03', dateTo: '2026-11-24', label: 'Corso' };
    await call('POST', '/api/staff/bookings/special', { courtId: tennis1.id, startsAt: '2026-11-10T17:00:00Z', slotCount: 1, label: 'Occupato' });
    const preview = await call('POST', '/api/staff/series/preview', series);
    expect(preview.json()).toMatchObject({ conflicts: [{ date: '2026-11-10', reason: 'SLOT_TAKEN' }] });
    expect((await call('POST', '/api/staff/series', series)).json()).toMatchObject({ error: { code: 'SERIES_CONFLICT' } });
    expect((await call('POST', '/api/staff/series', { ...series, skipDates: ['2026-11-10'] })).json<{ bookingIds: string[] }>().bookingIds).toHaveLength(3);
    const closure = await call('POST', '/api/staff/closures', { courtId: tennis1.id, startsAt: '2026-11-03T07:00:00Z', endsAt: '2026-11-03T22:00:00Z', reason: 'Rete rotta' });
    expect(closure.json<{ cancelledBookingIds: string[] }>().cancelledBookingIds).toHaveLength(1);
    expect((await call('GET', '/api/staff/refunds')).json()).toEqual([]);
  });

  it('modifica per conto del cliente e lista delle non pagate', async () => {
    const { t, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = (await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' })).json<{ id: string }>().id;
    const moved = await call('POST', `/api/staff/bookings/${id}/modify`, { courtId: tennis1.id, startsAt: '2026-11-04T17:00:00Z' });
    expect(moved.json()).toMatchObject({ state: 'active', customerId, startsAt: '2026-11-04T17:00:00.000Z' });
    expect((await call('GET', '/api/staff/unpaid')).json()).toEqual([]);
  });

  it('il cliente non usa il gestionale', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customer = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/staff/agenda?date=2026-11-03', headers: authHeaders(customer) })).statusCode).toBe(403);
  });
});

describe('gestionale: dettaglio prenotazione', () => {
  it('prenotazione con i movimenti (anche annullati), 404 se manca, 403 al cliente', async () => {
    const { t, app, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = (await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' })).json<{ id: string }>().id;
    const empty = await call('GET', `/api/staff/bookings/${id}`);
    expect([empty.statusCode, empty.json()]).toEqual([200, { booking: expect.objectContaining({ id, customerId, state: 'active', cancelReason: null }) as unknown, payments: [] }]);

    const { paymentId } = (await call('POST', `/api/staff/bookings/${id}/payments`, { note: 'contanti' })).json<{ paymentId: string }>();
    const paid = (await call('GET', `/api/staff/bookings/${id}`)).json<{ booking: { paymentState: string }; payments: unknown[] }>();
    expect(paid.booking.paymentState).toBe('paid');
    expect(paid.payments).toEqual([{
      id: paymentId, kind: 'payment', amountCents: 1800, receivedAt: NOW.toISOString(), receivedBy: expect.any(String) as unknown,
      note: 'contanti', voidedAt: null, voidReason: null,
    }]);

    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const voided = await app.inject({ method: 'POST', url: `/api/admin/payments/${paymentId}/void`, headers: authHeaders(admin), payload: { reason: 'Errore di cassa' } });
    expect(voided.statusCode).toBe(204);
    const after = (await call('GET', `/api/staff/bookings/${id}`)).json<{ payments: Array<{ voidedAt: string | null; voidReason: string | null }> }>();
    expect(after.payments.map((p) => [p.voidedAt, p.voidReason])).toEqual([[NOW.toISOString(), 'Errore di cassa']]);

    expect((await call('GET', '/api/staff/bookings/3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b')).json()).toEqual({ error: { code: 'NOT_FOUND' } });
    expect((await call('GET', '/api/staff/bookings/non-uuid')).statusCode).toBe(400);

    const customer = await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW);
    const forbidden = await app.inject({ method: 'GET', url: `/api/staff/bookings/${id}`, headers: authHeaders(customer) });
    expect(forbidden.statusCode).toBe(403);
  });

  it('una prenotazione cancellata dal blocco per strike espone il motivo', async () => {
    const { t, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = (await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' })).json<{ id: string }>().id;
    await insertStrikeRow(t.ownerDb, customerId);
    expect((await call('POST', `/api/staff/customers/${customerId}/strikes`, { reason: 'Danni al campo' })).json()).toMatchObject({ cancelledBookingIds: [id] });
    const detail = (await call('GET', `/api/staff/bookings/${id}`)).json<{ booking: { state: string; cancelReason: string | null } }>();
    expect(detail.booking).toMatchObject({ state: 'cancelled', cancelReason: 'strike_blocked' });
  });
});

describe('gestionale: interventi straordinari dell\'admin', () => {
  it('cancellazione straordinaria: 200 da admin, 403 dalla reception, 400 senza motivo; il dettaglio riporta il motivo', async () => {
    const { t, app, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = (await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' })).json<{ id: string }>().id;
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const asAdmin = (payload?: object) =>
      app.inject({ method: 'POST', url: `/api/staff/bookings/${id}/admin-cancel`, headers: authHeaders(admin), ...(payload ? { payload } : {}) });

    expect((await call('POST', `/api/staff/bookings/${id}/admin-cancel`, { reason: 'Campo allagato' })).statusCode).toBe(403);
    expect((await asAdmin({})).statusCode).toBe(400);
    expect((await asAdmin({ reason: '  ' })).statusCode).toBe(400);
    const cancelled = await asAdmin({ reason: 'Campo allagato' });
    expect([cancelled.statusCode, cancelled.json()]).toEqual([200, expect.objectContaining({ id, state: 'cancelled', paymentState: 'none' }) as unknown]);

    const detail = (await call('GET', `/api/staff/bookings/${id}`)).json<{ booking: object }>();
    expect(detail.booking).toMatchObject({ cancelReason: 'admin_cancelled', cancelNote: 'Campo allagato', moves: [] });
  });

  it('libera il campo (M5): 200 da admin con la fine nuova e quella di prima, 403 dalla reception', async () => {
    const { t, app, call } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = await insertBookingRow(t.ownerDb, { customerId, courtName: 'Tennis 1', startsAt: rome('2026-11-02T09:30') });
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    expect((await call('POST', `/api/staff/bookings/${id}/release`)).statusCode).toBe(403);
    const released = await app.inject({ method: 'POST', url: `/api/staff/bookings/${id}/release`, headers: authHeaders(admin) });
    expect([released.statusCode, released.json()]).toEqual([200, expect.objectContaining({
      id, endsAt: rome('2026-11-02T10:15').toISOString(), originalEndsAt: rome('2026-11-02T10:30').toISOString(), paymentState: 'due',
    }) as unknown]);
    const agenda = (await call('GET', '/api/staff/agenda?date=2026-11-02')).json<Array<{ bookingId: string; originalEndsAt: string | null }>>();
    expect(agenda.find((e) => e.bookingId === id)?.originalEndsAt).toBe(rome('2026-11-02T10:30').toISOString());
  });

  it('spostamento straordinario: 200 da admin, 403 dalla reception, 400 senza motivo; il dettaglio riporta gli spostamenti', async () => {
    const { t, app, call, tennis1, calcio } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = (await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' })).json<{ id: string }>().id;
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const target = { courtId: calcio.id, startsAt: '2026-11-25T17:30:00Z' };
    const asAdmin = (payload: object) =>
      app.inject({ method: 'POST', url: `/api/staff/bookings/${id}/admin-move`, headers: authHeaders(admin), payload });

    expect((await call('POST', `/api/staff/bookings/${id}/admin-move`, { ...target, reason: 'Rete rotta' })).statusCode).toBe(403);
    expect((await asAdmin(target)).statusCode).toBe(400);
    const moved = await asAdmin({ ...target, reason: 'Rete rotta' });
    expect([moved.statusCode, moved.json()]).toEqual([200, expect.objectContaining({
      id, courtId: calcio.id, startsAt: '2026-11-25T17:30:00.000Z', endsAt: '2026-11-25T19:00:00.000Z', priceCents: 1800, state: 'active',
    }) as unknown]);

    const detail = (await call('GET', `/api/staff/bookings/${id}`)).json<{ booking: object }>();
    expect(detail.booking).toMatchObject({
      cancelNote: null,
      moves: [{
        fromCourtName: 'Tennis 1', fromStartsAt: '2026-11-03T17:00:00.000Z', toCourtName: 'Calcio', toStartsAt: '2026-11-25T17:30:00.000Z',
        reason: 'Rete rotta', movedAt: NOW.toISOString(),
      }],
    });
  });
  it('PATCH /api/staff/bookings/:id/price → 200 da admin, 403 dalla reception, 400 senza nota; il dettaglio riporta priceChanges', async () => {
    const { t, app, call, calcio } = await setup();
    const id = (await call('POST', '/api/staff/bookings/special', { courtId: calcio.id, startsAt: '2026-11-07T07:00:00Z', slotCount: 1, label: 'Torneo scuola' })).json<{ id: string }>().id;
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const patch = (headers: Record<string, string>, payload: object) =>
      app.inject({ method: 'PATCH', url: `/api/staff/bookings/${id}/price`, headers, payload });
    const asAdmin = (payload: object) => patch(authHeaders(admin), payload);

    expect((await patch(authHeaders(await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW)), { priceCents: 0, note: 'Omaggio' })).statusCode).toBe(403);
    expect((await asAdmin({ priceCents: 0 })).statusCode).toBe(400);
    const changed = await asAdmin({ priceCents: 0, note: 'Omaggio' });
    expect([changed.statusCode, changed.json()]).toEqual([200, expect.objectContaining({ id, priceCents: 0, state: 'active' }) as unknown]);

    const detail = (await call('GET', `/api/staff/bookings/${id}`)).json<{ booking: object }>();
    expect(detail.booking).toMatchObject({ priceChanges: [{ newPriceCents: 0, note: 'Omaggio', changedAt: NOW.toISOString() }] });
  });
});
