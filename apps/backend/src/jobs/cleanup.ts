import { writeAudit } from '../domain/audit.js';
import { SYSTEM_ACTOR } from '../domain/context.js';
import type { Job } from './scheduler.js';

const DAY_MS = 86_400_000;
/** Sessioni scadute o revocate da più di 30 giorni. */
const SESSIONS_RETENTION_DAYS = 30;
/** Righe dell'outbox (solo registro, D21) programmate da più di 90 giorni. */
const OUTBOX_RETENTION_DAYS = 90;

/** Pulizia periodica: toglie sessioni scadute/revocate da oltre 30 giorni e outbox oltre i 90. L'audit si scrive solo se ha cancellato qualcosa. */
export const cleanupJob: Job = {
  name: 'cleanup',
  run: async (ctx) => {
    const { db } = ctx;
    const now = ctx.now();
    const sessionsCutoff = new Date(now.getTime() - SESSIONS_RETENTION_DAYS * DAY_MS);
    const outboxCutoff = new Date(now.getTime() - OUTBOX_RETENTION_DAYS * DAY_MS);
    const sessions = await db
      .deleteFrom('sessions')
      .where((eb) => eb.or([eb('expires_at', '<', sessionsCutoff), eb('revoked_at', '<', sessionsCutoff)]))
      .executeTakeFirst();
    const outbox = await db.deleteFrom('notification_outbox').where('scheduled_for', '<', outboxCutoff).executeTakeFirst();
    const counts = { sessionsDeleted: Number(sessions.numDeletedRows), outboxDeleted: Number(outbox.numDeletedRows) };
    if (counts.sessionsDeleted > 0 || counts.outboxDeleted > 0) {
      await writeAudit(db, SYSTEM_ACTOR, now, { action: 'system.cleanup', entityType: 'system', entityId: null, details: counts });
    }
    return counts;
  },
};
