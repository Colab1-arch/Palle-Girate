import { describe, expect, it } from 'vitest';
import { cookieOriginWarning, parseMigrateEnv, parseServerEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://palle_app:pw@127.0.0.1:5432/palle_girate',
  ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENCRYPTION_ACTIVE_KEY_ID: '1',
  APP_ORIGIN: 'http://localhost:3000',
};

describe('parseServerEnv', () => {
  it('valori di default sicuri', () => {
    expect(parseServerEnv(base)).toMatchObject({ COOKIE_SECURE: true, TRUST_PROXY: 0, HOST: '127.0.0.1', PORT: 3000, LOG_LEVEL: 'info', JOBS_ENABLED: true });
  });

  it('FEATURES assente o vuota: nessuna funzione accesa', () => {
    expect(parseServerEnv({ ...base }).FEATURES.size).toBe(0);
    expect(parseServerEnv({ ...base, FEATURES: '' }).FEATURES.size).toBe(0);
  });

  it('FEATURES legge un elenco separato da virgole, spazi e voci vuote ignorati', () => {
    expect([...parseServerEnv({ ...base, FEATURES: ' disputes, ,registration ' }).FEATURES].sort()).toEqual(['disputes', 'registration']);
  });

  it('FEATURES con un nome sconosciuto blocca l\'avvio e nomina il valore', () => {
    expect(() => parseServerEnv({ ...base, FEATURES: 'disputes,chat' })).toThrow(/chat/);
  });

  it('valori espliciti e conversioni', () => {
    expect(parseServerEnv({ ...base, COOKIE_SECURE: 'false', TRUST_PROXY: '2', PORT: '8081', HOST: '0.0.0.0', JOBS_ENABLED: 'false' }))
      .toMatchObject({ COOKIE_SECURE: false, TRUST_PROXY: 2, PORT: 8081, HOST: '0.0.0.0', JOBS_ENABLED: false });
  });

  it('rifiuta configurazioni pericolose o errate', () => {
    for (const patch of [
      { DATABASE_URL: 'mysql://x' }, { APP_ORIGIN: 'http://localhost:3000/' }, { APP_ORIGIN: 'non-un-url' },
      { APP_ORIGIN: 'http://localhost:3000/x' }, { APP_ORIGIN: 'javascript:alert(1)' }, { APP_ORIGIN: 'ftp://x' },
      { PORT: '70000' }, { COOKIE_SECURE: 'si' }, { JOBS_ENABLED: 'forse' }, { ENCRYPTION_KEYS: '' },
    ]) {
      expect(() => { parseServerEnv({ ...base, ...patch }); }, JSON.stringify(patch)).toThrow();
    }
  });

  it('TRUST_PROXY è il numero di proxy: 0, 1, 2 accettati, false vale 0', () => {
    for (const [value, hops] of [['0', 0], ['1', 1], ['2', 2], ['5', 5], ['false', 0]] as const) {
      expect(parseServerEnv({ ...base, TRUST_PROXY: value }).TRUST_PROXY, value).toBe(hops);
    }
  });

  it('TRUST_PROXY=true e valori non numerici sono rifiutati con un messaggio chiaro', () => {
    expect(() => parseServerEnv({ ...base, TRUST_PROXY: 'true' })).toThrow('TRUST_PROXY=true non è sicuro: indica il numero di proxy davanti al backend (1 con nginx, 2 con Caddy + nginx).');
    for (const value of ['abc', '6', '-1', '1.5', '']) {
      expect(() => { parseServerEnv({ ...base, TRUST_PROXY: value }); }, value).toThrow(/TRUST_PROXY/);
    }
  });

  it('un URL del database rotto da caratteri speciali dà un errore che nomina la variabile e non rivela la password', () => {
    const secret = 'pa#ss-segreta';
    const check = (run: () => unknown, name: string) => {
      let message = '';
      try {
        run();
      } catch (error) {
        message = String(error);
      }
      expect(message).toContain(name);
      expect(message).toContain('encodeURIComponent');
      expect(message).not.toContain(secret);
      expect(message).not.toContain('segreta');
    };
    check(() => parseServerEnv({ ...base, DATABASE_URL: `postgres://palle_app:${secret}@127.0.0.1:5432/palle_girate` }), 'DATABASE_URL');
    check(() => parseMigrateEnv({ DATABASE_URL_OWNER: `postgres://palle_owner:${secret}@127.0.0.1:5432/palle_girate`, APP_DB_PASSWORD: 'x'.repeat(16) }), 'DATABASE_URL_OWNER');
  });

  it('rifiuta URL del database senza utente, host o database', () => {
    for (const url of ['postgres://127.0.0.1:5432/db', 'postgres://u:p@/db', 'postgres://u:p@127.0.0.1:5432', 'postgres://u:p@127.0.0.1:5432/']) {
      expect(() => { parseServerEnv({ ...base, DATABASE_URL: url }); }, url).toThrow(/DATABASE_URL/);
    }
  });
});

describe('cookieOriginWarning', () => {
  it('avvisa con cookie sicuro su un\'origine http non locale', () => {
    expect(cookieOriginWarning({ COOKIE_SECURE: true, APP_ORIGIN: 'http://192.168.1.10' })).toMatch(/non salverà il cookie/);
  });

  it('nessun avviso con localhost, 127.0.0.1, https o cookie non sicuro', () => {
    for (const env of [
      { COOKIE_SECURE: true, APP_ORIGIN: 'http://localhost:8080' }, { COOKIE_SECURE: true, APP_ORIGIN: 'http://127.0.0.1:8080' },
      { COOKIE_SECURE: true, APP_ORIGIN: 'https://prenota.example.it' }, { COOKIE_SECURE: false, APP_ORIGIN: 'http://192.168.1.10' },
    ]) {
      expect(cookieOriginWarning(env), JSON.stringify(env)).toBeUndefined();
    }
  });
});
