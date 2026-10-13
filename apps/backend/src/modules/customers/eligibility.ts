import type { BookingRules } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import { countActiveStrikes, findCurrentCard } from './repository.js';

export type IneligibilityReason = 'ACCOUNT_NOT_ACTIVE' | 'CARD_NOT_ACTIVE' | 'STRIKE_BLOCKED';
export type Eligibility = { eligible: true } | { eligible: false; reason: IneligibilityReason };

export async function checkEligibility(db: Kysely<Database>, customerId: string, rules: BookingRules): Promise<Eligibility> {
  const customer = await db.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirst();
  if (!customer) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
  if (customer.status !== 'active') return { eligible: false, reason: 'ACCOUNT_NOT_ACTIVE' };
  const card = await findCurrentCard(db, customerId);
  if (card?.status !== 'active') return { eligible: false, reason: 'CARD_NOT_ACTIVE' };
  if ((await countActiveStrikes(db, customerId)) >= rules.strikeBlockThreshold) {
    return { eligible: false, reason: 'STRIKE_BLOCKED' };
  }
  return { eligible: true };
}

/** Da chiamare DOPO lockCustomerOrFail, nella stessa transazione. */
export async function assertEligible(trx: Kysely<Database>, customerId: string, rules: BookingRules): Promise<void> {
  const result = await checkEligibility(trx, customerId, rules);
  if (!result.eligible) throw new DomainError(result.reason);
}
