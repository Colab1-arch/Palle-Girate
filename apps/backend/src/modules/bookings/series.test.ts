import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { createSeries, previewSeries } from './series.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  return {
    t, ctx: makeCtx(t.appDb, NOW), reception: await insertStaff(t.ownerDb, 'reception'), tennis1,
    base: { courtId: tennis1.id, weekday: 2, startTime: '18:00', slotCount: 1, dateFrom: '2026-11-03', dateTo: '2026-12-22', label: 'Corso tennis' },
  };
}

describe('serie ricorrenti (D9)', () => {
  it('crea tutte le occorrenze del martedì alle 18:00', async () => {
    const { t, ctx, reception, base } = await setup();
    const { seriesId, bookingIds } = await createSeries(ctx, reception, base);
    expect(bookingIds).toHaveLength(8);
    const rows = await t.ownerDb.selectFrom('bookings').select(['starts_at', 'series_id', 'kind']).orderBy('starts_at').execute();
    expect(rows.every((r) => r.series_id === seriesId && r.kind === 'special')).toBe(true);
    expect(rows.map((r) => DateTime.fromJSDate(r.starts_at, { zone: 'Europe/Rome' }).toFormat('ccc HH:mm'))).toEqual(Array<string>(8).fill('Tue 18:00'));
  });

  it('con un conflitto: anteprima lo segnala, la creazione fallisce senza inserire nulla, si può escludere la data', async () => {
    const { t, ctx, reception, base } = await setup();
    await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), startsAt: rome('2026-11-10T18:00') });
    const preview = await previewSeries(ctx, reception, base);
    expect(preview.occurrences).toHaveLength(8);
    expect(preview.conflicts).toEqual([{ date: '2026-11-10', reason: 'SLOT_TAKEN' }]);
    await expect(createSeries(ctx, reception, base)).rejects.toMatchObject({
      code: 'SERIES_CONFLICT', details: { conflicts: [{ date: '2026-11-10', reason: 'SLOT_TAKEN' }] },
    });
    expect(await t.ownerDb.selectFrom('bookings').select('id').execute()).toHaveLength(1);
    const { bookingIds } = await createSeries(ctx, reception, { ...base, skipDates: ['2026-11-10'] });
    expect(bookingIds).toHaveLength(7);
  });

  it('a cavallo del cambio d\'ora resta alle 08:00 locali (Review Focus 2)', async () => {
    const { ctx, reception, tennis1 } = await setup();
    const preview = await previewSeries(ctx, reception, {
      courtId: tennis1.id, weekday: 7, startTime: '08:00', slotCount: 1, dateFrom: '2027-03-21', dateTo: '2027-04-04', label: 'Corso',
    });
    expect(preview.occurrences.map((o) => o.startsAt.toISOString())).toEqual([
      '2027-03-21T07:00:00.000Z', '2027-03-28T06:00:00.000Z', '2027-04-04T06:00:00.000Z',
    ]);
  });

  it('per un cliente ignora il limite 3/14 e l\'orizzonte', async () => {
    const { t, ctx, reception, base } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const { bookingIds } = await createSeries(ctx, reception, { ...base, label: undefined, customerId, dateTo: '2027-03-16' });
    expect(bookingIds).toHaveLength(20);
  });

  it('per un cliente ogni occorrenza deve cadere entro la scadenza della tessera', async () => {
    const { t, ctx, reception, base } = await setup();
    const customerId = await insertCustomer(t.ownerDb, { cardValidUntil: '2026-12-15' });
    const forCustomer = { ...base, label: undefined, customerId };
    await expect(createSeries(ctx, reception, forCustomer)).rejects.toMatchObject({
      code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2026-12-15' },
    });
    expect(await t.ownerDb.selectFrom('bookings').select('id').execute()).toHaveLength(0);
    const { bookingIds } = await createSeries(ctx, reception, { ...forCustomer, dateTo: '2026-12-15' });
    expect(bookingIds).toHaveLength(7);
  });

  it('validazioni e permessi', async () => {
    const { t, ctx, reception, base } = await setup();
    await expectDomainError(createSeries(ctx, reception, { ...base, dateTo: '2028-01-01' }), 'INVALID_INPUT');
    await expectDomainError(createSeries(ctx, reception, { ...base, weekday: 8 }), 'INVALID_INPUT');
    await expectDomainError(createSeries(ctx, reception, { ...base, startTime: '18:10' }), 'SLOT_NOT_ON_GRID');
    const customerId = await insertCustomer(t.ownerDb);
    await expectDomainError(createSeries(ctx, customerActor(customerId), base), 'FORBIDDEN');
  });
});
