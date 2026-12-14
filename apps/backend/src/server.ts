import { cookieOriginWarning, loadRootDotEnv, parseServerEnv } from './config/env.js';
import { createDb } from './db/connection.js';
import { buildApp } from './http/app.js';
import { cleanupJob } from './jobs/cleanup.js';
import { endOfSlotJob, startScheduler } from './jobs/scheduler.js';
import { pendingDeletionsJob } from './modules/account-deletion/service.js';
import { createFieldCipher, parseKeyRing } from './security/field-cipher.js';
import { shutdownServer, startJobsUnlessShuttingDown, startServer, type ManagedScheduler } from './server-lifecycle.js';

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 20, statementTimeoutMs: 30_000, lockTimeoutMs: 10_000 });
const cipher = createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID);
// Radice di composizione: l'unico punto in cui il server usa l'orologio di sistema.
const now = (): Date => new Date();
const app = await buildApp({
  db,
  cipher,
  now,
  config: { appOrigin: env.APP_ORIGIN, cookieSecure: env.COOKIE_SECURE, trustProxy: env.TRUST_PROXY, logLevel: env.LOG_LEVEL, features: env.FEATURES },
});

const cookieWarning = cookieOriginWarning(env);
if (cookieWarning) app.log.warn(cookieWarning);

// Lo scheduler esiste solo dopo che l'ascolto è riuscito; l'arresto lo legge al momento del segnale.
let scheduler: ManagedScheduler | undefined;
// Un segnale arrivato mentre l'avvio è ancora in corso chiude già server e database: lo scheduler non deve partire.
let shuttingDown = false;
const onSignal = (signal: string): void => {
  shuttingDown = true;
  void shutdownServer(app, db, signal, scheduler);
};
process.once('SIGINT', () => { onSignal('SIGINT'); });
process.once('SIGTERM', () => { onSignal('SIGTERM'); });

if (await startServer(app, db, { host: env.HOST, port: env.PORT }) && env.JOBS_ENABLED) {
  scheduler = startJobsUnlessShuttingDown(
    () => shuttingDown,
    () => startScheduler({ ctx: { db, cipher, now }, jobs: [endOfSlotJob, pendingDeletionsJob, cleanupJob], log: app.log }),
  );
}
