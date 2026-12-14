import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { checkEligibility } from '../customers/eligibility.js';
import { assignManualStrike, removeStrike, waiveBookingDebt } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('strike manuali', () => {
  it('la reception assegna strike; al secondo la tessera è bloccata e il cliente avvisato una volta', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    expect(await assignManualStrike(ctx, reception, { customerId, reason: 'Comportamento scorretto' }))
      .toMatchObject({ activeStrikes: 1, blocked: false });
    expect(await assignManualStrike(ctx, reception, { customerId, reason: 'Danni al campo' }))
      .toMatchObject({ activeStrikes: 2, blocked: true });
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
    const blocked = await t.ownerDb.selectFrom('notification_outbox').select('id').where('template', '=', 'strike.blocked').execute();
    expect(blocked).toHaveLength(1);
  });

  it('permessi e motivo obbligatorio', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    await expectDomainError(assignManualStrike(ctx, customerActor(customerId), { customerId, reason: 'x' }), 'FORBIDDEN');
    await expectDomainError(assignManualStrike(ctx, reception, { customerId, reason: '  ' }), 'INVALID_INPUT');
  });
});

describe('condoni (solo admin, D7)', () => {
  it("rimuovere uno strike richiede l'admin e una nota", async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const s1 = await insertStrikeRow(t.ownerDb, customerId);
    await insertStrikeRow(t.ownerDb, customerId);
    await expectDomainError(removeStrike(ctx, reception, { strikeId: s1, note: 'x' }), 'FORBIDDEN');
    await expectDomainError(removeStrike(ctx, admin, { strikeId: s1, note: '' }), 'INVALID_INPUT');
    await removeStrike(ctx, admin, { strikeId: s1, note: 'Contestazione accolta' });
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES, NOW)).toEqual({ eligible: true });
    const s = await t.ownerDb.selectFrom('strikes').selectAll().where('id', '=', s1).executeTakeFirstOrThrow();
    expect(s).toMatchObject({ clear_reason: 'admin_waiver', cleared_by: admin.id, clear_note: 'Contestazione accolta' });
    await expectDomainError(removeStrike(ctx, admin, { strikeId: s1, note: 'di nuovo' }), 'INVALID_STATE');
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'reason']).where('action', '=', 'strike.removed').execute();
    expect(audit).toEqual([{ action: 'strike.removed', reason: 'Contestazione accolta' }]);
  });

  it('condonare il debito di una prenotazione azzera il suo strike', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: unpaid });
    await expectDomainError(waiveBookingDebt(ctx, reception, { bookingId: unpaid, note: 'x' }), 'FORBIDDEN');
    expect(await waiveBookingDebt(ctx, admin, { bookingId: unpaid, note: 'Errore di registrazione' })).toEqual({ strikesCleared: 1 });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', unpaid).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('waived');
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(waiveBookingDebt(ctx, admin, { bookingId: future, note: 'x' }), 'INVALID_STATE');
  });
});
