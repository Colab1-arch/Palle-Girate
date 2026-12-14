import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/http/app.js';
import { useTestDatabase } from '../helpers/db.js';
import { rome, testCipher } from '../helpers/fixtures.js';
import { APP_ORIGIN } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function ipSeenBy(trustProxy: number, forwardedFor = '6.6.6.6, 1.2.3.4', remoteAddress?: string): Promise<string> {
  const app = await buildApp({
    db: db().appDb, cipher: testCipher, now: () => NOW,
    config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy, logLevel: 'silent', features: new Set() },
  });
  // Sonda registrata solo qui, sull'istanza di prova: nessuna route di test nel codice di produzione.
  app.get('/api/test/ip', { config: { access: 'public' } }, (request) => ({ ip: request.ip }));
  await app.ready();
  try {
    const res = await app.inject({ method: 'GET', url: '/api/test/ip', headers: { 'x-forwarded-for': forwardedFor }, ...(remoteAddress ? { remoteAddress } : {}) });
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

  it('un peer con indirizzo pubblico non è fidato nemmeno con trustProxy 1: X-Forwarded-For non conta', async () => {
    expect(await ipSeenBy(1, '6.6.6.6', '8.8.8.8')).toBe('8.8.8.8');
  });

  it('con 2 proxy: si salta un hop privato, ma non uno pubblico', async () => {
    expect(await ipSeenBy(2, '6.6.6.6, 10.0.0.5')).toBe('6.6.6.6');
    expect(await ipSeenBy(2, '6.6.6.6, 1.2.3.4')).toBe('1.2.3.4');
  });

  it('indirizzi privati, link-local e IPv4-mapped sono fidati; quelli pubblici no', async () => {
    for (const peer of ['172.18.0.3', '192.168.1.9', '169.254.1.1', '::1', 'fe80::1', 'fd00::5', '::ffff:172.18.0.3']) {
      expect(await ipSeenBy(1, '6.6.6.6', peer), peer).toBe('6.6.6.6');
    }
    for (const peer of ['172.32.0.1', '11.0.0.1', '2001:4860::1', '::ffff:8.8.8.8']) {
      expect(await ipSeenBy(1, '6.6.6.6', peer), peer).toBe(peer);
    }
  });
});
