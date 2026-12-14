import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup(options: { privacyRead?: boolean } = {}) {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const customerId = await insertCustomer(t.ownerDb, { privacyRead: false, ...options });
  const session = await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(session), ...(payload ? { payload } : {}) });
  return { t, app, customerId, session, call };
}

describe('informativa privacy', () => {
  it('un cliente che non ha letto l\'informativa riceve 403 PRIVACY_NOTICE_REQUIRED su /api/me/status', async () => {
    const { call } = await setup();
    const res = await call('GET', '/api/me/status');
    expect([res.statusCode, res.json()]).toEqual([403, { error: { code: 'PRIVACY_NOTICE_REQUIRED' } }]);
  });

  it('/api/auth/me risponde e dice privacyPending: true', async () => {
    const { call, customerId } = await setup();
    const res = await call('GET', '/api/auth/me');
    expect(res.statusCode).toBe(200);
    expect(res.json<{ user: unknown }>().user).toMatchObject({ id: customerId, privacyPending: true });
  });

  it('POST /api/me/privacy/read → 204, poi /api/me/status 200 e privacyPending: false; la data è salvata una volta sola', async () => {
    const { t, call, customerId, session } = await setup();
    const read = await call('POST', '/api/me/privacy/read');
    expect(read.statusCode).toBe(204);
    expect((await call('GET', '/api/me/status')).statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me')).json<{ user: unknown }>().user).toMatchObject({ privacyPending: false });
    const first = await t.ownerDb.selectFrom('customers').select('privacy_read_at').where('user_id', '=', customerId).executeTakeFirstOrThrow();
    expect(first.privacy_read_at).toEqual(NOW);
    const later = await makeApp(t.appDb, rome('2026-11-05T10:00'));
    expect((await later.app.inject({ method: 'POST', url: '/api/me/privacy/read', headers: authHeaders(session) })).statusCode).toBe(204);
    const second = await t.ownerDb.selectFrom('customers').select('privacy_read_at').where('user_id', '=', customerId).executeTakeFirstOrThrow();
    expect(second.privacy_read_at).toEqual(NOW);
    const audit = await t.ownerDb.selectFrom('audit_log').select('id').where('action', '=', 'customer.privacy_read').execute();
    expect(audit).toHaveLength(1);
  });

  it('con password temporanea il cambio password funziona; dopo il cambio serve ancora l\'informativa', async () => {
    const { t, app, customerId } = await setup();
    const login = await setPassword(t.ownerDb, customerId, 'Tennis sul lago 7');
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', customerId).execute();
    const session = await loginAs(app, login, 'Tennis sul lago 7');
    const change = await app.inject({
      method: 'POST', url: '/api/auth/change-password', headers: authHeaders(session),
      payload: { currentPassword: 'Tennis sul lago 7', newPassword: 'Bocce sotto la luna 4' },
    });
    expect(change.statusCode).toBe(200);
    const fresh = { cookie: String(change.headers['set-cookie']).split(';')[0] ?? '', csrf: change.json<{ csrfToken: string }>().csrfToken };
    const status = await app.inject({ method: 'GET', url: '/api/me/status', headers: authHeaders(fresh) });
    expect([status.statusCode, status.json()]).toEqual([403, { error: { code: 'PRIVACY_NOTICE_REQUIRED' } }]);
  });

  it('lo staff non ha mai privacyPending', async () => {
    const { t, app } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const session = await sessionFor(t.appDb, admin, NOW);
    const res = await app.inject({ method: 'GET', url: '/api/auth/me', headers: authHeaders(session) });
    expect(res.json<{ user: unknown }>().user).toMatchObject({ role: 'admin', privacyPending: false });
  });
});
