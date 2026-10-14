import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { isPgError } from '../domain/errors.js';
import { STAFF_LOGIN_RE } from '../modules/accounts/service.js';
import { generateTemporaryPassword, hashPassword } from '../security/password.js';
import type { CliIo } from './io.js';

/** Crea l'unico amministratore (spec §10): la password temporanea va cambiata al primo accesso. */
export async function createAdminAccount(db: Kysely<Database>, io: CliIo, now: Date): Promise<number> {
  const existing = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (existing) {
    io.print('Esiste già un amministratore: comando annullato. Per recuperare l\'accesso usa admin:emergency-reset.');
    return 1;
  }
  const login = (await io.ask('Nome utente dell\'amministratore: ')).trim().toLowerCase();
  if (!STAFF_LOGIN_RE.test(login)) {
    io.print('Nome utente non valido: 3-32 caratteri tra a-z, 0-9, punto, trattino e underscore.');
    return 1;
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  try {
    await db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('users')
        .values({ role: 'admin', login, password_hash: passwordHash, must_change_password: true })
        .returning('id')
        .executeTakeFirstOrThrow();
      await writeAudit(trx, { type: 'cli' }, now, { action: 'admin.created', entityType: 'user', entityId: id });
    });
  } catch (error) {
    if (isPgError(error, '23505')) {
      io.print('Nome utente già in uso oppure amministratore già presente: comando annullato.');
      return 1;
    }
    throw error;
  }
  io.print(`Amministratore "${login}" creato. Password temporanea (mostrata una sola volta): ${temporaryPassword}`);
  io.print('Al primo accesso verrà chiesto di cambiarla.');
  return 0;
}
