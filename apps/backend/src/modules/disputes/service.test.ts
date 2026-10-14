import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  customerActor, expectDomainError, expectPgError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { requestAccountDeletion } from '../account-deletion/service.js';
import { listDisputes, listMyDisputes, resolveDispute, submitDispute } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const UNKNOWN_ID = '3f2b8c1e-9d4a-4e6b-8a57-1c0d2e3f4a5b';

async function insertPaymentRow(t: ReturnType<typeof db>, bookingId: string, receivedBy: string): Promise<string> {
  const { id } = await t.ownerDb
    .insertInto('payments')
    .values({ booking_id: bookingId, kind: 'payment', amount_cents: 1800, received_by: receivedBy, received_at: NOW })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function setup() {
  const t = db();
  const ctx = makeCtx(t.appDb, NOW);
  const admin = await insertStaff(t.ownerDb, 'admin');
  const reception = await insertStaff(t.ownerDb, 'reception');
  const customerId = await insertCustomer(t.ownerDb);
  return { t, ctx, admin, reception, customerId, customer: customerActor(customerId) };
}

describe('invio', () => {
  it('funziona senza collegamento e con un collegamento a prenotazione, pagamento o strike propri', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'paid' });
    const payment = await insertPaymentRow(t, booking, admin.id);
    const strike = await insertStrikeRow(t.ownerDb, customerId);
    await submitDispute(ctx, customer, { type: 'support', message: 'Come funziona?' });
    await submitDispute(ctx, customer, { type: 'dispute', message: 'Ho pagato', bookingId: booking });
    await submitDispute(ctx, customer, { type: 'dispute', message: 'Importo errato', paymentId: payment });
    await submitDispute(ctx, customer, { type: 'dispute', message: 'Strike ingiusto', strikeId: strike });
    const rows = await t.ownerDb.selectFrom('disputes').select(['status', 'booking_id', 'payment_id', 'strike_id', 'created_at']).execute();
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.status === 'open' && r.created_at.getTime() === NOW.getTime())).toBe(true);
    expect(rows.map((r) => [r.booking_id, r.payment_id, r.strike_id].filter(Boolean).length).sort()).toEqual([0, 1, 1, 1]);
  });

  it("accoda la notifica allo staff e scrive l'audit senza il messaggio", async () => {
    const { t, ctx, customerId, customer } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00') });
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'Testo riservato del cliente', bookingId: booking });
    const outbox = await t.ownerDb.selectFrom('notification_outbox').selectAll().where('template', '=', 'staff.dispute_opened').execute();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ channel: 'staff', user_id: null, params: { disputeId, type: 'dispute' } });
    const audit = await t.ownerDb.selectFrom('audit_log').selectAll().where('action', '=', 'dispute.opened').execute();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_id: customerId, entity_type: 'dispute', entity_id: disputeId, details: { type: 'dispute', linkKind: 'booking' } });
    expect(JSON.stringify([audit, outbox])).not.toContain('riservato');
  });

  it('prenotazioni, pagamenti e strike di un altro cliente → NOT_FOUND', async () => {
    const { t, ctx, admin, customer } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const booking = await insertBookingRow(t.ownerDb, { customerId: otherId, startsAt: rome('2026-11-01T18:00'), paymentState: 'paid' });
    const payment = await insertPaymentRow(t, booking, admin.id);
    const strike = await insertStrikeRow(t.ownerDb, otherId);
    for (const link of [{ bookingId: booking }, { paymentId: payment }, { strikeId: strike }, { bookingId: UNKNOWN_ID }]) {
      await expectDomainError(submitDispute(ctx, customer, { type: 'dispute', message: 'x', ...link }), 'NOT_FOUND');
    }
    expect(await t.ownerDb.selectFrom('disputes').select('id').execute()).toEqual([]);
  });

  it('due collegamenti insieme → INVALID_INPUT; anche il CHECK del database li rifiuta', async () => {
    const { t, ctx, customerId, customer } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00') });
    const strike = await insertStrikeRow(t.ownerDb, customerId);
    await expectDomainError(submitDispute(ctx, customer, { type: 'dispute', message: 'x', bookingId: booking, strikeId: strike }), 'INVALID_INPUT');
    await expectPgError(
      t.ownerDb
        .insertInto('disputes')
        .values({ customer_id: customerId, type: 'dispute', message: 'x', booking_id: booking, strike_id: strike, created_at: NOW })
        .execute(),
      '23514',
    );
  });

  it('messaggio vuoto o troppo lungo → INVALID_INPUT', async () => {
    const { ctx, customer } = await setup();
    await expectDomainError(submitDispute(ctx, customer, { type: 'support', message: '   ' }), 'INVALID_INPUT');
    await expectDomainError(submitDispute(ctx, customer, { type: 'support', message: 'a'.repeat(2001) }), 'INVALID_INPUT');
  });

  it('alla sesta richiesta aperta → TOO_MANY_OPEN_REQUESTS; chiudendone una si può inviare ancora', async () => {
    const { t, ctx, reception, customer } = await setup();
    for (let i = 0; i < 5; i++) await submitDispute(ctx, customer, { type: 'support', message: `Domanda ${String(i)}` });
    await expectDomainError(submitDispute(ctx, customer, { type: 'support', message: 'Una di troppo' }), 'TOO_MANY_OPEN_REQUESTS');
    const first = await t.ownerDb.selectFrom('disputes').select('id').orderBy('id').executeTakeFirstOrThrow();
    await resolveDispute(ctx, reception, { disputeId: first.id, outcome: 'closed', note: 'Risposto' });
    await submitDispute(ctx, customer, { type: 'support', message: 'Ora si può' });
  });

  it("solo un cliente invia, e non se l'account è anonimizzato", async () => {
    const { t, ctx, reception, customerId, customer } = await setup();
    await expectDomainError(submitDispute(ctx, reception, { type: 'support', message: 'x' }), 'FORBIDDEN');
    await t.ownerDb.updateTable('customers').set({ status: 'anonymized' }).where('user_id', '=', customerId).execute();
    await expectDomainError(submitDispute(ctx, customer, { type: 'support', message: 'x' }), 'INVALID_STATE');
  });
});

describe('visibilità', () => {
  it('il cliente vede solo le proprie, dalla più recente; lo staff le vede tutte', async () => {
    const { t, ctx, reception, customerId, customer } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), courtName: 'Tennis 2' });
    const first = await submitDispute(ctx, customer, { type: 'dispute', message: 'Prima', bookingId: booking });
    ctx.setNow(rome('2026-11-02T11:00'));
    const second = await submitDispute(ctx, customer, { type: 'support', message: 'Seconda' });
    ctx.setNow(rome('2026-11-02T11:30'));
    const third = await submitDispute(ctx, customerActor(otherId), { type: 'support', message: 'Di un altro' });

    const mine = await listMyDisputes(t.appDb, customerId);
    expect(mine.map((d) => d.id)).toEqual([second.disputeId, first.disputeId]);
    expect(mine[1]).toMatchObject({
      type: 'dispute', status: 'open', message: 'Prima', resolvedAt: null, resolutionNote: null,
      booking: { id: booking, courtName: 'Tennis 2', startsAt: rome('2026-11-01T18:00').toISOString() },
    });
    expect(mine[0]).toMatchObject({ booking: null });

    // `open`: la reception le vede tutte, dalla più vecchia.
    const open = await listDisputes(t.appDb, { status: 'open' });
    expect(open).toHaveLength(3);
    expect(open[0]?.id).toBe(first.disputeId);
    expect(open[0]).toMatchObject({ customer: { id: customerId, firstName: 'Mario' }, linkKind: 'booking', waivable: false });

    ctx.setNow(rome('2026-11-02T12:00'));
    await resolveDispute(ctx, reception, { disputeId: second.disputeId, outcome: 'closed', note: 'Fatto' });
    expect(await listDisputes(t.appDb, { status: 'open' })).toHaveLength(2);
    // `all`: dalla più recente; la chiusa porta nota e data.
    const all = await listDisputes(t.appDb, { status: 'all' });
    expect(all).toHaveLength(3);
    expect(all.map((d) => d.id)).toEqual([third.disputeId, second.disputeId, first.disputeId]);
    expect(all[1]).toMatchObject({ status: 'closed', resolutionNote: 'Fatto', resolvedAt: rome('2026-11-02T12:00').toISOString() });
  });

  it('waivable: strike attivo o prenotazione unpaid_strike / late_cancelled + due; non per pagate, future, strike azzerati, pagamenti', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-01T18:00'), paymentState: 'unpaid_strike' });
    const late = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-02T18:00'), state: 'late_cancelled', paymentState: 'due' });
    const paid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-03T18:00'), paymentState: 'paid' });
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-20T18:00'), paymentState: 'due' });
    const payment = await insertPaymentRow(t, paid, admin.id);
    const activeStrike = await insertStrikeRow(t.ownerDb, customerId);
    const clearedStrike = await insertStrikeRow(t.ownerDb, customerId, { cleared: true });
    const cases = [
      ['unpaid', { bookingId: unpaid }, true], ['late', { bookingId: late }, true], ['paid', { bookingId: paid }, false],
      ['future', { bookingId: future }, false], ['payment', { paymentId: payment }, false], ['strike', { strikeId: activeStrike }, true],
      ['cleared', { strikeId: clearedStrike }, false], ['none', {}, false],
    ] as const;
    for (const [name, link] of cases) {
      await submitDispute(ctx, customer, { type: 'dispute', message: name, ...link });
      // Il limite è di 5 richieste aperte: chiudo subito quella appena creata.
      await t.ownerDb.updateTable('disputes').set({ status: 'accepted', resolved_at: NOW, resolved_by: admin.id }).where('message', '=', name).execute();
    }
    const listed = await listDisputes(t.appDb, { status: 'all' });
    expect(Object.fromEntries(listed.map((d) => [d.message, d.waivable]))).toEqual(Object.fromEntries(cases.map(([name, , waivable]) => [name, waivable])));
    expect(Object.fromEntries(listed.map((d) => [d.message, d.linkKind]))).toEqual({
      unpaid: 'booking', late: 'booking', paid: 'booking', future: 'booking', payment: 'payment', strike: 'strike', cleared: 'strike', none: null,
    });
  });
});

describe('risoluzione: permessi e stati', () => {
  it('la reception chiude una richiesta di aiuto ma non può accogliere né respingere una contestazione', async () => {
    const { t, ctx, reception, customer, customerId } = await setup();
    const support = await submitDispute(ctx, customer, { type: 'support', message: 'Aiuto' });
    const dispute = await submitDispute(ctx, customer, { type: 'dispute', message: 'Contesto' });
    await expectDomainError(resolveDispute(ctx, reception, { disputeId: dispute.disputeId, outcome: 'accepted', note: 'ok' }), 'FORBIDDEN');
    await expectDomainError(resolveDispute(ctx, reception, { disputeId: dispute.disputeId, outcome: 'rejected', note: 'no' }), 'FORBIDDEN');
    await expectDomainError(resolveDispute(ctx, customerActor(customerId), { disputeId: support.disputeId, outcome: 'closed', note: 'x' }), 'FORBIDDEN');
    expect(await resolveDispute(ctx, reception, { disputeId: support.disputeId, outcome: 'closed', note: 'Risolto in reception' })).toEqual({ waived: null });
    const row = await t.ownerDb.selectFrom('disputes').selectAll().where('id', '=', support.disputeId).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ status: 'closed', resolution_note: 'Risolto in reception', resolved_by: reception.id });
    expect(row.resolved_at?.getTime()).toBe(NOW.getTime());
  });

  it('esiti incoerenti col tipo → INVALID_INPUT; nota obbligatoria; waive solo con accepted', async () => {
    const { ctx, admin, reception, customer } = await setup();
    const support = await submitDispute(ctx, customer, { type: 'support', message: 'Aiuto' });
    const dispute = await submitDispute(ctx, customer, { type: 'dispute', message: 'Contesto' });
    await expectDomainError(resolveDispute(ctx, reception, { disputeId: dispute.disputeId, outcome: 'closed', note: 'x' }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'closed', note: 'x' }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: support.disputeId, outcome: 'accepted', note: 'x' }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'accepted', note: '  ' }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'accepted', note: 'a'.repeat(1001) }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'rejected', note: 'x', waive: true }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, reception, { disputeId: support.disputeId, outcome: 'closed', note: 'x', waive: true }), 'INVALID_INPUT');
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: UNKNOWN_ID, outcome: 'rejected', note: 'x' }), 'NOT_FOUND');
  });

  it('risolvere due volte → INVALID_STATE', async () => {
    const { ctx, admin, reception, customer } = await setup();
    const support = await submitDispute(ctx, customer, { type: 'support', message: 'Aiuto' });
    const dispute = await submitDispute(ctx, customer, { type: 'dispute', message: 'Contesto' });
    await resolveDispute(ctx, reception, { disputeId: support.disputeId, outcome: 'closed', note: 'Fatto' });
    await expectDomainError(resolveDispute(ctx, reception, { disputeId: support.disputeId, outcome: 'closed', note: 'Ancora' }), 'INVALID_STATE');
    await resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'rejected', note: 'Non ci sono prove' });
    await expectDomainError(resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'accepted', note: 'Ripensamento' }), 'INVALID_STATE');
  });

  it("notifica il cliente e scrive l'audit con esito e condono, senza testi", async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'Messaggio riservato' });
    await resolveDispute(ctx, admin, { disputeId, outcome: 'rejected', note: 'Nota riservata' });
    const outbox = await t.ownerDb.selectFrom('notification_outbox').selectAll().where('template', '=', 'dispute.resolved').execute();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ channel: 'customer', user_id: customerId, params: { disputeId, outcome: 'rejected' } });
    const audit = await t.ownerDb.selectFrom('audit_log').selectAll().where('action', '=', 'dispute.resolved').execute();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_id: admin.id, entity_type: 'dispute', entity_id: disputeId, details: { outcome: 'rejected', waived: null } });
    expect(JSON.stringify([outbox, audit])).not.toContain('riservat');
  });

  it('cliente anonimizzato: si può ancora chiudere la richiesta, ma senza testo e senza notifica al cliente', async () => {
    const { t, ctx, admin, reception, customerId, customer } = await setup();
    const support = await submitDispute(ctx, customer, { type: 'support', message: 'Aiuto' });
    const dispute = await submitDispute(ctx, customer, { type: 'dispute', message: 'Contesto' });
    expect(await requestAccountDeletion(ctx, customer)).toEqual({ status: 'anonymized' });

    await resolveDispute(ctx, reception, { disputeId: support.disputeId, outcome: 'closed', note: 'Risposta riservata' });
    await resolveDispute(ctx, admin, { disputeId: dispute.disputeId, outcome: 'rejected', note: 'Motivo riservato' });
    const rows = await t.ownerDb.selectFrom('disputes').select(['id', 'status', 'message', 'resolution_note', 'resolved_by']).orderBy('type').execute();
    expect(rows).toEqual([
      { id: dispute.disputeId, status: 'rejected', message: null, resolution_note: null, resolved_by: admin.id },
      { id: support.disputeId, status: 'closed', message: null, resolution_note: null, resolved_by: reception.id },
    ]);
    const outbox = await t.ownerDb.selectFrom('notification_outbox').select('id').where('template', '=', 'dispute.resolved').where('user_id', '=', customerId).execute();
    expect(outbox).toEqual([]);
    expect(await t.ownerDb.selectFrom('audit_log').select('id').where('action', '=', 'dispute.resolved').execute()).toHaveLength(2);
  });
});

describe('«accogli e condona»', () => {
  it('su una prenotazione unpaid_strike: prenotazione waived, strike azzerato e contestazione accolta nella stessa transazione', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const strike = await insertStrikeRow(t.ownerDb, customerId, { bookingId: unpaid });
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'Avevo pagato', bookingId: unpaid });
    expect(await resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'Pagato in contanti', waive: true })).toEqual({ waived: 'booking' });
    const booking = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', unpaid).executeTakeFirstOrThrow();
    expect(booking.payment_state).toBe('waived');
    const s = await t.ownerDb.selectFrom('strikes').selectAll().where('id', '=', strike).executeTakeFirstOrThrow();
    expect(s).toMatchObject({ clear_reason: 'admin_waiver', clear_note: 'Pagato in contanti', cleared_by: admin.id });
    const d = await t.ownerDb.selectFrom('disputes').selectAll().where('id', '=', disputeId).executeTakeFirstOrThrow();
    expect(d).toMatchObject({ status: 'accepted', resolution_note: 'Pagato in contanti', resolved_by: admin.id });
    const audit = await t.ownerDb.selectFrom('audit_log').select('details').where('action', '=', 'dispute.resolved').executeTakeFirstOrThrow();
    expect(audit.details).toEqual({ outcome: 'accepted', waived: 'booking' });
  });

  it('cliente anonimizzato: il condono usa la nota fissa e il testo dello staff non finisce in strike né in audit', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const strike = await insertStrikeRow(t.ownerDb, customerId, { bookingId: unpaid });
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'Avevo pagato', bookingId: unpaid });
    await t.ownerDb.updateTable('customers').set({ status: 'anonymized' }).where('user_id', '=', customerId).execute();
    expect(await resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'Testo riservato dello staff', waive: true })).toEqual({ waived: 'booking' });
    const s = await t.ownerDb.selectFrom('strikes').select(['clear_reason', 'clear_note']).where('id', '=', strike).executeTakeFirstOrThrow();
    expect(s).toEqual({ clear_reason: 'admin_waiver', clear_note: 'Contestazione accolta' });
    const audits = await t.ownerDb.selectFrom('audit_log').select(['reason', 'details']).execute();
    expect(JSON.stringify(audits)).not.toContain('Testo riservato');
    expect(audits.find((a) => a.reason === 'Contestazione accolta')).toBeDefined();
    const d = await t.ownerDb.selectFrom('disputes').select('resolution_note').where('id', '=', disputeId).executeTakeFirstOrThrow();
    expect(d.resolution_note).toBeNull();
  });

  it('su uno strike collegato: lo azzera', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const strike = await insertStrikeRow(t.ownerDb, customerId);
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'Ingiusto', strikeId: strike });
    expect(await resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'Hai ragione', waive: true })).toEqual({ waived: 'strike' });
    const s = await t.ownerDb.selectFrom('strikes').select(['cleared_at', 'clear_reason']).where('id', '=', strike).executeTakeFirstOrThrow();
    expect(s.clear_reason).toBe('admin_waiver');
    expect(s.cleared_at?.getTime()).toBe(NOW.getTime());
  });

  it('accogliere senza condono non tocca prenotazione e strike', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'x', bookingId: unpaid });
    expect(await resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'Accolta, ma resta il debito' })).toEqual({ waived: null });
    const booking = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', unpaid).executeTakeFirstOrThrow();
    expect(booking.payment_state).toBe('unpaid_strike');
  });

  it('Review Focus 5: prenotazione già pagata → INVALID_STATE, contestazione ancora aperta e prenotazione invariata', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'x', bookingId: unpaid });
    // Nel frattempo il debito viene pagato.
    await t.ownerDb.updateTable('bookings').set({ payment_state: 'paid' }).where('id', '=', unpaid).execute();
    await expectDomainError(resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'x', waive: true }), 'INVALID_STATE');
    const d = await t.ownerDb.selectFrom('disputes').select(['status', 'resolved_at', 'resolved_by', 'resolution_note']).where('id', '=', disputeId).executeTakeFirstOrThrow();
    expect(d).toEqual({ status: 'open', resolved_at: null, resolved_by: null, resolution_note: null });
    const booking = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', unpaid).executeTakeFirstOrThrow();
    expect(booking.payment_state).toBe('paid');
    expect(await t.ownerDb.selectFrom('notification_outbox').select('id').where('template', '=', 'dispute.resolved').execute()).toEqual([]);
    expect(await t.ownerDb.selectFrom('audit_log').select('id').where('action', '=', 'dispute.resolved').execute()).toEqual([]);
  });

  it('strike già azzerato → INVALID_STATE e nessuna modifica', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const strike = await insertStrikeRow(t.ownerDb, customerId);
    const { disputeId } = await submitDispute(ctx, customer, { type: 'dispute', message: 'x', strikeId: strike });
    await t.ownerDb.updateTable('strikes').set({ cleared_at: NOW, clear_reason: 'admin_waiver' }).where('id', '=', strike).execute();
    await expectDomainError(resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'x', waive: true }), 'INVALID_STATE');
    expect((await t.ownerDb.selectFrom('disputes').select('status').where('id', '=', disputeId).executeTakeFirstOrThrow()).status).toBe('open');
  });

  it('pagamento collegato o nessun collegamento → INVALID_STATE (niente da condonare)', async () => {
    const { t, ctx, admin, customerId, customer } = await setup();
    const paid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'paid' });
    const payment = await insertPaymentRow(t, paid, admin.id);
    const onPayment = await submitDispute(ctx, customer, { type: 'dispute', message: 'x', paymentId: payment });
    const unlinked = await submitDispute(ctx, customer, { type: 'dispute', message: 'y' });
    for (const { disputeId } of [onPayment, unlinked]) {
      await expectDomainError(resolveDispute(ctx, admin, { disputeId, outcome: 'accepted', note: 'x', waive: true }), 'INVALID_STATE');
      expect((await t.ownerDb.selectFrom('disputes').select('status').where('id', '=', disputeId).executeTakeFirstOrThrow()).status).toBe('open');
    }
  });
});
