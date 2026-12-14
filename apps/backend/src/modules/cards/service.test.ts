import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { findCurrentCard } from '../customers/repository.js';
import { activateCard, blockCard, renewCard, replaceCard, unblockCard } from './service.js';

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

  it('activateCard fissa inizio oggi (Roma) e fine un anno meno un giorno', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'pending' });
    const card = await cardOf(customerId);
    // 22:30 UTC sono le 23:30 a Roma: il giorno resta il 14.
    await activateCard(makeCtx(appDb, new Date('2026-12-14T22:30:00Z')), reception, card.id);
    expect(await cardOf(customerId)).toMatchObject({ valid_from: '2026-12-14', valid_until: '2027-12-13' });
  });

  it('renewCard da admin: non scaduta allunga di un anno dalla fine; scaduta riparte da oggi; stesso numero', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const customerId = await insertCustomer(ownerDb);
    const card = await cardOf(customerId);
    await ownerDb.updateTable('cards').set({ valid_from: '2026-12-14', valid_until: '2027-12-13' }).where('id', '=', card.id).execute();

    expect(await renewCard(makeCtx(appDb, rome('2027-06-01T10:00')), admin, card.id))
      .toEqual({ validFrom: '2026-12-14', validUntil: '2028-12-13' });
    expect(await cardOf(customerId)).toMatchObject({ id: card.id, number: card.number, status: 'active', valid_until: '2028-12-13' });

    expect(await renewCard(makeCtx(appDb, rome('2029-01-10T10:00')), admin, card.id))
      .toEqual({ validFrom: '2029-01-10', validUntil: '2030-01-09' });
    expect(await cardOf(customerId)).toMatchObject({ id: card.id, number: card.number, valid_from: '2029-01-10', valid_until: '2030-01-09' });

    const audit = await ownerDb
      .selectFrom('audit_log')
      .select(['actor_id', 'details'])
      .where('action', '=', 'card.renewed')
      .where('entity_id', '=', card.id)
      .orderBy('at')
      .execute();
    expect(audit).toEqual([
      { actor_id: admin.id, details: { previousValidUntil: '2027-12-13', validUntil: '2028-12-13' } },
      { actor_id: admin.id, details: { previousValidUntil: '2028-12-13', validUntil: '2030-01-09' } },
    ]);
  });

  it('renewCard rifiuta una tessera bloccata o in attesa con INVALID_STATE e lo fa solo l\'admin', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const reception = await insertStaff(ownerDb, 'reception');
    const blocked = await cardOf(await insertCustomer(ownerDb, { cardStatus: 'blocked' }));
    const pending = await cardOf(await insertCustomer(ownerDb, { cardStatus: 'pending' }));
    const activeCustomer = await insertCustomer(ownerDb);
    const active = await cardOf(activeCustomer);
    await expectDomainError(renewCard(makeCtx(appDb, NOW), admin, blocked.id), 'INVALID_STATE');
    await expectDomainError(renewCard(makeCtx(appDb, NOW), admin, pending.id), 'INVALID_STATE');
    await expectDomainError(renewCard(makeCtx(appDb, NOW), reception, active.id), 'FORBIDDEN');
    await expectDomainError(renewCard(makeCtx(appDb, NOW), customerActor(activeCustomer), active.id), 'FORBIDDEN');
    expect(await cardOf(activeCustomer)).toMatchObject({ valid_until: active.valid_until });
  });

  it('replaceCard copia le date della tessera sostituita', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'blocked', cardValidUntil: '2027-03-31' });
    const fresh = await replaceCard(makeCtx(appDb, NOW), reception, customerId);
    const card = await ownerDb.selectFrom('cards').select(['valid_from', 'valid_until']).where('id', '=', fresh.cardId).executeTakeFirstOrThrow();
    expect(card).toEqual({ valid_from: '2020-01-01', valid_until: '2027-03-31' });
  });

  it('replaceCard di una tessera in attesa calcola le date da oggi', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'pending' });
    const fresh = await replaceCard(makeCtx(appDb, NOW), reception, customerId);
    const card = await ownerDb.selectFrom('cards').select(['valid_from', 'valid_until']).where('id', '=', fresh.cardId).executeTakeFirstOrThrow();
    expect(card).toEqual({ valid_from: '2026-11-02', valid_until: '2027-11-01' });
  });
});
