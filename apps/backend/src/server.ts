import { loadRootDotEnv, parseServerEnv } from './config/env.js';
import { createDb } from './db/connection.js';
import { buildApp } from './http/app.js';
import { endOfSlotJob, startScheduler } from './jobs/scheduler.js';
import { pendingDeletionsJob } from './modules/account-deletion/service.js';
import { createFieldCipher, parseKeyRing } from './security/field-cipher.js';
import { shutdownServer, startServer, type ManagedScheduler } from './server-lifecycle.js';

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 20 });
const cipher = createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID);
// Radice di composizione: l'unico punto in cui il server usa l'orologio di sistema.
const now = (): Date => new Date();
const app = await buildApp({
  db,
  cipher,
  now,
  config: { appOrigin: env.APP_ORIGIN, cookieSecure: env.COOKIE_SECURE, trustProxy: env.TRUST_PROXY, logLevel: env.LOG_LEVEL },
});

// Lo scheduler esiste solo dopo che l'ascolto è riuscito; l'arresto lo legge al momento del segnale.
let scheduler: ManagedScheduler | undefined;
process.once('SIGINT', () => void shutdownServer(app, db, 'SIGINT', scheduler));
process.once('SIGTERM', () => void shutdownServer(app, db, 'SIGTERM', scheduler));

if (await startServer(app, db, { host: env.HOST, port: env.PORT }) && env.JOBS_ENABLED) {
  scheduler = startScheduler({ ctx: { db, cipher, now }, jobs: [endOfSlotJob, pendingDeletionsJob], log: app.log });
}
