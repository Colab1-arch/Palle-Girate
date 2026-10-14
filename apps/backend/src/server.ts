import { loadRootDotEnv, parseServerEnv } from './config/env.js';
import { createDb } from './db/connection.js';
import { buildApp } from './http/app.js';
import { createFieldCipher, parseKeyRing } from './security/field-cipher.js';

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 20 });
const cipher = createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID);
// Radice di composizione: l'unico punto in cui il server usa l'orologio di sistema.
const app = await buildApp({
  db,
  cipher,
  now: () => new Date(),
  config: { appOrigin: env.APP_ORIGIN, cookieSecure: env.COOKIE_SECURE, trustProxy: env.TRUST_PROXY, logLevel: env.LOG_LEVEL },
});

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'Arresto del server');
  await app.close();
  await db.destroy();
}
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: env.HOST, port: env.PORT });
