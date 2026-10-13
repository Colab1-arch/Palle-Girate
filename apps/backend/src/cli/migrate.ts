import { loadRootDotEnv, parseMigrateEnv } from '../config/env.js';
import { setAppRolePassword } from '../db/app-role.js';
import { createDb } from '../db/connection.js';
import { migrateToLatest } from '../db/migrate.js';
import { seedInitialData } from '../db/seed.js';

loadRootDotEnv();
const env = parseMigrateEnv();
const db = createDb(env.DATABASE_URL_OWNER, { maxConnections: 1 });
try {
  const applied = await migrateToLatest(db);
  await setAppRolePassword(db, env.APP_DB_PASSWORD);
  await seedInitialData(db);
  console.log(applied.length > 0 ? `Migrazioni applicate: ${applied.join(', ')}` : 'Database già aggiornato.');
} finally {
  await db.destroy();
}
