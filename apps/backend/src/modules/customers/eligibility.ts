import { isCardExpired, localDateOf, type BookingRules } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import { countActiveStrikes, findCurrentCard } from './repository.js';

export type IneligibilityReason = 'ACCOUNT_NOT_ACTIVE' | 'CARD_NOT_ACTIVE' | 'CARD_EXPIRED' | 'STRIKE_BLOCKED';
export type Eligibility = { eligible: true } | { eligible: false; reason: IneligibilityReason };

/** La tessera scade alla fine del suo ultimo giorno, ora di Roma: conta il giorno locale di `now`. */
export async function checkEligibility(db: Kysely<Database>, customerId: string, rules: BookingRules, now: Date): Promise<Eligibility> {
  const customer = await db.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirst();
  if (!customer) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
  if (customer.status !== 'active') return { eligible: false, reason: 'ACCOUNT_NOT_ACTIVE' };
  const card = await findCurrentCard(db, customerId);
  if (card?.status !== 'active') return { eligible: false, reason: 'CARD_NOT_ACTIVE' };
  if (card.valid_until !== null && isCardExpired(card.valid_until, localDateOf(now))) {
    return { eligible: false, reason: 'CARD_EXPIRED' };
  }
  if ((await countActiveStrikes(db, customerId)) >= rules.strikeBlockThreshold) {
    return { eligible: false, reason: 'STRIKE_BLOCKED' };
  }
  return { eligible: true };
}

/** Da chiamare DOPO lockCustomerOrFail, nella stessa transazione. */
export async function assertEligible(trx: Kysely<Database>, customerId: string, rules: BookingRules, now: Date): Promise<void> {
  const result = await checkEligibility(trx, customerId, rules, now);
  if (result.eligible) return;
  if (result.reason === 'CARD_EXPIRED') {
    const card = await findCurrentCard(trx, customerId);
    throw new DomainError('CARD_EXPIRED', undefined, { validUntil: card?.valid_until });
  }
  throw new DomainError(result.reason);
}

/** La tessera deve valere anche il giorno della partita (ora di Roma). Da chiamare dopo assertEligible. */
export async function assertCardCoversSlot(trx: Kysely<Database>, customerId: string, startsAt: Date): Promise<void> {
  const card = await findCurrentCard(trx, customerId);
  if (card?.status !== 'active' || card.valid_until === null) throw new DomainError('CARD_NOT_ACTIVE');
  if (isCardExpired(card.valid_until, localDateOf(startsAt))) {
    throw new DomainError('CARD_EXPIRES_BEFORE_SLOT', undefined, { validUntil: card.valid_until });
  }
}
