import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { findCurrentCard } from '../customers/repository.js';
import { activateCard, blockCard, replaceCard, unblockCard } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function cardOf(customerId: string) {
  const card = await findCurrentCard(db().ownerDb, customerId);
  if (!card) throw new Error('nessuna tessera');
  return card;
}

describe('tessere', () => {
  it('attivazione in presenza, una sola volta', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'pending' });
    const card = await cardOf(customerId);
    await activateCard(makeCtx(appDb, NOW), reception, card.id);
    expect(await cardOf(customerId)).toMatchObject({ status: 'active', activated_by: reception.id });
    await expectDomainError(activateCard(makeCtx(appDb, NOW), reception, card.id), 'INVALID_STATE');
  });

  it('il cliente non può attivare la propria tessera', async () => {
    const { appDb, ownerDb } = db();
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'pending' });
    const card = await cardOf(customerId);
    await expectDomainError(activateCard(makeCtx(appDb, NOW), customerActor(customerId), card.id), 'FORBIDDEN');
  });

  it('blocco e riattivazione per motivi non legati agli strike', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb);
    const card = await cardOf(customerId);
    await blockCard(makeCtx(appDb, NOW), reception, card.id, { reason: 'lost', note: 'Smarrita' });
    expect(await cardOf(customerId)).toMatchObject({ status: 'blocked', block_reason: 'lost', block_note: 'Smarrita' });
    await expectDomainError(blockCard(makeCtx(appDb, NOW), reception, card.id, { reason: 'other' }), 'INVALID_STATE');
    await unblockCard(makeCtx(appDb, NOW), reception, card.id);
    expect(await cardOf(customerId)).toMatchObject({ status: 'active', block_reason: null });
  });

  it('sostituzione: nuovo numero attivo, la vecchia tessera passa a replaced', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'blocked' });
    const old = await cardOf(customerId);
    const fresh = await replaceCard(makeCtx(appDb, NOW), reception, customerId);
    expect(fresh.cardNumber).not.toBe(old.number);
    const all = await ownerDb.selectFrom('cards').select(['id', 'status']).where('customer_id', '=', customerId).orderBy('created_at').execute();
    expect(all).toEqual([{ id: old.id, status: 'replaced' }, { id: fresh.cardId, status: 'active' }]);
  });
});
