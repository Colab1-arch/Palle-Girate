import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/http/app.js';
import { useTestDatabase } from '../helpers/db.js';
import { rome, testCipher } from '../helpers/fixtures.js';
import { APP_ORIGIN } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function ipSeenBy(trustProxy: number): Promise<string> {
  const app = await buildApp({
    db: db().appDb, cipher: testCipher, now: () => NOW,
    config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy, logLevel: 'silent' },
  });
  // Sonda registrata solo qui, sull'istanza di prova: nessuna route di test nel codice di produzione.
  app.get('/api/test/ip', { config: { access: 'public' } }, (request) => ({ ip: request.ip }));
  await app.ready();
  try {
    const res = await app.inject({ method: 'GET', url: '/api/test/ip', headers: { 'x-forwarded-for': '6.6.6.6, 1.2.3.4' } });
    return res.json<{ ip: string }>().ip;
  } finally {
    await app.close();
  }
}

describe('trustProxy come numero di passaggi', () => {
  it('con 1 l\'IP è l\'ultimo valore di X-Forwarded-For (quello scritto dal proxy fidato), non il primo falsificabile', async () => {
    expect(await ipSeenBy(1)).toBe('1.2.3.4');
  });

  it('con 0 l\'header è ignorato e l\'IP è quello del socket', async () => {
    expect(await ipSeenBy(0)).toBe('127.0.0.1');
  });
});
