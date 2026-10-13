import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, expectDomainError, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { getCurrentPriceCents, listCurrentPrices, setCourtPrice } from './pricing.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('prezzi', () => {
  it('prezzi iniziali per tutti i campi', async () => {
    const prices = await listCurrentPrices(db().appDb, NOW);
    expect(prices.map((p) => [p.name, p.priceCents])).toEqual([
      ['Calcio', 6000], ['Tennis 1', 1800], ['Tennis 2', 1800], ['Canestro', 2500], ['Bocce', 1000],
    ]);
  });

  it('il nuovo prezzo vale da adesso; il passato resta invariato; i due campi da tennis sono separati', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');
    const tennis2 = await courtByName(ownerDb, 'Tennis 2');
    await setCourtPrice(makeCtx(appDb, NOW), admin, tennis1.id, 2200);
    expect(await getCurrentPriceCents(appDb, tennis1.id, NOW)).toBe(2200);
    expect(await getCurrentPriceCents(appDb, tennis1.id, new Date(NOW.getTime() - 1))).toBe(1800);
    expect(await getCurrentPriceCents(appDb, tennis2.id, NOW)).toBe(1800);
    const audit = await ownerDb.selectFrom('audit_log').select(['action', 'details']).execute();
    expect(audit).toEqual([{ action: 'court.price_changed', details: { courtId: tennis1.id, fromCents: 1800, toCents: 2200 } }]);
  });

  it('due modifiche nello stesso istante: vale l\'ultima', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const bocce = await courtByName(ownerDb, 'Bocce');
    await setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, 1100);
    await setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, 1200);
    expect(await getCurrentPriceCents(appDb, bocce.id, NOW)).toBe(1200);
  });

  it('solo l\'admin; importi interi non negativi', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const admin = await insertStaff(ownerDb, 'admin');
    const bocce = await courtByName(ownerDb, 'Bocce');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), reception, bocce.id, 1200), 'FORBIDDEN');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, -1), 'INVALID_INPUT');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, 12.5), 'INVALID_INPUT');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), admin, crypto.randomUUID(), 100), 'NOT_FOUND');
  });
});
