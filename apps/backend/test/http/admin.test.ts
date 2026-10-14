import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
  const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
  const as = (s: typeof admin) => (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(s), ...(payload ? { payload } : {}) });
  return { t, app, adminCall: as(admin), receptionCall: as(reception) };
}

describe('gestionale admin', () => {
  it('account reception: crea, primo accesso con password temporanea, disattiva (sessione revocata)', async () => {
    const { app, adminCall, receptionCall } = await setup();
    expect((await receptionCall('POST', '/api/admin/staff', { login: 'marco.b' })).statusCode).toBe(403);
    const created = await adminCall('POST', '/api/admin/staff', { login: 'marco.b' });
    expect(created.statusCode).toBe(201);
    const { userId, temporaryPassword } = created.json<{ userId: string; temporaryPassword: string }>();
    const marco = await loginAs(app, 'marco.b', temporaryPassword);
    expect((await adminCall('GET', '/api/admin/staff')).json<Array<{ login: string }>>().map((s) => s.login)).toContain('marco.b');
    expect((await adminCall('POST', `/api/admin/staff/${userId}/disable`)).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: authHeaders(marco) })).statusCode).toBe(401);
    expect((await adminCall('POST', '/api/admin/staff', { login: 'marco.b' })).json()).toEqual({ error: { code: 'LOGIN_TAKEN' } });
  });

  it('condoni e annullo pagamento con motivazione obbligatoria', async () => {
    const { t, adminCall, receptionCall } = await setup();
    const id = await insertCustomer(t.ownerDb);
    const fine = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, id, { bookingId: fine });
    const manual = await insertStrikeRow(t.ownerDb, id);
    expect((await adminCall('POST', `/api/admin/strikes/${manual}/remove`, {})).statusCode).toBe(400);
    expect((await receptionCall('POST', `/api/admin/strikes/${manual}/remove`, { note: 'x' })).statusCode).toBe(403);
    expect((await adminCall('POST', `/api/admin/strikes/${manual}/remove`, { note: 'Contestazione accolta' })).statusCode).toBe(204);
    expect((await adminCall('POST', `/api/admin/bookings/${fine}/waive`, { note: 'Errore di registrazione' })).json()).toEqual({ strikesCleared: 1 });
    const future = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-05T18:00') });
    const paymentId = (await receptionCall('POST', `/api/staff/bookings/${future}/payments`, {})).json<{ paymentId: string }>().paymentId;
    expect((await adminCall('POST', `/api/admin/payments/${paymentId}/void`, { reason: 'Prenotazione sbagliata' })).statusCode).toBe(204);
  });

  it('prezzi, impostazioni e modifica dell\'anagrafica di un cliente', async () => {
    const { t, adminCall, receptionCall } = await setup();
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    expect((await receptionCall('PUT', `/api/admin/courts/${bocce.id}/price`, { priceCents: 1200 })).statusCode).toBe(403);
    expect((await adminCall('PUT', `/api/admin/courts/${bocce.id}/price`, { priceCents: 1200 })).statusCode).toBe(204);
    const settings = await adminCall('PATCH', '/api/admin/settings', { rules: { maxActiveBookings: 4 } });
    expect(settings.json()).toMatchObject({ settings: { rules: { maxActiveBookings: 4 } }, bookingsOutsideHours: [] });
    expect((await adminCall('PATCH', '/api/admin/settings', { hours: { open: '22:00', close: '09:00' } })).json()).toEqual({ error: { code: 'INVALID_INPUT' } });
    for (const maxActiveBookings of [21, 5_000_000_000]) {
      const res = await adminCall('PATCH', '/api/admin/settings', { rules: { maxActiveBookings } });
      expect(res.statusCode).toBe(400);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('INVALID_INPUT');
    }
    const id = await insertCustomer(t.ownerDb);
    expect((await adminCall('PATCH', `/api/admin/customers/${id}`, { lastName: 'Verdi' })).statusCode).toBe(204);
    expect((await receptionCall('PATCH', `/api/admin/customers/${id}`, { lastName: 'Neri' })).statusCode).toBe(403);
  });

  it('lettura impostazioni: orari, regole e informazioni sulla struttura; vietata alla reception', async () => {
    const { t, adminCall, receptionCall } = await setup();
    expect((await receptionCall('GET', '/api/admin/settings')).statusCode).toBe(403);
    const before = await adminCall('GET', '/api/admin/settings');
    expect([before.statusCode, before.json()]).toEqual([200, {
      hours: { open: '08:00', close: '23:00' },
      rules: { cancellationWindowMinutes: 120, bookingHorizonDays: 14, maxActiveBookings: 3, strikeBlockThreshold: 2 },
      facilityInfo: {},
    }]);
    await t.ownerDb.updateTable('settings').set({ facility_info: JSON.stringify({ address: 'Via del Lago 1' }) }).execute();
    await adminCall('PATCH', '/api/admin/settings', { rules: { maxActiveBookings: 4 } });
    expect((await adminCall('GET', '/api/admin/settings')).json()).toMatchObject({ rules: { maxActiveBookings: 4 }, facilityInfo: { address: 'Via del Lago 1' } });
  });
});
