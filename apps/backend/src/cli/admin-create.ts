import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { isPgError } from '../domain/errors.js';
import { generateTemporaryPassword, hashPassword } from '../security/password.js';
import { z } from 'zod';
import type { CliIo } from './io.js';

const emailSchema = z.email();

/** Normalizza (spazi, minuscolo) e valida un'email: `null` se non è valida. */
export function parseAdminEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return emailSchema.safeParse(email).success ? email : null;
}

/** Crea l'unico amministratore (spec §10): la password temporanea va cambiata al primo accesso. */
export async function createAdminAccount(db: Kysely<Database>, io: CliIo, now: Date): Promise<number> {
  const existing = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (existing) {
    io.print('Esiste già un amministratore: comando annullato. Per recuperare l\'accesso usa admin:emergency-reset.');
    return 1;
  }
  const login = parseAdminEmail(await io.ask('Email dell\'amministratore: '));
  if (!login) {
    io.print('Email non valida.');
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
      io.print('Email già in uso oppure amministratore già presente: comando annullato.');
      return 1;
    }
    throw error;
  }
  io.print(`Amministratore "${login}" creato. Password temporanea (mostrata una sola volta): ${temporaryPassword}`);
  io.print('Al primo accesso verrà chiesto di cambiarla.');
  return 0;
}
