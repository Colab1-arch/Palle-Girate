import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { insertCustomer, makeCtx, rome } from '../../test/helpers/fixtures.js';
import { cleanupJob } from './cleanup.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * 86_400_000);

type T = ReturnType<typeof db>;

/** Sessione con date scelte (il proprietario può scrivere qualunque colonna). */
async function insertSession(t: T, userId: string, dates: { expiresAt: Date; revokedAt?: Date }): Promise<string> {
  const { id } = await t.ownerDb
    .insertInto('sessions')
    .values({
      token_hash: randomBytes(32).toString('hex'), user_id: userId, created_at: daysAgo(60), last_seen_at: daysAgo(60),
      expires_at: dates.expiresAt, revoked_at: dates.revokedAt ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function insertOutbox(t: T, userId: string, scheduledFor: Date, key: string): Promise<void> {
  await t.ownerDb
    .insertInto('notification_outbox')
    .values({ channel: 'customer', user_id: userId, template: 'test', params: '{}', dedupe_key: key, scheduled_for: scheduledFor })
    .execute();
}

describe('cleanupJob', () => {
  it('con il ruolo applicativo cancella le sessioni vecchie e lascia recenti e attive', async () => {
    const t = db();
    const userId = await insertCustomer(t.ownerDb);
    const oldExpired = await insertSession(t, userId, { expiresAt: daysAgo(31) });
    const oldRevoked = await insertSession(t, userId, { expiresAt: daysAgo(-5), revokedAt: daysAgo(31) });
    const recentExpired = await insertSession(t, userId, { expiresAt: daysAgo(29) });
    const recentRevoked = await insertSession(t, userId, { expiresAt: daysAgo(-5), revokedAt: daysAgo(1) });
    const active = await insertSession(t, userId, { expiresAt: daysAgo(-5) });
    const result = await cleanupJob.run(makeCtx(t.appDb, NOW));
    expect(result).toEqual({ sessionsDeleted: 2, outboxDeleted: 0 });
    const left = (await t.ownerDb.selectFrom('sessions').select('id').execute()).map((r) => r.id).sort();
    expect(left).toEqual([recentExpired, recentRevoked, active].sort());
    expect(left).not.toContain(oldExpired);
    expect(left).not.toContain(oldRevoked);
  });

  it('cancella l\'outbox oltre i 90 giorni e lascia il resto', async () => {
    const t = db();
    const userId = await insertCustomer(t.ownerDb);
    await insertOutbox(t, userId, daysAgo(91), 'vecchia');
    await insertOutbox(t, userId, daysAgo(89), 'recente');
    await insertOutbox(t, userId, daysAgo(-3), 'futura');
    const result = await cleanupJob.run(makeCtx(t.appDb, NOW));
    expect(result).toMatchObject({ outboxDeleted: 1 });
    const keys = (await t.ownerDb.selectFrom('notification_outbox').select('dedupe_key').execute()).map((r) => r.dedupe_key);
    expect(keys).not.toContain('vecchia');
    expect(keys).toEqual(expect.arrayContaining(['recente', 'futura']));
  });

  it('scrive un audit di sistema con i conteggi solo se ha cancellato qualcosa', async () => {
    const t = db();
    const userId = await insertCustomer(t.ownerDb);
    const audits = () => t.ownerDb.selectFrom('audit_log').selectAll().where('action', '=', 'system.cleanup').execute();
    expect(await cleanupJob.run(makeCtx(t.appDb, NOW))).toEqual({ sessionsDeleted: 0, outboxDeleted: 0 });
    expect(await audits()).toHaveLength(0);
    await insertSession(t, userId, { expiresAt: daysAgo(40) });
    await cleanupJob.run(makeCtx(t.appDb, NOW));
    const [audit, ...others] = await audits();
    expect(others).toHaveLength(0);
    expect([audit?.actor_type, audit?.actor_id, audit?.entity_type, audit?.details]).toEqual(['system', null, 'system', { sessionsDeleted: 1, outboxDeleted: 0 }]);
  });
});
