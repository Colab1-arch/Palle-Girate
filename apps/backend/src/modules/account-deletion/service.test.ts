import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { waitForLockWaiters } from '../../../test/helpers/locks.js';
import { createSession } from '../../security/sessions.js';
import { authenticate } from '../accounts/service.js';
import { listRefundsDue } from '../closures/service.js';
import { searchCustomers } from '../customers/queries.js';
import { registerPayment } from '../payments/service.js';
import {
  pendingDeletionsJob, processPendingDeletions, requestAccountDeletion, withdrawAccountDeletion,
} from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

type T = ReturnType<typeof db>;

async function insertPaymentRow(t: T, bookingId: string, receivedBy: string): Promise<string> {
  const { id } = await t.ownerDb
    .insertInto('payments')
    .values({ booking_id: bookingId, kind: 'payment', amount_cents: 1800, received_by: receivedBy, received_at: rome('2026-10-30T09:00') })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function customerRow(t: T, customerId: string) {
  return t.ownerDb.selectFrom('customers').selectAll().where('user_id', '=', customerId).executeTakeFirstOrThrow();
}

async function bookingRow(t: T, bookingId: string) {
  return t.ownerDb
    .selectFrom('bookings')
    .select(['state', 'payment_state', 'cancelled_at', 'cancelled_by', 'cancel_reason'])
    .where('id', '=', bookingId)
    .executeTakeFirstOrThrow();
}

async function outbox(t: T, template: string) {
  return t.ownerDb.selectFrom('notification_outbox').selectAll().where('template', '=', template).execute();
}

/** Attende che una sessione sia in coda sul lock di riga tenuto dalla transazione `xid`. */
async function waitForXidWaiter(t: T, xid: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'transactionid' AND transactionid::text = ${xid} AND NOT granted
    `.execute(t.ownerDb);
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Nessuna sessione in attesa della transazione ${xid}`);
}

async function audit(t: T, action: string) {
  return t.ownerDb.selectFrom('audit_log').selectAll().where('action', '=', action).execute();
}

describe('richiesta di cancellazione senza debito: anonimizzazione immediata', () => {
  it('anonimizza cliente, tessera, sessioni, login e prenotazioni future; il resto rimane', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const otherId = await insertCustomer(t.ownerDb);
    const before = await customerRow(t, customerId);
    const oldLogin = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', customerId).executeTakeFirstOrThrow()).login;

    const past = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'paid' });
    const pastPayment = await insertPaymentRow(t, past, admin.id);
    const strike = await insertStrikeRow(t.ownerDb, customerId);
    const futureDue = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), courtName: 'Tennis 1' });
    const futurePaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-04T18:00'), courtName: 'Tennis 2', paymentState: 'paid' });
    await insertPaymentRow(t, futurePaid, admin.id);
    const otherBooking = await insertBookingRow(t.ownerDb, { customerId: otherId, startsAt: rome('2026-11-03T18:00'), courtName: 'Calcio' });
    await createSession(t.appDb, { id: customerId, role: 'customer' }, NOW, 'Mozilla/5.0 (Windows)');
    await createSession(t.appDb, { id: customerId, role: 'customer' }, NOW, 'Mozilla/5.0 (Android)');
    await createSession(t.appDb, { id: otherId, role: 'customer' }, NOW, 'Mozilla/5.0 (Mac)');

    expect(await requestAccountDeletion(ctx, customerActor(customerId))).toEqual({ status: 'anonymized' });

    // Lo user-agent è un dato personale: sparisce dalle sessioni del cliente, resta quello degli altri.
    const agents = await t.ownerDb.selectFrom('sessions').select(['user_id', 'user_agent']).execute();
    expect(agents.filter((r) => r.user_id === customerId).map((r) => r.user_agent)).toEqual([null, null]);
    expect(agents.filter((r) => r.user_id === otherId).map((r) => r.user_agent)).toEqual(['Mozilla/5.0 (Mac)']);

    const c = await customerRow(t, customerId);
    expect(c).toMatchObject({
      first_name: 'Cliente cancellato', last_name: `#${customerId}`, birth_date: null, email: null, phone_enc: null,
      status: 'anonymized', anonymized_at: NOW, created_at: before.created_at,
    });

    expect(await bookingRow(t, futureDue)).toEqual({
      state: 'cancelled', payment_state: 'none', cancelled_at: NOW, cancelled_by: customerId, cancel_reason: 'account_deleted',
    });
    expect(await bookingRow(t, futurePaid)).toEqual({
      state: 'closure_cancelled', payment_state: 'paid', cancelled_at: NOW, cancelled_by: customerId, cancel_reason: 'account_deleted',
    });
    expect((await listRefundsDue(t.appDb)).map((r) => r.bookingId)).toEqual([futurePaid]);
    expect(await bookingRow(t, past)).toMatchObject({ state: 'active', payment_state: 'paid', cancel_reason: null });
    expect(await bookingRow(t, otherBooking)).toMatchObject({ state: 'active', payment_state: 'due' });
    expect(await t.ownerDb.selectFrom('payments').select('id').where('id', '=', pastPayment).execute()).toHaveLength(1);
    expect(await t.ownerDb.selectFrom('strikes').select(['id', 'cleared_at']).where('customer_id', '=', customerId).execute())
      .toEqual([{ id: strike, cleared_at: null }]);

    const cards = await t.ownerDb.selectFrom('cards').select(['status', 'block_reason', 'block_note']).where('customer_id', '=', customerId).execute();
    expect(cards).toEqual([{ status: 'deactivated', block_reason: null, block_note: null }]);

    const sessions = await t.ownerDb.selectFrom('sessions').select(['user_id', 'revoked_at']).execute();
    expect(sessions.filter((s) => s.user_id === customerId).map((s) => s.revoked_at)).toEqual([NOW, NOW]);
    expect(sessions.filter((s) => s.user_id === otherId).map((s) => s.revoked_at)).toEqual([null]);

    const user = await t.ownerDb.selectFrom('users').selectAll().where('id', '=', customerId).executeTakeFirstOrThrow();
    expect(user).toMatchObject({ login: `deleted:${customerId}`, status: 'disabled', updated_at: NOW });
    expect(user.password_hash).toBe('!account-deleted');
    // Né la vecchia email né il nuovo login permettono l'accesso, e nessuno dei due lancia.
    expect(await authenticate(t.appDb, oldLogin, 'x')).toBeNull();
    expect(await authenticate(t.appDb, `deleted:${customerId}`, user.password_hash)).toBeNull();
    expect(await authenticate(t.appDb, `deleted:${customerId}`, '')).toBeNull();

    expect(await searchCustomers(t.appDb, 'Cliente cancellato')).toEqual([]);
    expect(await searchCustomers(t.appDb, before.last_name)).toEqual([]);
    const card = await t.ownerDb.selectFrom('cards').select('number').where('customer_id', '=', customerId).executeTakeFirstOrThrow();
    expect(await searchCustomers(t.appDb, card.number)).toEqual([]);
    expect(await searchCustomers(t.appDb, 'Mario')).toEqual([expect.objectContaining({ customerId: otherId })]);

    const deleted = await outbox(t, 'account.deleted');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatchObject({ channel: 'customer', user_id: customerId, scheduled_for: NOW });
    const anonymizedAudit = await audit(t, 'customer.anonymized');
    expect(anonymizedAudit).toHaveLength(1);
    expect(anonymizedAudit[0]).toMatchObject({
      actor_type: 'user', actor_id: customerId, entity_type: 'customer', entity_id: customerId, details: { cancelledBookings: 2, refundsDue: 1 },
    });
    // Nello storico e nell'outbox nessun dato personale.
    expect(JSON.stringify([deleted, anonymizedAudit])).not.toContain(before.email ?? '###');
  });

  it('le contestazioni restano con il loro esito, ma senza testi', async () => {
    const t = db();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const otherId = await insertCustomer(t.ownerDb);
    await t.ownerDb.insertInto('disputes').values([
      { customer_id: customerId, type: 'support', message: 'Domanda aperta', created_at: NOW },
      {
        customer_id: customerId, type: 'dispute', message: 'Contesto la multa', status: 'rejected', resolution_note: 'Nessun errore',
        resolved_by: admin.id, resolved_at: NOW, created_at: NOW,
      },
      { customer_id: otherId, type: 'support', message: 'Altro cliente', created_at: NOW },
    ]).execute();

    await requestAccountDeletion(makeCtx(t.appDb, NOW), customerActor(customerId));

    const rows = await t.ownerDb.selectFrom('disputes').select(['customer_id', 'type', 'status', 'message', 'resolution_note']).orderBy('type').execute();
    expect(rows.filter((r) => r.customer_id === customerId)).toEqual([
      { customer_id: customerId, type: 'dispute', status: 'rejected', message: null, resolution_note: null },
      { customer_id: customerId, type: 'support', status: 'open', message: null, resolution_note: null },
    ]);
    expect(rows.find((r) => r.customer_id === otherId)?.message).toBe('Altro cliente');
  });

  it('una tessera bloccata viene disattivata e perde motivo e nota', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb, { cardStatus: 'blocked' });
    await t.ownerDb.updateTable('cards').set({ block_note: 'Persa al campo' }).where('customer_id', '=', customerId).execute();
    await requestAccountDeletion(makeCtx(t.appDb, NOW), customerActor(customerId));
    const cards = await t.ownerDb.selectFrom('cards').select(['status', 'block_reason', 'block_note']).where('customer_id', '=', customerId).execute();
    expect(cards).toEqual([{ status: 'deactivated', block_reason: null, block_note: null }]);
  });
});

describe('richiesta di cancellazione con debito: rifiutata', () => {
  async function expectOpenDebt(t: T, customerId: string, openDebtCents: number) {
    await expect(requestAccountDeletion(makeCtx(t.appDb, NOW), customerActor(customerId))).rejects.toMatchObject({
      name: 'DomainError', code: 'OPEN_DEBT', details: { openDebtCents },
    });
    expect(await customerRow(t, customerId)).toMatchObject({ status: 'active', deletion_requested_at: null, anonymized_at: null, first_name: 'Mario' });
    expect(await outbox(t, 'account.deleted')).toHaveLength(0);
    expect(await audit(t, 'customer.deletion_requested')).toHaveLength(0);
  }

  it('con un debito aperto la richiesta è rifiutata con OPEN_DEBT e l\'importo; lo stato resta active', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const fine = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 2500 });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: fine });
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    await expectOpenDebt(t, customerId, 2500);
    expect(await bookingRow(t, future)).toMatchObject({ state: 'active', payment_state: 'due' });
  });

  it('cancellazione tardiva non pagata: è debito e il rifiuto la conta', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T11:00'), state: 'late_cancelled' });
    await expectOpenDebt(t, customerId, 1800);
  });

  it('con una partita iniziata e non pagata il rifiuto conta anche quella', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const running = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T09:30'), courtName: 'Calcio', priceCents: 4000 });
    await expectOpenDebt(t, customerId, 4000);
    expect(await bookingRow(t, running)).toMatchObject({ state: 'active', payment_state: 'due' });
  });
});

describe('cliente già in deletion_pending', () => {
  it('il job lo anonimizza solo dopo il pagamento in reception', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });
    const fine = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 2500 });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: fine });
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });

    // Senza pagamento il job non lo tocca.
    expect(await processPendingDeletions(ctx)).toEqual({ anonymized: 0, failures: [] });
    expect((await customerRow(t, customerId)).status).toBe('deletion_pending');
    expect(await bookingRow(t, future)).toMatchObject({ state: 'active', payment_state: 'due' });

    await registerPayment(ctx, reception, { bookingId: fine });
    ctx.setNow(rome('2026-11-02T10:01'));
    expect(await pendingDeletionsJob.run(ctx)).toEqual({ anonymized: 1, failures: [] });
    expect(await customerRow(t, customerId)).toMatchObject({ status: 'anonymized', anonymized_at: rome('2026-11-02T10:01') });
    // Eseguita dal job: cancelled_by NULL e attore di sistema nello storico.
    expect(await bookingRow(t, future)).toEqual({
      state: 'cancelled', payment_state: 'none', cancelled_at: rome('2026-11-02T10:01'), cancelled_by: null, cancel_reason: 'account_deleted',
    });
    expect(await audit(t, 'customer.anonymized')).toEqual([
      expect.objectContaining({ actor_type: 'system', actor_id: null, details: { cancelledBookings: 1, refundsDue: 0 } }),
    ]);
    expect(await processPendingDeletions(ctx)).toEqual({ anonymized: 0, failures: [] });
  });

  it("una partita in corso non pagata (o finita e non ancora elaborata) tiene l'account in attesa", async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T09:30'), courtName: 'Calcio', priceCents: 4000 });
    expect(await processPendingDeletions(ctx)).toEqual({ anonymized: 0, failures: [] });
    // Finita ma non ancora trasformata in multa dal job di fine fascia: il job delle cancellazioni aspetta.
    ctx.setNow(rome('2026-11-02T11:30'));
    expect(await processPendingDeletions(ctx)).toEqual({ anonymized: 0, failures: [] });
    expect((await customerRow(t, customerId)).status).toBe('deletion_pending');
  });

  it('può ritirare la richiesta e tornare active', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    await withdrawAccountDeletion(ctx, customerActor(customerId));
    expect(await customerRow(t, customerId)).toMatchObject({ status: 'active', deletion_requested_at: null });
  });

  it('una prenotazione in corso già pagata non è debito e resta com\'è', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const running = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T09:30'), paymentState: 'paid' });
    expect(await requestAccountDeletion(makeCtx(t.appDb, NOW), customerActor(customerId))).toEqual({ status: 'anonymized' });
    expect(await bookingRow(t, running)).toMatchObject({ state: 'active', payment_state: 'paid', cancel_reason: null });
  });
});

describe('ritiro della richiesta e permessi', () => {
  it('il ritiro registra lo storico; da active o anonymized → INVALID_STATE', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });

    await withdrawAccountDeletion(ctx, customerActor(customerId));
    expect(await audit(t, 'customer.deletion_withdrawn')).toEqual([
      expect.objectContaining({ actor_id: customerId, entity_type: 'customer', entity_id: customerId }),
    ]);
    await expectDomainError(withdrawAccountDeletion(ctx, customerActor(customerId)), 'INVALID_STATE');

    const cleanId = await insertCustomer(t.ownerDb);
    await requestAccountDeletion(ctx, customerActor(cleanId));
    await expectDomainError(withdrawAccountDeletion(ctx, customerActor(cleanId)), 'INVALID_STATE');
  });

  it('una seconda richiesta (in attesa o già anonimizzato) → INVALID_STATE', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const indebted = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });
    await expectDomainError(requestAccountDeletion(ctx, customerActor(indebted)), 'INVALID_STATE');
    const clean = await insertCustomer(t.ownerDb);
    await requestAccountDeletion(ctx, customerActor(clean));
    await expectDomainError(requestAccountDeletion(ctx, customerActor(clean)), 'INVALID_STATE');
  });

  it('solo il cliente per sé: staff e sistema → FORBIDDEN', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    for (const actor of [reception, admin, { type: 'system' as const }]) {
      await expectDomainError(requestAccountDeletion(ctx, actor), 'FORBIDDEN');
      await expectDomainError(withdrawAccountDeletion(ctx, actor), 'FORBIDDEN');
    }
  });
});

describe('concorrenza', () => {
  it('due richieste simultanee: una anonimizza, l\'altra riceve INVALID_STATE, senza deadlock', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), courtName: 'Tennis 1' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-04T18:00'), courtName: 'Tennis 2', paymentState: 'paid' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00'), courtName: 'Calcio' });

    const results = await Promise.allSettled([
      requestAccountDeletion(ctx, customerActor(customerId)),
      requestAccountDeletion(ctx, customerActor(customerId)),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled').map((r) => r.value)).toEqual([{ status: 'anonymized' }]);
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ name: 'DomainError', code: 'INVALID_STATE' });
    expect(await audit(t, 'customer.anonymized')).toHaveLength(1);
  });

  it('una prenotazione su un altro campo arrivata prima del lock del cliente: il tentativo si ripete e la annulla', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), courtName: 'Tennis 1' });

    // Una prenotazione in corso tiene il lock del cliente: la cancellazione ha già letto i campi (solo Tennis 1) e aspetta.
    const trx = await t.ownerDb.startTransaction().execute();
    await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
    const pending = requestAccountDeletion(makeCtx(t.appDb, NOW), customerActor(customerId));
    await waitForLockWaiters(t.ownerDb);
    const { id: late } = await trx.insertInto('bookings').values({
      court_id: tennis2.id, customer_id: customerId, kind: 'standard',
      starts_at: rome('2026-11-04T18:00'), ends_at: rome('2026-11-04T19:00'), price_cents: 1800,
    }).returning('id').executeTakeFirstOrThrow();
    // Un'altra transazione tiene il campo Tennis 2: solo il nuovo tentativo, che lo blocca, deve aspettarla.
    const courtHolder = await t.ownerDb.startTransaction().execute();
    await courtHolder.selectFrom('courts').select('id').where('id', '=', tennis2.id).forNoKeyUpdate().execute();
    const { rows } = await sql<{ xid: string }>`SELECT pg_current_xact_id()::text AS xid`.execute(courtHolder);
    await trx.commit().execute();
    try {
      await waitForXidWaiter(t, rows[0]?.xid ?? '');
    } finally {
      await courtHolder.commit().execute();
    }

    expect(await pending).toEqual({ status: 'anonymized' });
    expect(await bookingRow(t, late)).toMatchObject({ state: 'cancelled', payment_state: 'none', cancel_reason: 'account_deleted' });
    expect(await audit(t, 'customer.anonymized')).toEqual([expect.objectContaining({ details: { cancelledBookings: 2, refundsDue: 0 } })]);
  });
});

describe('job delle cancellazioni in attesa', () => {
  it('un cliente che fallisce non ferma gli altri: la causa finisce in failures', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const poison = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });
    const normal = await insertCustomer(t.ownerDb, { status: 'deletion_pending' });
    // Veleno: il login anonimo è già occupato, quindi l'aggiornamento di users viola l'unicità.
    await t.ownerDb.insertInto('users').values({ role: 'reception', login: `deleted:${poison}`, password_hash: 'x' }).execute();

    const result = await processPendingDeletions(ctx);
    expect(result.anonymized).toBe(1);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.customerId).toBe(poison);
    expect(result.failures[0]?.error).toContain('users_login_key');
    expect((await customerRow(t, normal)).status).toBe('anonymized');
    // La transazione fallita non lascia nulla a metà.
    expect(await customerRow(t, poison)).toMatchObject({ status: 'deletion_pending', first_name: 'Mario' });
    expect(await outbox(t, 'account.deleted')).toEqual([expect.objectContaining({ user_id: normal })]);
  });

  it('pendingDeletionsJob ha un nome', () => {
    expect(pendingDeletionsJob.name).toBe('pending-deletions');
  });
});
