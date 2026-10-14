import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome, testCipher } from '../../../test/helpers/fixtures.js';
import { getCustomerOverview } from './queries.js';
import { PHONE_CONTEXT, updateCustomerProfile } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('updateCustomerProfile (D8)', () => {
  it('il cliente modifica i propri dati; l\'email aggiorna anche il login', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const id = await insertCustomer(t.ownerDb);
    await updateCustomerProfile(ctx, customerActor(id), id, { email: 'Nuova.Mail@Example.test', phone: '+39 347 000 1111', locale: 'de' });
    const user = await t.ownerDb.selectFrom('users').select(['login', 'locale']).where('id', '=', id).executeTakeFirstOrThrow();
    expect(user).toEqual({ login: 'nuova.mail@example.test', locale: 'de' });
    const c = await t.ownerDb.selectFrom('customers').select(['email', 'phone_enc']).where('user_id', '=', id).executeTakeFirstOrThrow();
    expect([c.email, testCipher.decrypt(c.phone_enc ?? '', PHONE_CONTEXT)]).toEqual(['nuova.mail@example.test', '+393470001111']);
    const audit = await t.ownerDb.selectFrom('audit_log').select('details').where('action', '=', 'customer.profile_updated').executeTakeFirstOrThrow();
    expect(audit.details).toEqual({ fields: ['email', 'phone', 'locale'] });
  });

  it('la reception non modifica; l\'admin sì; un altro cliente no; email già usata e patch vuota rifiutate', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const id = await insertCustomer(t.ownerDb);
    const other = await insertCustomer(t.ownerDb);
    const otherEmail = (await t.ownerDb.selectFrom('customers').select('email').where('user_id', '=', other).executeTakeFirstOrThrow()).email ?? '';
    await expectDomainError(updateCustomerProfile(ctx, await insertStaff(t.ownerDb, 'reception'), id, { lastName: 'X' }), 'FORBIDDEN');
    await expectDomainError(updateCustomerProfile(ctx, customerActor(other), id, { lastName: 'X' }), 'FORBIDDEN');
    await updateCustomerProfile(ctx, await insertStaff(t.ownerDb, 'admin'), id, { lastName: 'Verdi' });
    await expectDomainError(updateCustomerProfile(ctx, customerActor(id), id, { email: otherEmail }), 'EMAIL_TAKEN');
    await expectDomainError(updateCustomerProfile(ctx, customerActor(id), id, {}), 'INVALID_INPUT');
    await expectDomainError(updateCustomerProfile(ctx, customerActor(id), id, { phone: 'abc' }), 'INVALID_INPUT');
  });

  it('scheda cliente: telefono in chiaro solo nella risposta, tessera, strike, idoneità, debito', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const overview = await getCustomerOverview(t.appDb, testCipher, id, rome('2026-11-02T10:00'));
    expect(overview).toMatchObject({
      customerId: id, phone: '+390000000000', card: { status: 'active' }, activeStrikes: [],
      eligibility: { eligible: true }, openDebt: { totalCents: 0 }, deletionDebtCents: null,
    });
  });
});
