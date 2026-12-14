import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { replaceCard } from '../cards/service.js';
import { checkEligibility } from './eligibility.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('idoneità a prenotare', () => {
  it('cliente attivo con tessera attiva e meno di 2 strike', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb);
    await insertStrikeRow(ownerDb, id);
    await insertStrikeRow(ownerDb, id, { cleared: true });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, NOW)).toEqual({ eligible: true });
  });

  it('tessera in attesa o bloccata', async () => {
    const { ownerDb, appDb } = db();
    expect(await checkEligibility(appDb, await insertCustomer(ownerDb, { cardStatus: 'pending' }), DEFAULT_RULES, NOW))
      .toEqual({ eligible: false, reason: 'CARD_NOT_ACTIVE' });
    expect(await checkEligibility(appDb, await insertCustomer(ownerDb, { cardStatus: 'blocked' }), DEFAULT_RULES, NOW))
      .toEqual({ eligible: false, reason: 'CARD_NOT_ACTIVE' });
  });

  it('due strike attivi bloccano', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb);
    await insertStrikeRow(ownerDb, id);
    await insertStrikeRow(ownerDb, id);
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
  });

  it('account in attesa di cancellazione', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb, { status: 'deletion_pending' });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'ACCOUNT_NOT_ACTIVE' });
  });

  it('dopo la sostituzione della tessera il cliente resta idoneo (Review Focus 4)', async () => {
    const { ownerDb, appDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const id = await insertCustomer(ownerDb);
    await replaceCard(makeCtx(appDb, NOW), reception, id);
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, NOW)).toEqual({ eligible: true });
  });

  it('tessera scaduta → { eligible: false, reason: \'CARD_EXPIRED\' }', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb, { cardValidUntil: '2026-12-13' });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, rome('2026-12-14T08:00'))).toEqual({ eligible: false, reason: 'CARD_EXPIRED' });
  });

  it('l\'ultimo giorno di validità la tessera vale, alle 00:30 del giorno dopo (ora di Roma) è scaduta', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb, { cardValidUntil: '2026-12-13' });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, rome('2026-12-13T23:59'))).toEqual({ eligible: true });
    // 00:30 a Roma sono ancora le 23:30 del 13 in UTC: conta il giorno di Roma.
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, rome('2026-12-14T00:30'))).toEqual({ eligible: false, reason: 'CARD_EXPIRED' });
  });

  it('una tessera bloccata e scaduta resta CARD_NOT_ACTIVE', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb, { cardStatus: 'blocked', cardValidUntil: '2026-01-01' });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'CARD_NOT_ACTIVE' });
  });
});
