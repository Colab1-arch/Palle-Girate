import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { enqueueNotification, TEMPLATES } from '../domain/outbox.js';
import { generateTemporaryPassword, hashPassword } from '../security/password.js';
import { revokeAllSessions } from '../security/sessions.js';
import type { CliIo } from './io.js';

function abort(io: CliIo): number {
  io.print('Operazione annullata: nessuna modifica effettuata.');
  return 1;
}

/** D13: reimposta la password dell'unico admin; tre conferme successive, solo da terminale interattivo. */
export async function runEmergencyReset(db: Kysely<Database>, io: CliIo, now: Date): Promise<number> {
  if (!io.interactive) {
    io.print('Questo comando richiede un terminale interattivo: annullato.');
    return 1;
  }
  io.print('ATTENZIONE: stai per reimpostare la password dell\'amministratore.');
  io.print('Tutte le sue sessioni verranno chiuse e verrà generata una password temporanea che comparirà una sola volta.');
  if ((await io.ask('Vuoi continuare? (si/no): ')).trim().toLowerCase() !== 'si') return abort(io);
  if ((await io.ask('Sei sicuro? Non potrai rientrare! (si/no): ')).trim().toLowerCase() !== 'si') return abort(io);
  if ((await io.ask('Se sei sicuro premi Procedi (scrivi esattamente: Procedi): ')).trim() !== 'Procedi') return abort(io);

  const admin = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (!admin) {
    io.print('Nessun amministratore presente: usa admin:create.');
    return 1;
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable('users')
      .set({ password_hash: passwordHash, must_change_password: true, status: 'active', updated_at: now })
      .where('id', '=', admin.id)
      .execute();
    await revokeAllSessions(trx, admin.id, now);
    await writeAudit(trx, { type: 'cli' }, now, { action: 'admin.emergency_reset', entityType: 'user', entityId: admin.id });
    await enqueueNotification(trx, { channel: 'staff', template: TEMPLATES.staffAdminEmergencyReset, params: {}, scheduledFor: now });
  });
  io.print(`Password temporanea dell'amministratore (mostrata una sola volta): ${temporaryPassword}`);
  return 0;
}
