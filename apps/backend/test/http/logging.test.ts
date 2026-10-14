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
    await app.ready();
    const login = await setPassword(t.ownerDb, await insertCustomer(t.ownerDb), 'Tennis sul lago 7');
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: 'Tennis sul lago 7' } });
    const token = String(res.headers['set-cookie']).split(';')[0]?.split('=')[1] ?? '';
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: `__Host-pg_session=${token}`, 'x-csrf-token': 'qualcosa' } });
    await app.close();
    const all = lines.join('\n');
    expect(all.length).toBeGreaterThan(0);
    for (const secret of ['Tennis sul lago 7', token, res.json<{ csrfToken: string }>().csrfToken]) expect(all).not.toContain(secret);
  });
});
