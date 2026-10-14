import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/http/app.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertCustomer, rome, testCipher } from '../helpers/fixtures.js';
import { APP_ORIGIN, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('log', () => {
  it('non contengono password, cookie di sessione né token CSRF', async () => {
    const t = db();
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const app = await buildApp({
      db: t.appDb, cipher: testCipher, now: () => NOW,
      config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: false, logLevel: 'info', logStream },
    });
    // Route sonda: registra gli header grezzi della richiesta, così la redazione configurata ha qualcosa da oscurare.
    app.get('/api/test/log-headers', { config: { access: 'public' } }, (request) => {
      request.log.info({ headers: request.headers }, 'probe');
      request.log.info({ body: { password: 'Tennis sul lago 7' } }, 'probe-body');
      return { ok: true };
    });
    await app.ready();
    const login = await setPassword(t.ownerDb, await insertCustomer(t.ownerDb), 'Tennis sul lago 7');
    await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: 'Password-Sbagliata-42' } });
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: 'Tennis sul lago 7' } });
    const token = String(res.headers['set-cookie']).split(';')[0]?.split('=')[1] ?? '';
    const csrfToken = res.json<{ csrfToken: string }>().csrfToken;
    const headers = { cookie: `__Host-pg_session=${token}`, 'x-csrf-token': csrfToken };
    await app.inject({ method: 'GET', url: '/api/auth/me', headers });
    await app.inject({ method: 'GET', url: '/api/test/log-headers', headers });
    await app.close();
    const all = lines.join('\n');
    expect(all.length).toBeGreaterThan(0);
    expect(token).not.toBe('');
    expect(csrfToken).not.toBe('');
    expect(all).toContain('"msg":"probe"');
    expect(all).toContain('"msg":"probe-body"');
    expect(all).toContain('[redatto]');
    for (const secret of ['Tennis sul lago 7', 'Password-Sbagliata-42', token, csrfToken]) expect(all).not.toContain(secret);
  });
});
