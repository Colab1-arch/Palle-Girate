import { describe, expect, it } from 'vitest';
import { parseServerEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://palle_app:pw@127.0.0.1:5432/palle_girate',
  ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENCRYPTION_ACTIVE_KEY_ID: '1',
  APP_ORIGIN: 'http://localhost:3000',
};

describe('parseServerEnv', () => {
  it('valori di default sicuri', () => {
    expect(parseServerEnv(base)).toMatchObject({ COOKIE_SECURE: true, TRUST_PROXY: false, HOST: '127.0.0.1', PORT: 3000, LOG_LEVEL: 'info', JOBS_ENABLED: true });
  });

  it('valori espliciti e conversioni', () => {
    expect(parseServerEnv({ ...base, COOKIE_SECURE: 'false', TRUST_PROXY: 'true', PORT: '8081', HOST: '0.0.0.0', JOBS_ENABLED: 'false' }))
      .toMatchObject({ COOKIE_SECURE: false, TRUST_PROXY: true, PORT: 8081, HOST: '0.0.0.0', JOBS_ENABLED: false });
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
});
