import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { actorUserId, type Actor } from './context.js';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string | null;
  reason?: string | null;
  /** Solo ID e valori non identificativi: niente dati personali in chiaro (spec §5.2). */
  details?: Record<string, unknown>;
}

export async function writeAudit(db: Kysely<Database>, actor: Actor, at: Date, entry: AuditEntry): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({
      at,
      actor_type: actor.type,
      actor_id: actorUserId(actor),
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      reason: entry.reason ?? null,
      details: JSON.stringify(entry.details ?? {}),
    })
    .execute();
}
