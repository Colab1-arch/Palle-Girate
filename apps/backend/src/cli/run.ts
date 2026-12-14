import { loadRootDotEnv, parseServerEnv } from '../config/env.js';
import { createDb } from '../db/connection.js';
import { createFieldCipher, parseKeyRing } from '../security/field-cipher.js';
import { createAdminAccount } from './admin-create.js';
import { runEmergencyReset } from './admin-emergency-reset.js';
import { setAdminEmail } from './admin-set-email.js';
import { createConsoleIo } from './io.js';
import { rotateEncryptedFields } from './keys-rotate.js';

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 2 });
const io = createConsoleIo();
// Radice di composizione della CLI: qui si usa l'orologio di sistema.
const now = new Date();
try {
  switch (process.argv[2]) {
    case 'admin:create':
      process.exitCode = await createAdminAccount(db, io, now);
      break;
    case 'admin:emergency-reset':
      process.exitCode = await runEmergencyReset(db, io, now);
      break;
    case 'admin:set-email':
      process.exitCode = await setAdminEmail(db, io, now);
      break;
    case 'keys:rotate': {
      const cipher = createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID);
      io.print(`Dati ricifrati: ${String(await rotateEncryptedFields(db, cipher, now))}`);
      break;
    }
    default:
      io.print('Comandi disponibili: admin:create, admin:emergency-reset, admin:set-email, keys:rotate');
      process.exitCode = 2;
  }
} finally {
  io.close();
  await db.destroy();
}
