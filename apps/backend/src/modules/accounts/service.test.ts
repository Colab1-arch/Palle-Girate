import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { hashPassword } from '../../security/password.js';
import { createSession, resolveSession } from '../../security/sessions.js';
import {
  authenticate, changePassword, createStaffAccount, listStaffAccounts, setStaffAccountStatus, setTemporaryPassword,
} from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function withPassword(t: ReturnType<typeof db>, userId: string, password: string) {
  await t.ownerDb.updateTable('users').set({ password_hash: await hashPassword(password) }).where('id', '=', userId).execute();
  return (await t.ownerDb.selectFrom('users').select('login').where('id', '=', userId).executeTakeFirstOrThrow()).login;
}

describe('authenticate', () => {
  it('login valido (case-insensitive), password errata, utente sconosciuto, account disattivato', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const login = await withPassword(t, customerId, 'Tennis sul lago 7');
    expect(await authenticate(t.appDb, login.toUpperCase(), 'Tennis sul lago 7')).toMatchObject({ id: customerId, role: 'customer' });
    expect(await authenticate(t.appDb, login, 'sbagliata-123')).toBeNull();
    expect(await authenticate(t.appDb, 'nessuno@example.test', 'Tennis sul lago 7')).toBeNull();
    await t.ownerDb.updateTable('users').set({ status: 'disabled' }).where('id', '=', customerId).execute();
    expect(await authenticate(t.appDb, login, 'Tennis sul lago 7')).toBeNull();
  });
});

describe('changePassword', () => {
  it('verifica la vecchia, applica la politica, azzera l\'obbligo di cambio e revoca tutte le sessioni', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const login = await withPassword(t, customerId, 'Tennis sul lago 7');
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', customerId).execute();
    const s = await createSession(t.appDb, { id: customerId, role: 'customer' }, NOW);
    const actor = customerActor(customerId);
    await expectDomainError(changePassword(ctx, actor, { currentPassword: 'sbagliata-123', newPassword: 'Calcetto al tramonto 9' }), 'WRONG_PASSWORD');
    await expectDomainError(changePassword(ctx, actor, { currentPassword: 'Tennis sul lago 7', newPassword: 'password123' }), 'WEAK_PASSWORD');
    await expectDomainError(changePassword(ctx, actor, { currentPassword: 'Tennis sul lago 7', newPassword: 'Tennis sul lago 7' }), 'WEAK_PASSWORD');
    await changePassword(ctx, actor, { currentPassword: 'Tennis sul lago 7', newPassword: 'Calcetto al tramonto 9' });
    expect(await authenticate(t.appDb, login, 'Calcetto al tramonto 9')).toMatchObject({ mustChangePassword: false });
    expect(await resolveSession(t.appDb, s.token, NOW)).toBeNull();
  });
});

describe('password temporanee', () => {
  it('la reception la genera per i clienti, non per lo staff; l\'admin anche per la reception', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const otherReception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const s = await createSession(t.appDb, { id: customerId, role: 'customer' }, NOW);
    const temp = await setTemporaryPassword(ctx, reception, customerId);
    const login = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', customerId).executeTakeFirstOrThrow()).login;
    expect(await authenticate(t.appDb, login, temp)).toMatchObject({ mustChangePassword: true });
    expect(await resolveSession(t.appDb, s.token, NOW)).toBeNull();
    await expectDomainError(setTemporaryPassword(ctx, reception, otherReception.id), 'FORBIDDEN');
    await expectDomainError(setTemporaryPassword(ctx, admin, admin.id), 'FORBIDDEN');
    await expectDomainError(setTemporaryPassword(ctx, customerActor(customerId), customerId), 'FORBIDDEN');
    expect(await setTemporaryPassword(ctx, admin, otherReception.id)).toHaveLength(16);
  });
});

describe('account reception (solo admin)', () => {
  it('crea, elenca, disattiva (revocando le sessioni) e riattiva', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const admin = await insertStaff(t.ownerDb, 'admin');
    const reception = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(createStaffAccount(ctx, reception, { login: 'giulia.r' }), 'FORBIDDEN');
    await expectDomainError(createStaffAccount(ctx, admin, { login: 'Giulia@mail' }), 'INVALID_INPUT');
    const created = await createStaffAccount(ctx, admin, { login: 'giulia.r' });
    await expectDomainError(createStaffAccount(ctx, admin, { login: 'GIULIA.R' }), 'LOGIN_TAKEN');
    expect(await authenticate(t.appDb, 'giulia.r', created.temporaryPassword)).toMatchObject({ role: 'reception', mustChangePassword: true });
    const s = await createSession(t.appDb, { id: created.userId, role: 'reception' }, NOW);
    await setStaffAccountStatus(ctx, admin, created.userId, 'disabled');
    expect(await resolveSession(t.appDb, s.token, NOW)).toBeNull();
    expect((await listStaffAccounts(t.appDb)).find((a) => a.id === created.userId)).toMatchObject({ login: 'giulia.r', status: 'disabled' });
    await setStaffAccountStatus(ctx, admin, created.userId, 'active');
    await expectDomainError(setStaffAccountStatus(ctx, admin, admin.id, 'disabled'), 'FORBIDDEN');
  });
});
