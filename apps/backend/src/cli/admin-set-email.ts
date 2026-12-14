import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { isPgError } from '../domain/errors.js';
import { parseAdminEmail } from './admin-create.js';
import type { CliIo } from './io.js';

/** Assegna l'email all'amministratore esistente: da quel momento accede con quella al posto del vecchio nome utente. */
export async function setAdminEmail(db: Kysely<Database>, io: CliIo, now: Date): Promise<number> {
  const admin = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (!admin) {
    io.print('Nessun amministratore presente: crealo con admin:create.');
    return 1;
  }
  const email = parseAdminEmail(await io.ask('Nuova email dell\'amministratore: '));
  if (!email) {
    io.print('Email non valida.');
    return 1;
  }
  try {
    await db.transaction().execute(async (trx) => {
      const taken = await trx.selectFrom('users').select('id').where('login', '=', email).where('id', '<>', admin.id).executeTakeFirst();
      if (taken) throw new EmailTakenError();
      await trx.updateTable('users').set({ login: email, updated_at: now }).where('id', '=', admin.id).execute();
      await writeAudit(trx, { type: 'cli' }, now, { action: 'admin.email_set', entityType: 'user', entityId: admin.id });
    });
  } catch (error) {
    // La corsa con un'altra scrittura è coperta dal vincolo di unicità su users.login.
    if (error instanceof EmailTakenError || isPgError(error, '23505')) {
      io.print('Email già usata da un altro account: comando annullato.');
      return 1;
    }
    throw error;
  }
  io.print(`Da ora l'amministratore accede con ${email}.`);
  return 0;
}

class EmailTakenError extends Error {}
