import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { VALID_PROFILE, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { APP_ORIGIN, COOKIE_NAME, authHeaders, cookieFrom, loginAs, makeApp, sessionFor, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const PASSWORD = 'Tennis sul lago 7';

describe('registrazione', () => {
  it('crea il cliente con tessera in attesa; password debole, campi extra ed email duplicata rifiutati', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const register = (payload: object) => app.inject({ method: 'POST', url: '/api/auth/register', headers: { origin: APP_ORIGIN }, payload });
    const ok = await register({ ...VALID_PROFILE, password: PASSWORD });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ cardNumber: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{10}$/) as unknown });
    const weak = await register({ ...VALID_PROFILE, email: 'altro@example.test', password: 'corta' });
    expect([weak.statusCode, weak.json()]).toEqual([400, { error: { code: 'WEAK_PASSWORD', details: { problem: 'TOO_SHORT' } } }]);
    expect((await register({ ...VALID_PROFILE, email: 'terzo@example.test', password: PASSWORD, role: 'admin' })).statusCode).toBe(400);
    expect((await register({ ...VALID_PROFILE, password: PASSWORD })).json()).toEqual({ error: { code: 'EMAIL_TAKEN' } });
  });
});

describe('login', () => {
  it('cookie sicuro, token CSRF, /me; il cliente in attesa di attivazione può accedere ma non prenotare', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb, { cardStatus: 'pending' });
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const setCookie = String(res.headers['set-cookie']);
    // eslint-disable-next-line security/detect-non-literal-regexp -- COOKIE_NAME è una costante di test senza metacaratteri
    expect(setCookie).toMatch(new RegExp(`^${COOKIE_NAME}=[A-Za-z0-9_-]{43};`));
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(setCookie).toContain(flag);
    const body: { user: unknown; csrfToken: string } = res.json();
    expect(body.user).toEqual({ id: customerId, role: 'customer', mustChangePassword: false, privacyPending: false, locale: 'it' });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookieFrom(res) } });
    expect(me.json()).toEqual({ user: body.user, csrfToken: body.csrfToken });
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'details']).where('action', '=', 'auth.login').execute();
    expect(audit).toEqual([{ action: 'auth.login', details: {} }]);
  });

  it('stessa risposta per utente inesistente, password sbagliata e account disattivato', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const login = await setPassword(t.ownerDb, reception.id, PASSWORD);
    const attempt = async (l: string, p: string) => {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login: l, password: p } });
      return [r.statusCode, r.body];
    };
    const expected = [401, JSON.stringify({ error: { code: 'INVALID_CREDENTIALS' } })];
    expect(await attempt('nessuno', PASSWORD)).toEqual(expected);
    expect(await attempt(login, 'Sbagliata-123')).toEqual(expected);
    await t.ownerDb.updateTable('users').set({ status: 'disabled' }).where('id', '=', reception.id).execute();
    expect(await attempt(login, PASSWORD)).toEqual(expected);
  });

  it('dopo 5 errori l\'account è bloccato 15 minuti, anche con la password giusta', async () => {
    const t = db();
    const { app, setNow } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const attempt = (p: string) => app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: p } });
    for (let i = 0; i < 5; i++) expect((await attempt('Sbagliata-123')).statusCode).toBe(401);
    expect((await attempt(PASSWORD)).json()).toEqual({ error: { code: 'TOO_MANY_ATTEMPTS' } });
    setNow(new Date(NOW.getTime() + 15 * 60_000 + 1));
    expect((await attempt(PASSWORD)).statusCode).toBe(200);
  });

  it('5 errori da un IP non bloccano lo stesso account da un altro IP', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const login = await setPassword(t.ownerDb, await insertCustomer(t.ownerDb), PASSWORD);
    const attempt = (p: string, remoteAddress: string) =>
      app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress, headers: { origin: APP_ORIGIN }, payload: { login, password: p } });
    for (let i = 0; i < 5; i++) expect((await attempt('Sbagliata-123', '10.0.0.1')).statusCode).toBe(401);
    expect((await attempt(PASSWORD, '10.0.0.1')).json()).toEqual({ error: { code: 'TOO_MANY_ATTEMPTS' } });
    expect((await attempt(PASSWORD, '10.0.0.2')).statusCode).toBe(200);
  });

  it('rate limit per IP: oltre 20 tentativi al minuto → 429', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login: `u${i}`, password: 'x' } });
      codes.push(r.statusCode);
    }
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes[20]).toBe(429);
  });

  it('un nuovo login revoca la sessione precedente dello stesso browser', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const first = await loginAs(app, login, PASSWORD);
    const second = await app.inject({ method: 'POST', url: '/api/auth/login', headers: authHeaders(first), payload: { login, password: PASSWORD } });
    expect(second.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: first.cookie } })).statusCode).toBe(401);
  });
});

describe('reception spenta e admin con email', () => {
  it('senza reception, un account reception non entra: stesse credenziali, 401 INVALID_CREDENTIALS', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, undefined, { features: [] });
    const reception = await insertStaff(t.ownerDb, 'reception');
    const login = await setPassword(t.ownerDb, reception.id, PASSWORD);
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: PASSWORD } });
    expect([res.statusCode, res.json()]).toEqual([401, { error: { code: 'INVALID_CREDENTIALS' } }]);
  });

  it('senza reception, una sessione reception già aperta viene revocata alla prima richiesta', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, undefined, { features: [] });
    const reception = await insertStaff(t.ownerDb, 'reception');
    const s = await sessionFor(t.appDb, reception, NOW);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: s.cookie } });
    expect([me.statusCode, me.json()]).toEqual([401, { error: { code: 'UNAUTHENTICATED' } }]);
    const rows = await t.ownerDb.selectFrom('sessions').select('revoked_at').where('user_id', '=', reception.id).execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.revoked_at).not.toBeNull();
  });

  it('l\'admin entra con la sua email', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, undefined, { features: [] });
    const admin = await insertStaff(t.ownerDb, 'admin');
    await t.ownerDb.updateTable('users').set({ login: 'gabbiotto@example.test' }).where('id', '=', admin.id).execute();
    await setPassword(t.ownerDb, admin.id, PASSWORD);
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login: 'Gabbiotto@Example.test', password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ user: { role: string } }>().user.role).toBe('admin');
  });
});

describe('logout e cambio password', () => {
  it('logout revoca la sessione e cancella il cookie', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const s = await loginAs(app, await setPassword(t.ownerDb, customerId, PASSWORD), PASSWORD);
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: authHeaders(s) });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain(`${COOKIE_NAME}=;`);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: s.cookie } })).statusCode).toBe(401);
  });

  it('logout con sessione scaduta o già revocata risponde 204 e cancella comunque il cookie', async () => {
    const t = db();
    const { app, setNow } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const s = await loginAs(app, await setPassword(t.ownerDb, customerId, PASSWORD), PASSWORD);
    setNow(new Date(NOW.getTime() + 31 * 24 * 3_600_000));
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: authHeaders(s) });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain(`${COOKIE_NAME}=;`);
    const anonymous = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { origin: APP_ORIGIN } });
    expect([anonymous.statusCode, String(anonymous.headers['set-cookie'])]).toEqual([204, expect.stringContaining(`${COOKIE_NAME}=;`) as unknown]);
  });

  it('password temporanea: tutto bloccato tranne il cambio; dopo il cambio la vecchia sessione non vale più', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.get('/api/test/customer', { config: { access: 'customer' } }, () => ({ ok: true }));
    });
    const customerId = await insertCustomer(t.ownerDb);
    const login = await setPassword(t.ownerDb, customerId, 'Temporanea-Xy7k');
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', customerId).execute();
    const s = await loginAs(app, login, 'Temporanea-Xy7k');
    expect((await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(s) })).statusCode).toBe(403);
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: authHeaders(s), payload: { currentPassword: 'no', newPassword: PASSWORD } });
    expect(wrong.json()).toEqual({ error: { code: 'WRONG_PASSWORD' } });
    const changed = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: authHeaders(s), payload: { currentPassword: 'Temporanea-Xy7k', newPassword: PASSWORD } });
    expect(changed.statusCode).toBe(200);
    const fresh = { cookie: cookieFrom(changed), csrf: (changed.json<{ csrfToken: string }>()).csrfToken };
    expect((await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(s) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(fresh) })).statusCode).toBe(200);
  });
});
