import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DomainError } from '../../src/domain/errors.js';
import { buildApp } from '../../src/http/app.js';
import { parse } from '../../src/http/validation.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertCustomer, insertStaff, rome, testCipher } from '../helpers/fixtures.js';
import { APP_ORIGIN, authHeaders, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('fondamenta HTTP', () => {
  it('health e ready', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json()).toEqual({ status: 'ok' });
    const ready = await app.inject({ method: 'GET', url: '/api/ready' });
    expect([ready.statusCode, ready.json()]).toEqual([200, { status: 'ready' }]);
  });

  it('404 in JSON e header di sicurezza', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const res = await app.inject({ method: 'GET', url: '/api/inesistente' });
    expect([res.statusCode, res.json()]).toEqual([404, { error: { code: 'NOT_FOUND' } }]);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('URL malformato → 400 JSON con header di sicurezza', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const res = await app.inject({ method: 'GET', url: '/api/public/%E0%A4%A' });
    expect([res.statusCode, res.json()]).toEqual([400, { error: { code: 'INVALID_INPUT' } }]);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('ogni risposta /api ha Cache-Control: no-store, anche gli errori', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    for (const url of ['/api/health', '/api/public/info', '/api/auth/me', '/api/inesistente']) {
      expect((await app.inject({ method: 'GET', url })).headers['cache-control'], url).toBe('no-store');
    }
  });

  it('una route senza config.access impedisce l\'avvio', async () => {
    const app = await buildApp({
      db: db().appDb, cipher: testCipher, now: () => NOW,
      config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: 0, logLevel: 'silent', features: new Set() },
    });
    // A seconda di quando Fastify esegue gli hook onRoute, l'errore arriva alla registrazione o a ready().
    let registrationError: unknown;
    try {
      app.get('/api/senza-accesso', () => ({}));
    } catch (error) {
      registrationError = error;
    }
    const readyError = await app.ready().then(() => undefined, (error: unknown) => error);
    expect(String(registrationError ?? readyError)).toMatch(/config\.access/);
    await app.close();
  });

  it('accesso per ruolo, sessione assente, password da cambiare', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.get('/api/test/customer', { config: { access: 'customer' } }, () => ({ ok: true }));
      a.get('/api/test/staff', { config: { access: 'staff' } }, () => ({ ok: true }));
      a.get('/api/test/admin', { config: { access: 'admin' } }, () => ({ ok: true }));
      a.get('/api/test/any', { config: { access: 'authenticated', allowWhilePasswordChange: true } }, () => ({ ok: true }));
    });
    const customer = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const status = async (url: string, s?: Parameters<typeof authHeaders>[0]) =>
      (await app.inject({ method: 'GET', url, headers: authHeaders(s) })).statusCode;
    expect(await status('/api/test/customer')).toBe(401);
    expect([await status('/api/test/customer', customer), await status('/api/test/customer', reception)]).toEqual([200, 403]);
    expect([await status('/api/test/staff', reception), await status('/api/test/staff', admin), await status('/api/test/staff', customer)]).toEqual([200, 200, 403]);
    expect([await status('/api/test/admin', admin), await status('/api/test/admin', reception)]).toEqual([200, 403]);

    const pendingId = await insertCustomer(t.ownerDb);
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', pendingId).execute();
    const pending = await sessionFor(t.appDb, { id: pendingId, role: 'customer' }, NOW);
    const blocked = await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(pending) });
    expect([blocked.statusCode, blocked.json()]).toEqual([403, { error: { code: 'PASSWORD_CHANGE_REQUIRED' } }]);
    expect(await status('/api/test/any', pending)).toBe(200);
  });

  it('CSRF: token obbligatorio con sessione; Origin estranea rifiutata', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.post('/api/test/write', { config: { access: 'customer' } }, () => ({ ok: true }));
      a.post('/api/test/public-write', { config: { access: 'public' } }, () => ({ ok: true }));
    });
    const s = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const post = (headers: Record<string, string>, url = '/api/test/write') => app.inject({ method: 'POST', url, headers, payload: {} });
    expect((await post(authHeaders(s))).statusCode).toBe(200);
    expect((await post({ cookie: s.cookie, origin: APP_ORIGIN })).json()).toEqual({ error: { code: 'CSRF_FAILED' } });
    expect((await post({ ...authHeaders(s), 'x-csrf-token': 'falso' })).statusCode).toBe(403);
    expect((await post({ ...authHeaders(s), origin: 'https://attaccante.example' })).statusCode).toBe(403);
    expect((await post({ origin: 'https://attaccante.example' }, '/api/test/public-write')).statusCode).toBe(403);
    expect((await post({ 'sec-fetch-site': 'cross-site' }, '/api/test/public-write')).statusCode).toBe(403);
    expect((await post({}, '/api/test/public-write')).statusCode).toBe(200);
  });

  it('errori: DomainError mappati, cliente che vede FORBIDDEN riceve 404, input malformato 400/413, errori ignoti 500', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.post('/api/test/slot', { config: { access: 'public' } }, () => { throw new DomainError('SLOT_TAKEN'); });
      a.post('/api/test/rule', { config: { access: 'public' } }, () => { throw new DomainError('BOOKING_LIMIT_REACHED'); });
      a.get('/api/test/forbidden', { config: { access: 'authenticated' } }, () => { throw new DomainError('FORBIDDEN'); });
      a.post('/api/test/zod', { config: { access: 'public' } }, (req) => parse(z.object({ n: z.number() }).strict(), req.body));
      a.get('/api/test/boom', { config: { access: 'public' } }, () => { throw new Error('dettaglio interno segreto'); });
    });
    const slot = await app.inject({ method: 'POST', url: '/api/test/slot', payload: {} });
    expect([slot.statusCode, slot.json()]).toEqual([409, { error: { code: 'SLOT_TAKEN' } }]);
    expect((await app.inject({ method: 'POST', url: '/api/test/rule', payload: {} })).statusCode).toBe(422);
    const customer = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
    expect((await app.inject({ method: 'GET', url: '/api/test/forbidden', headers: authHeaders(customer) })).json()).toEqual({ error: { code: 'NOT_FOUND' } });
    expect((await app.inject({ method: 'GET', url: '/api/test/forbidden', headers: authHeaders(reception) })).statusCode).toBe(403);
    const zod = await app.inject({ method: 'POST', url: '/api/test/zod', payload: { n: 'x', extra: 1 } });
    expect(zod.statusCode).toBe(400);
    expect(zod.json()).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    const broken = await app.inject({ method: 'POST', url: '/api/test/zod', headers: { 'content-type': 'application/json' }, payload: '{"n":' });
    expect([broken.statusCode, broken.json()]).toEqual([400, { error: { code: 'INVALID_INPUT' } }]);
    const huge = await app.inject({ method: 'POST', url: '/api/test/zod', payload: { n: 1, pad: 'x'.repeat(40_000) } });
    expect(huge.statusCode).toBe(413);
    const boom = await app.inject({ method: 'GET', url: '/api/test/boom' });
    expect([boom.statusCode, boom.json()]).toEqual([500, { error: { code: 'INTERNAL' } }]);
    expect(boom.body).not.toContain('segreto');
  });

  it('una sessione scaduta o revocata vale come anonimo', async () => {
    const t = db();
    const { app, setNow } = await makeApp(t.appDb, NOW, (a) => {
      a.get('/api/test/me', { config: { access: 'authenticated' } }, (req) => ({ id: req.auth.actor?.id }));
    });
    const customerId = await insertCustomer(t.ownerDb);
    const s = await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/test/me', headers: authHeaders(s) })).json()).toEqual({ id: customerId });
    setNow(new Date(NOW.getTime() + 31 * 24 * 3600_000));
    expect((await app.inject({ method: 'GET', url: '/api/test/me', headers: authHeaders(s) })).statusCode).toBe(401);
  });
});
