import { afterEach, describe, expect, it } from 'vitest';
import { shutdownServer, startServer, type ManagedApp, type ManagedDb } from './server-lifecycle.js';

interface Calls {
  errors: string[];
  infos: string[];
  closed: number;
  destroyed: number;
}

function fakes(options: { listenError?: Error; closeError?: Error; destroyError?: Error } = {}): { app: ManagedApp; db: ManagedDb; calls: Calls } {
  const calls: Calls = { errors: [], infos: [], closed: 0, destroyed: 0 };
  const app: ManagedApp = {
    log: {
      info: (_obj, message) => { calls.infos.push(message); },
      error: (_obj, message) => { calls.errors.push(message); },
    },
    close: () => {
      calls.closed += 1;
      return options.closeError ? Promise.reject(options.closeError) : Promise.resolve();
    },
    listen: () => (options.listenError ? Promise.reject(options.listenError) : Promise.resolve()),
  };
  const db: ManagedDb = {
    destroy: () => {
      calls.destroyed += 1;
      return options.destroyError ? Promise.reject(options.destroyError) : Promise.resolve();
    },
  };
  return { app, db, calls };
}

afterEach(() => {
  process.exitCode = undefined;
});

describe('shutdownServer', () => {
  it('arresto pulito: chiude il server e il database, nessun errore', async () => {
    const { app, db, calls } = fakes();
    await shutdownServer(app, db, 'SIGTERM');
    expect(calls).toMatchObject({ closed: 1, destroyed: 1, errors: [], infos: ['Arresto del server'] });
    expect(process.exitCode).toBeUndefined();
  });

  it('se la chiusura del server fallisce registra l\'errore, chiude comunque il database ed esce con 1', async () => {
    const { app, db, calls } = fakes({ closeError: new Error('boom') });
    await expect(shutdownServer(app, db, 'SIGINT')).resolves.toBeUndefined();
    expect(calls.errors).toEqual(['Errore durante l\'arresto del server']);
    expect(calls.destroyed).toBe(1);
    expect(process.exitCode).toBe(1);
  });

  it('se anche la chiusura del database fallisce non lascia rifiuti non gestiti', async () => {
    const { app, db, calls } = fakes({ closeError: new Error('boom'), destroyError: new Error('db') });
    await expect(shutdownServer(app, db, 'SIGINT')).resolves.toBeUndefined();
    expect(calls.errors).toHaveLength(2);
    expect(process.exitCode).toBe(1);
  });
});

describe('startServer', () => {
  it('avvio riuscito: non tocca database né codice di uscita', async () => {
    const { app, db, calls } = fakes();
    await startServer(app, db, { host: '127.0.0.1', port: 3000 });
    expect(calls).toMatchObject({ closed: 0, destroyed: 0, errors: [] });
    expect(process.exitCode).toBeUndefined();
  });

  it('listen fallisce (es. EADDRINUSE): registra l\'errore, chiude server e database, esce con 1', async () => {
    const { app, db, calls } = fakes({ listenError: new Error('EADDRINUSE') });
    await expect(startServer(app, db, { host: '127.0.0.1', port: 3000 })).resolves.toBeUndefined();
    expect(calls.errors).toEqual(['Impossibile avviare il server']);
    expect(calls).toMatchObject({ closed: 1, destroyed: 1 });
    expect(process.exitCode).toBe(1);
  });
});
