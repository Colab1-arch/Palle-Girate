import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { getSettings, updateSettings } from './settings.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('impostazioni', () => {
  it('valori di default', async () => {
    expect(await getSettings(db().appDb)).toEqual({ hours: { open: '08:00', close: '23:00' }, rules: DEFAULT_RULES });
  });

  it('l\'admin cambia orari e regole e vede le prenotazioni future fuori orario', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const customer = await insertCustomer(ownerDb);
    const late = await insertBookingRow(ownerDb, { customerId: customer, startsAt: rome('2026-11-03T22:00') });
    await insertBookingRow(ownerDb, { customerId: customer, startsAt: rome('2026-11-04T18:00') });
    await insertBookingRow(ownerDb, { customerId: customer, startsAt: rome('2026-11-01T22:00') }); // passata: ignorata

    const result = await updateSettings(makeCtx(appDb, NOW), admin, {
      hours: { open: '09:00', close: '22:00' },
      rules: { maxActiveBookings: 4 },
    });
    expect(result.settings).toEqual({ hours: { open: '09:00', close: '22:00' }, rules: { ...DEFAULT_RULES, maxActiveBookings: 4 } });
    expect(result.bookingsOutsideHours).toEqual([late]);
  });

  it('solo l\'admin; valori non validi rifiutati', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const admin = await insertStaff(ownerDb, 'admin');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), reception, { rules: { maxActiveBookings: 5 } }), 'FORBIDDEN');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { hours: { open: '22:00', close: '09:00' } }), 'INVALID_INPUT');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { rules: { maxActiveBookings: 0 } }), 'INVALID_INPUT');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { rules: { bookingHorizonDays: 1.5 } }), 'INVALID_INPUT');
    // Oltre il range int4 Postgres risponde 22003 (non 23514): deve comunque diventare INVALID_INPUT.
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { rules: { bookingHorizonDays: 5_000_000_000 } }), 'INVALID_INPUT');
  });
});
