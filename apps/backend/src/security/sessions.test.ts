import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { insertCustomer, insertStaff, rome } from '../../test/helpers/fixtures.js';
import { createSession, csrfTokenFor, hashToken, resolveSession, revokeAllSessions, revokeSession, sessionCookieName } from './sessions.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

describe('sessioni', () => {
  it('nel DB solo l\'hash del token; il token risolve la sessione', async () => {
    const { appDb, ownerDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const { token, expiresAt } = await createSession(appDb, { id: customerId, role: 'customer' }, NOW, 'Vitest');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt.getTime() - NOW.getTime()).toBe(30 * 24 * 3600_000);
    const row = await ownerDb.selectFrom('sessions').selectAll().executeTakeFirstOrThrow();
    expect(row.token_hash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(await resolveSession(appDb, token, NOW)).toMatchObject({ userId: customerId, role: 'customer', mustChangePassword: false, touched: false });
    expect(await resolveSession(appDb, 'x'.repeat(43), NOW)).toBeNull();
    expect(await resolveSession(appDb, 'corto', NOW)).toBeNull();
  });

  it('staff: 12 ore scorrevoli, rinnovo al massimo ogni 5 minuti', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const { token } = await createSession(appDb, reception, NOW);
    expect((await resolveSession(appDb, token, minutes(4)))?.touched).toBe(false);
    const touched = await resolveSession(appDb, token, minutes(6));
    expect(touched?.touched).toBe(true);
    expect(touched?.expiresAt.toISOString()).toBe(new Date(minutes(6).getTime() + 12 * 3600_000).toISOString());
    expect(await resolveSession(appDb, token, new Date(minutes(6).getTime() + 12 * 3600_000))).toBeNull();
  });

  it('revoca singola e totale; utente disattivato non risolve', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const a = await createSession(appDb, reception, NOW);
    const b = await createSession(appDb, reception, NOW);
    const sa = await resolveSession(appDb, a.token, NOW);
    await revokeSession(appDb, sa?.sessionId ?? '', NOW);
    expect(await resolveSession(appDb, a.token, NOW)).toBeNull();
    expect(await resolveSession(appDb, b.token, NOW)).not.toBeNull();
    const c = await createSession(appDb, reception, NOW);
    expect(await revokeAllSessions(appDb, reception.id, NOW)).toBe(2);
    expect(await resolveSession(appDb, c.token, NOW)).toBeNull();
    const d = await createSession(appDb, reception, NOW);
    await ownerDb.updateTable('users').set({ status: 'disabled' }).where('id', '=', reception.id).execute();
    expect(await resolveSession(appDb, d.token, NOW)).toBeNull();
  });

  it('token CSRF derivato dalla sessione e nome del cookie', () => {
    expect(csrfTokenFor('abc')).toBe(csrfTokenFor('abc'));
    expect(csrfTokenFor('abc')).not.toBe(csrfTokenFor('abd'));
    expect([sessionCookieName(true), sessionCookieName(false)]).toEqual(['__Host-pg_session', 'pg_session']);
  });
});
