import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database, Locale, UserRole } from '../db/database.js';

const HOUR_MS = 3_600_000;
export const SESSION_TTL_MS: Readonly<Record<UserRole, number>> = {
  customer: 30 * 24 * HOUR_MS,
  reception: 12 * HOUR_MS,
  admin: 12 * HOUR_MS,
};
const TOUCH_AFTER_MS = 5 * 60_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export interface SessionInfo {
  sessionId: string;
  userId: string;
  role: UserRole;
  mustChangePassword: boolean;
  /** Solo i clienti che non hanno ancora letto l'informativa privacy. */
  privacyPending: boolean;
  locale: Locale;
  token: string;
  expiresAt: Date;
  /** true se la scadenza è stata appena prolungata (il cookie va riemesso). */
  touched: boolean;
}

/** Il prefisso __Host- richiede Secure: senza HTTPS (sviluppo in LAN) si usa il nome semplice. */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-pg_session' : 'pg_session';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Token CSRF legato alla sessione: calcolabile solo da chi conosce il token (cookie HttpOnly). */
export function csrfTokenFor(token: string): string {
  return createHash('sha256').update(`csrf:${token}`).digest('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export async function createSession(
  db: Kysely<Database>,
  user: { id: string; role: UserRole },
  now: Date,
  userAgent?: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS[user.role]);
  await db
    .insertInto('sessions')
    .values({
      token_hash: hashToken(token),
      user_id: user.id,
      created_at: now,
      last_seen_at: now,
      expires_at: expiresAt,
      user_agent: userAgent ? userAgent.slice(0, 200) : null,
    })
    .execute();
  return { token, expiresAt };
}

export async function resolveSession(db: Kysely<Database>, token: string, now: Date): Promise<SessionInfo | null> {
  if (!TOKEN_RE.test(token)) return null;
  const row = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .leftJoin('customers', 'customers.user_id', 'users.id')
    .select([
      'sessions.id as sessionId', 'sessions.last_seen_at', 'sessions.expires_at',
      'users.id as userId', 'users.role', 'users.must_change_password', 'users.locale', 'customers.privacy_read_at',
    ])
    .where('sessions.token_hash', '=', hashToken(token))
    .where('sessions.revoked_at', 'is', null)
    .where('sessions.expires_at', '>', now)
    .where('users.status', '=', 'active')
    .executeTakeFirst();
  if (!row) return null;
  let expiresAt = row.expires_at;
  let touched = false;
  if (now.getTime() - row.last_seen_at.getTime() >= TOUCH_AFTER_MS) {
    expiresAt = new Date(now.getTime() + SESSION_TTL_MS[row.role]);
    touched = true;
    await db.updateTable('sessions').set({ last_seen_at: now, expires_at: expiresAt }).where('id', '=', row.sessionId).execute();
  }
  return {
    sessionId: row.sessionId, userId: row.userId, role: row.role, mustChangePassword: row.must_change_password,
    privacyPending: row.role === 'customer' && row.privacy_read_at === null, locale: row.locale, token, expiresAt, touched,
  };
}

export async function revokeSession(db: Kysely<Database>, sessionId: string, now: Date): Promise<void> {
  await db.updateTable('sessions').set({ revoked_at: now }).where('id', '=', sessionId).where('revoked_at', 'is', null).execute();
}

export async function revokeAllSessions(db: Kysely<Database>, userId: string, now: Date): Promise<number> {
  const rows = await db
    .updateTable('sessions')
    .set({ revoked_at: now })
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null)
    .returning('id')
    .execute();
  return rows.length;
}
