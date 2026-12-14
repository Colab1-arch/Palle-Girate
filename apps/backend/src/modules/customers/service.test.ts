import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  VALID_PROFILE, customerActor, expectDomainError, insertStaff, makeCtx, rome, testCipher,
} from '../../../test/helpers/fixtures.js';
import { CARD_NUMBER_RE } from '../cards/card-number.js';
import { PHONE_CONTEXT, createCustomerInPresence, registerCustomerOnline } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('registrazione online', () => {
  it('crea account, cliente e tessera in attesa; il telefono è cifrato', async () => {
    const { appDb, ownerDb } = db();
    const result = await registerCustomerOnline(makeCtx(appDb, NOW), { ...VALID_PROFILE, passwordHash: 'hash' });

    expect(result.cardNumber).toMatch(CARD_NUMBER_RE);
    const user = await ownerDb.selectFrom('users').selectAll().where('id', '=', result.customerId).executeTakeFirstOrThrow();
    expect(user).toMatchObject({ role: 'customer', login: 'giulia.bianchi@example.test', must_change_password: false });
    const card = await ownerDb.selectFrom('cards').selectAll().where('id', '=', result.cardId).executeTakeFirstOrThrow();
    expect(card.status).toBe('pending');
    const customer = await ownerDb.selectFrom('customers').selectAll().where('user_id', '=', result.customerId).executeTakeFirstOrThrow();
    expect(customer.phone_enc).not.toContain('+39');
    expect(testCipher.decrypt(customer.phone_enc ?? '', PHONE_CONTEXT)).toBe('+393331234567');
    const audit = await ownerDb.selectFrom('audit_log').select(['action', 'actor_id']).execute();
    expect(audit).toEqual([{ action: 'customer.registered', actor_id: result.customerId }]);
  });

  it('email già usata, anche con maiuscole diverse', async () => {
    const ctx = makeCtx(db().appDb, NOW);
    await registerCustomerOnline(ctx, { ...VALID_PROFILE, passwordHash: 'hash' });
    await expectDomainError(
      registerCustomerOnline(ctx, { ...VALID_PROFILE, email: 'GIULIA.BIANCHI@example.test', passwordHash: 'hash' }),
      'EMAIL_TAKEN',
    );
  });

  it('dati non validi', async () => {
    await expectDomainError(
      registerCustomerOnline(makeCtx(db().appDb, NOW), { ...VALID_PROFILE, phone: 'abc', passwordHash: 'hash' }),
      'INVALID_INPUT',
    );
  });
});

describe('creazione in reception', () => {
  it('tessera già attiva e password temporanea da cambiare', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const result = await createCustomerInPresence(makeCtx(appDb, NOW), reception, { ...VALID_PROFILE, passwordHash: 'tmp' });
    const card = await ownerDb.selectFrom('cards').selectAll().where('id', '=', result.cardId).executeTakeFirstOrThrow();
    expect(card).toMatchObject({ status: 'active', activated_by: reception.id });
    expect(card.activated_at?.toISOString()).toBe(NOW.toISOString());
    const user = await ownerDb.selectFrom('users').select('must_change_password').where('id', '=', result.customerId).executeTakeFirstOrThrow();
    expect(user.must_change_password).toBe(true);
  });

  it('createCustomerInPresence restituisce cardValidUntil', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const result = await createCustomerInPresence(makeCtx(appDb, NOW), reception, { ...VALID_PROFILE, passwordHash: 'tmp' });
    expect(result.cardValidUntil).toBe('2027-11-01');
    const card = await ownerDb.selectFrom('cards').select(['valid_from', 'valid_until']).where('id', '=', result.cardId).executeTakeFirstOrThrow();
    expect(card).toEqual({ valid_from: '2026-11-02', valid_until: '2027-11-01' });
  });

  it('la registrazione online lascia la tessera senza date', async () => {
    const { appDb, ownerDb } = db();
    const result = await registerCustomerOnline(makeCtx(appDb, NOW), { ...VALID_PROFILE, passwordHash: 'x' });
    expect(result.cardValidUntil).toBeNull();
    const card = await ownerDb.selectFrom('cards').select(['valid_from', 'valid_until']).where('id', '=', result.cardId).executeTakeFirstOrThrow();
    expect(card).toEqual({ valid_from: null, valid_until: null });
  });

  it('un cliente non può creare altri clienti', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const someone = await createCustomerInPresence(makeCtx(appDb, NOW), reception, { ...VALID_PROFILE, passwordHash: 'tmp' });
    await expectDomainError(
      createCustomerInPresence(makeCtx(appDb, NOW), customerActor(someone.customerId), { ...VALID_PROFILE, email: 'altro@example.test', passwordHash: 'x' }),
      'FORBIDDEN',
    );
  });
});
