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

/** Parte minima dello scheduler dei job usata dal ciclo di vita. */
export interface ManagedScheduler {
  stop(): Promise<void>;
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

/** Arresto ordinato: prima lo scheduler (attende il giro in corso), poi server e database. */
export async function shutdownServer(app: ManagedApp, db: ManagedDb, signal: string, scheduler?: ManagedScheduler): Promise<void> {
  app.log.info({ signal }, 'Arresto del server');
  try {
    await scheduler?.stop();
  } catch (error) {
    app.log.error({ err: error }, "Errore durante l'arresto dello scheduler");
    process.exitCode = 1;
  }
  await closeAll(app, db);
}

/**
 * Avvia l'ascolto; se fallisce (es. porta occupata) registra l'errore, rilascia le risorse ed esce con 1.
 * Restituisce true se l'ascolto è partito.
 */
export async function startServer(app: ManagedApp, db: ManagedDb, address: { host: string; port: number }): Promise<boolean> {
  try {
    await app.listen(address);
    return true;
  } catch (error) {
    app.log.error({ err: error }, 'Impossibile avviare il server');
    process.exitCode = 1;
    await closeAll(app, db);
    return false;
  }
}

/**
 * Avvia lo scheduler solo se nel frattempo non è arrivato un segnale di arresto: in quel caso server e database
 * sono già stati chiusi e lo scheduler lavorerebbe su un pool distrutto.
 */
export function startJobsUnlessShuttingDown(isShuttingDown: () => boolean, start: () => ManagedScheduler): ManagedScheduler | undefined {
  return isShuttingDown() ? undefined : start();
}
