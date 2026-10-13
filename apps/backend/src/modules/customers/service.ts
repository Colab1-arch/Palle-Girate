import { customerProfileSchema, type CustomerProfile, type CustomerProfileInput } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import type { FieldCipher } from '../../security/field-cipher.js';
import { insertNewCard } from '../cards/service.js';

export const PHONE_CONTEXT = 'customers.phone_enc';

export interface NewCustomerInput extends CustomerProfileInput {
  /** Hash Argon2id già calcolato dal livello di autenticazione (piano 2). */
  passwordHash: string;
}

export interface NewCustomerResult {
  customerId: string;
  cardId: string;
  cardNumber: string;
}

function parseProfile(input: CustomerProfileInput): CustomerProfile {
  const result = customerProfileSchema.safeParse(input);
  if (!result.success) {
    throw new DomainError('INVALID_INPUT', 'Dati del cliente non validi', {
      fields: result.error.issues.map((i) => i.path.join('.')),
    });
  }
  return result.data;
}

async function insertCustomer(
  trx: Kysely<Database>,
  cipher: FieldCipher,
  profile: CustomerProfile,
  passwordHash: string,
  options: { mustChangePassword: boolean; cardStatus: 'pending' | 'active'; activatedBy: string | null; now: Date },
): Promise<NewCustomerResult> {
  const user = await trx
    .insertInto('users')
    .values({
      role: 'customer',
      login: profile.email,
      password_hash: passwordHash,
      must_change_password: options.mustChangePassword,
      locale: profile.locale,
    })
    .onConflict((oc) => oc.column('login').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (!user) throw new DomainError('EMAIL_TAKEN');

  await trx
    .insertInto('customers')
    .values({
      user_id: user.id,
      first_name: profile.firstName,
      last_name: profile.lastName,
      birth_date: profile.birthDate,
      email: profile.email,
      phone_enc: cipher.encrypt(profile.phone, PHONE_CONTEXT),
    })
    .execute();

  const card = await insertNewCard(trx, user.id, options.cardStatus, options.activatedBy, options.now);
  return { customerId: user.id, cardId: card.id, cardNumber: card.number };
}

/** Registrazione dal sito: tessera in attesa finché la reception non la attiva in presenza (D2). */
export async function registerCustomerOnline(ctx: ServiceContext, input: NewCustomerInput): Promise<NewCustomerResult> {
  const profile = parseProfile(input);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const result = await insertCustomer(trx, ctx.cipher, profile, input.passwordHash, {
      mustChangePassword: false, cardStatus: 'pending', activatedBy: null, now,
    });
    await writeAudit(trx, { type: 'user', id: result.customerId, role: 'customer' }, now, {
      action: 'customer.registered', entityType: 'customer', entityId: result.customerId,
    });
    return result;
  });
}

/** Creazione in reception (documento verificato): tessera subito attiva, password temporanea. */
export async function createCustomerInPresence(ctx: ServiceContext, actor: Actor, input: NewCustomerInput): Promise<NewCustomerResult> {
  requireStaff(actor);
  const profile = parseProfile(input);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const result = await insertCustomer(trx, ctx.cipher, profile, input.passwordHash, {
      mustChangePassword: true, cardStatus: 'active', activatedBy: actor.id, now,
    });
    await writeAudit(trx, actor, now, {
      action: 'customer.created_in_presence', entityType: 'customer', entityId: result.customerId,
      details: { cardId: result.cardId },
    });
    return result;
  });
}
