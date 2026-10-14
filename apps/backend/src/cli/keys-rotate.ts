import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { PHONE_CONTEXT } from '../modules/customers/service.js';
import type { FieldCipher } from '../security/field-cipher.js';

/**
 * Ricifra con la chiave attiva i dati cifrati con chiavi precedenti (spec §7.4).
 * Dopo l'esecuzione la vecchia chiave si può togliere da ENCRYPTION_KEYS.
 */
export async function rotateEncryptedFields(db: Kysely<Database>, cipher: FieldCipher, now: Date): Promise<number> {
  const rows = await db.selectFrom('customers').select(['user_id', 'phone_enc']).where('phone_enc', 'is not', null).execute();
  let rotated = 0;
  for (const row of rows) {
    if (row.phone_enc === null || cipher.isCurrent(row.phone_enc)) continue;
    const plain = cipher.decrypt(row.phone_enc, PHONE_CONTEXT);
    const result = await db
      .updateTable('customers')
      .set({ phone_enc: cipher.encrypt(plain, PHONE_CONTEXT) })
      .where('user_id', '=', row.user_id)
      .where('phone_enc', '=', row.phone_enc)
      .executeTakeFirst();
    // Si conta solo ciò che è stato davvero riscritto: se la riga è cambiata nel frattempo la condizione sul vecchio valore non la tocca.
    if (result.numUpdatedRows > 0n) rotated += 1;
  }
  await writeAudit(db, { type: 'cli' }, now, { action: 'keys.rotated', entityType: 'settings', entityId: null, details: { rotated } });
  return rotated;
}
