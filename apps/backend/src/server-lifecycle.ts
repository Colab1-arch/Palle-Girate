/** Parte minima dell'app Fastify usata dal ciclo di vita: permette di provarlo senza avviare un server vero. */
export interface ManagedApp {
  readonly log: {
    info(obj: object, message: string): void;
    error(obj: object, message: string): void;
  };
  close(): Promise<unknown>;
  listen(options: { host: string; port: number }): Promise<unknown>;
}

export interface ManagedDb {
  destroy(): Promise<void>;
}

/** Chiude server e database: il database si chiude sempre, gli errori si registrano e l'uscita diventa 1. */
async function closeAll(app: ManagedApp, db: ManagedDb): Promise<void> {
  try {
    await app.close();
  } catch (error) {
    app.log.error({ err: error }, 'Errore durante l\'arresto del server');
    process.exitCode = 1;
  } finally {
    try {
      await db.destroy();
    } catch (error) {
      app.log.error({ err: error }, 'Errore durante la chiusura del database');
      process.exitCode = 1;
    }
  }
}

export async function shutdownServer(app: ManagedApp, db: ManagedDb, signal: string): Promise<void> {
  app.log.info({ signal }, 'Arresto del server');
  await closeAll(app, db);
}

/** Avvia l'ascolto; se fallisce (es. porta occupata) registra l'errore, rilascia le risorse ed esce con 1. */
export async function startServer(app: ManagedApp, db: ManagedDb, address: { host: string; port: number }): Promise<void> {
  try {
    await app.listen(address);
  } catch (error) {
    app.log.error({ err: error }, 'Impossibile avviare il server');
    process.exitCode = 1;
    await closeAll(app, db);
  }
}
