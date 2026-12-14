import { randomBytes } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database, Locale, UserRole } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext, UserActor } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { assertPasswordPolicy, generateTemporaryPassword, hashPassword, verifyPassword, type PasswordProblem } from '../../security/password.js';
import { revokeAllSessions } from '../../security/sessions.js';

/** Nomi utente dello staff: niente "@", così non possono coincidere con l'email di un cliente. */
export const STAFF_LOGIN_RE = /^[a-z0-9._-]{3,32}$/;

export interface LoginUser {
  id: string;
  role: UserRole;
  mustChangePassword: boolean;
  privacyPending: boolean;
  locale: Locale;
}

export interface StaffAccount {
  id: string;
  login: string;
  status: 'active' | 'disabled';
  mustChangePassword: boolean;
  createdAt: Date;
}

let dummyHash: Promise<string> | undefined;
/** Hash fittizio: con un login inesistente si verifica comunque una password, così i tempi non rivelano nulla. */
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex')).catch((err: unknown) => {
    dummyHash = undefined; // non si memorizza un rifiuto: il tentativo successivo riprova
    throw err;
  });
  return dummyHash;
}

export async function authenticate(db: Kysely<Database>, login: string, password: string): Promise<LoginUser | null> {
  const user = await db
    .selectFrom('users')
    .leftJoin('customers', 'customers.user_id', 'users.id')
    .select(['users.id', 'users.role', 'users.password_hash', 'users.status', 'users.must_change_password', 'users.locale', 'customers.privacy_read_at'])
    .where('users.login', '=', login.trim())
    .executeTakeFirst();
  if (!user) {
    await verifyPassword(await getDummyHash(), password);
    return null;
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok || user.status !== 'active') return null;
  return { id: user.id, role: user.role, mustChangePassword: user.must_change_password,
    privacyPending: user.role === 'customer' && user.privacy_read_at === null, locale: user.locale };
}

export async function changePassword(
  ctx: ServiceContext,
  actor: UserActor,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  const now = ctx.now();
  const user = await ctx.db.selectFrom('users').select(['login', 'password_hash']).where('id', '=', actor.id).executeTakeFirst();
  if (!user) throw new DomainError('NOT_FOUND');
  if (!(await verifyPassword(user.password_hash, input.currentPassword))) throw new DomainError('WRONG_PASSWORD');
  assertPasswordPolicy(input.newPassword, user.login);
  if (input.newPassword === input.currentPassword) {
    const problem: PasswordProblem = 'SAME_AS_CURRENT';
    throw new DomainError('WEAK_PASSWORD', 'La nuova password deve essere diversa', { problem });
  }
  const passwordHash = await hashPassword(input.newPassword);
  await ctx.db.transaction().execute(async (trx) => {
    await trx.updateTable('users').set({ password_hash: passwordHash, must_change_password: false, updated_at: now }).where('id', '=', actor.id).execute();
    await revokeAllSessions(trx, actor.id, now);
    await writeAudit(trx, actor, now, { action: 'auth.password_changed', entityType: 'user', entityId: actor.id });
  });
}

/** Password temporanea (da cambiare al primo accesso). La reception solo per i clienti; l'admin anche per la reception. */
export async function setTemporaryPassword(ctx: ServiceContext, actor: Actor, targetUserId: string): Promise<string> {
  requireStaff(actor);
  const now = ctx.now();
  const target = await ctx.db.selectFrom('users').select(['id', 'role']).where('id', '=', targetUserId).executeTakeFirst();
  if (!target) throw new DomainError('NOT_FOUND');
  if (target.role === 'admin') throw new DomainError('FORBIDDEN', 'Per l\'admin si usa la procedura di emergenza');
  if (target.role === 'reception' && actor.role !== 'admin') throw new DomainError('FORBIDDEN');
  if (target.role === 'customer') {
    const customer = await ctx.db.selectFrom('customers').select('status').where('user_id', '=', target.id).executeTakeFirst();
    if (customer?.status === 'anonymized') throw new DomainError('INVALID_STATE');
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await ctx.db.transaction().execute(async (trx) => {
    await trx.updateTable('users').set({ password_hash: passwordHash, must_change_password: true, updated_at: now }).where('id', '=', target.id).execute();
    await revokeAllSessions(trx, target.id, now);
    await writeAudit(trx, actor, now, { action: 'auth.temporary_password_set', entityType: 'user', entityId: target.id });
  });
  return temporaryPassword;
}

export async function createStaffAccount(
  ctx: ServiceContext,
  actor: Actor,
  input: { login: string },
): Promise<{ userId: string; temporaryPassword: string }> {
  requireAdmin(actor);
  const login = input.login.trim().toLowerCase();
  if (!STAFF_LOGIN_RE.test(login)) throw new DomainError('INVALID_INPUT', 'Nome utente: 3-32 caratteri tra a-z, 0-9, punto, trattino e underscore');
  const now = ctx.now();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  return ctx.db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto('users')
      .values({ role: 'reception', login, password_hash: passwordHash, must_change_password: true })
      .onConflict((oc) => oc.column('login').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!row) throw new DomainError('LOGIN_TAKEN');
    await writeAudit(trx, actor, now, { action: 'staff.created', entityType: 'user', entityId: row.id });
    return { userId: row.id, temporaryPassword };
  });
}

export async function setStaffAccountStatus(
  ctx: ServiceContext,
  actor: Actor,
  userId: string,
  status: 'active' | 'disabled',
): Promise<void> {
  requireAdmin(actor);
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const target = await trx.selectFrom('users').select(['id', 'role']).where('id', '=', userId).forUpdate().executeTakeFirst();
    if (!target) throw new DomainError('NOT_FOUND');
    if (target.role !== 'reception') throw new DomainError('FORBIDDEN', 'Si possono attivare o disattivare solo account della reception');
    await trx.updateTable('users').set({ status, updated_at: now }).where('id', '=', userId).execute();
    if (status === 'disabled') await revokeAllSessions(trx, userId, now);
    await writeAudit(trx, actor, now, { action: status === 'disabled' ? 'staff.disabled' : 'staff.enabled', entityType: 'user', entityId: userId });
  });
}

export async function listStaffAccounts(db: Kysely<Database>): Promise<StaffAccount[]> {
  const rows = await db
    .selectFrom('users')
    .select(['id', 'login', 'status', 'must_change_password', 'created_at'])
    .where('role', '=', 'reception')
    .orderBy('login')
    .execute();
  return rows.map((r) => ({ id: r.id, login: r.login, status: r.status, mustChangePassword: r.must_change_password, createdAt: r.created_at }));
}
