import type { Kysely, Transaction } from 'kysely';
import type { Database, UserRole } from '../db/database.js';
import type { FieldCipher } from '../security/field-cipher.js';

export interface UserActor {
  type: 'user';
  id: string;
  role: UserRole;
}

export type Actor = UserActor | { type: 'system' } | { type: 'cli' };

export const SYSTEM_ACTOR: Actor = { type: 'system' };

export interface ServiceContext {
  db: Kysely<Database>;
  /** Unica fonte del tempo per la logica di dominio (iniettabile nei test). */
  now: () => Date;
  cipher: FieldCipher;
}

export type Trx = Transaction<Database>;

export function actorUserId(actor: Actor): string | null {
  return actor.type === 'user' ? actor.id : null;
}
