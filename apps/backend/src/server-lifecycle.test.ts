import { afterEach, describe, expect, it } from 'vitest';
import { shutdownServer, startJobsUnlessShuttingDown, startServer, type ManagedApp, type ManagedDb } from './server-lifecycle.js';

interface Calls {
  errors: string[];
  infos: string[];
  closed: number;
  destroyed: number;
  /** Ordine delle chiusure, per verificare che lo scheduler si fermi prima di server e database. */
  order: string[];
}

function fakes(options: { listenError?: Error; closeError?: Error; destroyError?: Error } = {}): { app: ManagedApp; db: ManagedDb; calls: Calls } {
  const calls: Calls = { errors: [], infos: [], closed: 0, destroyed: 0, order: [] };
  const app: ManagedApp = {
    log: {
      info: (_obj, message) => { calls.infos.push(message); },
      error: (_obj, message) => { calls.errors.push(message); },
    },
    close: () => {
      calls.closed += 1;
      calls.order.push('close');
      return options.closeError ? Promise.reject(options.closeError) : Promise.resolve();
    },
    listen: () => (options.listenError ? Promise.reject(options.listenError) : Promise.resolve()),
  };
  const db: ManagedDb = {
    destroy: () => {
      calls.destroyed += 1;
      calls.order.push('destroy');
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

describe('shutdownServer con lo scheduler', () => {
  it('ferma lo scheduler prima di chiudere il server e il database', async () => {
    const { app, db, calls } = fakes();
    const scheduler = { stop: () => { calls.order.push('stop'); return Promise.resolve(); } };
    await shutdownServer(app, db, 'SIGTERM', scheduler);
    expect(calls.order).toEqual(['stop', 'close', 'destroy']);
  });

  it("se stop() fallisce registra l'errore, chiude comunque server e database ed esce con 1", async () => {
    const { app, db, calls } = fakes();
    const scheduler = { stop: () => Promise.reject(new Error('giro bloccato')) };
    await expect(shutdownServer(app, db, 'SIGTERM', scheduler)).resolves.toBeUndefined();
    expect(calls.errors).toEqual(["Errore durante l'arresto dello scheduler"]);
    expect(calls.order).toEqual(['close', 'destroy']);
    expect(process.exitCode).toBe(1);
  });
});

describe('startServer', () => {
  it('avvio riuscito: non tocca database né codice di uscita', async () => {
    const { app, db, calls } = fakes();
    await expect(startServer(app, db, { host: '127.0.0.1', port: 3000 })).resolves.toBe(true);
    expect(calls).toMatchObject({ closed: 0, destroyed: 0, errors: [] });
    expect(process.exitCode).toBeUndefined();
  });

  it('listen fallisce (es. EADDRINUSE): registra l\'errore, chiude server e database, esce con 1', async () => {
    const { app, db, calls } = fakes({ listenError: new Error('EADDRINUSE') });
    await expect(startServer(app, db, { host: '127.0.0.1', port: 3000 })).resolves.toBe(false);
    expect(calls.errors).toEqual(['Impossibile avviare il server']);
    expect(calls).toMatchObject({ closed: 1, destroyed: 1 });
    expect(process.exitCode).toBe(1);
  });
});

describe('startJobsUnlessShuttingDown', () => {
  it("avvia lo scheduler se nessun arresto è in corso", () => {
    const scheduler = { stop: () => Promise.resolve() };
    let started = 0;
    expect(startJobsUnlessShuttingDown(() => false, () => { started += 1; return scheduler; })).toBe(scheduler);
    expect(started).toBe(1);
  });

  it("se un segnale di arresto è arrivato durante l'avvio non avvia lo scheduler (il database è già chiuso)", () => {
    let started = 0;
    expect(startJobsUnlessShuttingDown(() => true, () => { started += 1; return { stop: () => Promise.resolve() }; })).toBeUndefined();
    expect(started).toBe(0);
  });
});
