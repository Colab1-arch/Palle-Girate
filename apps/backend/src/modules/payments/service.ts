import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff, type StaffActor } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockBooking, type Booking } from '../bookings/repository.js';
import { lockCourtForBooking } from '../courts/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';

export interface OpenDebt {
  fineCents: number;
  lateCancellationCents: number;
  totalCents: number;
  bookingIds: string[];
}

const PAYABLE_STATES = new Set(['active', 'late_cancelled']);
const PAYABLE_PAYMENT_STATES = new Set(['due', 'unpaid_strike']);

async function payBooking(trx: Kysely<Database>, actor: StaffActor, booking: Booking, now: Date, note: string | null) {
  if (!PAYABLE_STATES.has(booking.state) || !PAYABLE_PAYMENT_STATES.has(booking.payment_state)) {
    throw new DomainError('PAYMENT_NOT_DUE');
  }
  const { id } = await trx
    .insertInto('payments')
    .values({ booking_id: booking.id, kind: 'payment', amount_cents: booking.price_cents, received_by: actor.id, received_at: now, note })
    .returning('id')
    .executeTakeFirstOrThrow();
  await trx.updateTable('bookings').set({ payment_state: 'paid' }).where('id', '=', booking.id).execute();
  const wasFine = booking.payment_state === 'unpaid_strike';
  await writeAudit(trx, actor, now, {
    action: 'payment.registered', entityType: 'booking', entityId: booking.id,
    details: { paymentId: id, amountCents: booking.price_cents, wasFine },
  });
  return { paymentId: id, wasFine };
}

/** D6/D18: se non restano multe, azzera TUTTI gli strike attivi (anche manuali). */
async function clearStrikesIfNoFines(
  trx: Kysely<Database>,
  actor: StaffActor,
  customerId: string,
  now: Date,
  paymentId: string,
): Promise<number> {
  const remaining = await trx
    .selectFrom('bookings')
    .select('id')
    .where('customer_id', '=', customerId)
    .where('payment_state', '=', 'unpaid_strike')
    .limit(1)
    .executeTakeFirst();
  if (remaining) return 0;
  const cleared = await trx
    .updateTable('strikes')
    .set({ cleared_at: now, cleared_by: actor.id, clear_reason: 'payment', cleared_by_payment_id: paymentId })
    .where('customer_id', '=', customerId)
    .where('cleared_at', 'is', null)
    .returning('id')
    .execute();
  if (cleared.length > 0) {
    await writeAudit(trx, actor, now, {
      action: 'strikes.cleared_by_payment', entityType: 'customer', entityId: customerId, details: { count: cleared.length, paymentId, strikeIds: cleared.map((s) => s.id) },
    });
  }
  return cleared.length;
}

export async function registerPayment(
  ctx: ServiceContext,
  actor: Actor,
  input: { bookingId: string; note?: string | null },
): Promise<{ paymentId: string; strikesCleared: number }> {
  requireStaff(actor);
  const now = ctx.now();
  const note = input.note?.trim() ?? '';
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select(['customer_id', 'court_id']).where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    // Ordine dei lock: campo, cliente, pagamento, prenotazione (come nei percorsi di prenotazione). L'aggiornamento di
    // payment_state non è HOT (compare nei predicati degli indici parziali): il vincolo EXCLUDE viene rivalutato e
    // potrebbe andare in deadlock (40P01) con un inserimento sovrapposto sullo stesso campo, quindi si serializza per campo.
    await lockCourtForBooking(trx, head.court_id);
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, input.bookingId);
    if (!booking) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    const { paymentId, wasFine } = await payBooking(trx, actor, booking, now, note === '' ? null : note);
    const strikesCleared = head.customer_id && wasFine ? await clearStrikesIfNoFines(trx, actor, head.customer_id, now, paymentId) : 0;
    return { paymentId, strikesCleared };
  });
}

export async function settleAllDebts(
  ctx: ServiceContext,
  actor: Actor,
  customerId: string,
): Promise<{ paymentIds: string[]; totalCents: number; strikesCleared: number }> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    // Nessun lock del campo: tocca solo multe e cancellazioni tardive, mai prenotazioni future attive (niente rivalutazione EXCLUDE).
    await lockCustomerOrFail(trx, customerId);
    const debts = await trx
      .selectFrom('bookings')
      .selectAll()
      .where('customer_id', '=', customerId)
      .where((eb) =>
        eb.or([
          eb('payment_state', '=', 'unpaid_strike'),
          eb.and([eb('state', '=', 'late_cancelled'), eb('payment_state', '=', 'due')]),
        ]),
      )
      .orderBy('starts_at')
      .forUpdate()
      .execute();
    const paymentIds: string[] = [];
    let totalCents = 0;
    let lastFinePaymentId: string | null = null;
    for (const booking of debts) {
      const { paymentId, wasFine } = await payBooking(trx, actor, booking, now, 'Saldo complessivo');
      paymentIds.push(paymentId);
      totalCents += booking.price_cents;
      if (wasFine) lastFinePaymentId = paymentId;
    }
    const strikesCleared = lastFinePaymentId ? await clearStrikesIfNoFines(trx, actor, customerId, now, lastFinePaymentId) : 0;
    return { paymentIds, totalCents, strikesCleared };
  });
}

export async function getOpenDebt(db: Kysely<Database>, customerId: string): Promise<OpenDebt> {
  const rows = await db
    .selectFrom('bookings')
    .select(['id', 'price_cents', 'payment_state'])
    .where('customer_id', '=', customerId)
    .where((eb) =>
      eb.or([
        eb('payment_state', '=', 'unpaid_strike'),
        eb.and([eb('state', '=', 'late_cancelled'), eb('payment_state', '=', 'due')]),
      ]),
    )
    .orderBy('starts_at')
    .execute();
  const fineCents = rows.filter((r) => r.payment_state === 'unpaid_strike').reduce((s, r) => s + r.price_cents, 0);
  const lateCancellationCents = rows.filter((r) => r.payment_state === 'due').reduce((s, r) => s + r.price_cents, 0);
  return { fineCents, lateCancellationCents, totalCents: fineCents + lateCancellationCents, bookingIds: rows.map((r) => r.id) };
}

export async function voidPayment(ctx: ServiceContext, actor: Actor, input: { paymentId: string; reason: string }): Promise<void> {
  requireAdmin(actor);
  const reason = input.reason.trim();
  if (reason.length === 0) throw new DomainError('INVALID_INPUT', 'Motivazione obbligatoria');
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const payment = await trx.selectFrom('payments').selectAll().where('id', '=', input.paymentId).executeTakeFirst();
    if (!payment) throw new DomainError('NOT_FOUND', 'Pagamento inesistente');
    const head = await trx.selectFrom('bookings').select(['customer_id', 'court_id']).where('id', '=', payment.booking_id).executeTakeFirstOrThrow();
    // Lock del campo per primo, come in registerPayment: stessa ragione (aggiornamento non HOT, rischio 40P01 sull'EXCLUDE).
    await lockCourtForBooking(trx, head.court_id);
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const locked = await trx.selectFrom('payments').selectAll().where('id', '=', input.paymentId).forUpdate().executeTakeFirstOrThrow();
    const booking = await lockBooking(trx, payment.booking_id);
    if (!booking || locked.kind !== 'payment' || locked.voided_at !== null || booking.payment_state !== 'paid') {
      throw new DomainError('INVALID_STATE', 'Il pagamento non può essere annullato');
    }
    await trx.updateTable('payments').set({ voided_at: now, voided_by: actor.id, void_reason: reason }).where('id', '=', locked.id).execute();
    // D18: ripristina gli strike che questo pagamento aveva azzerato; va fatto PRIMA di calcolare lo stato della
    // prenotazione, che dipende dallo strike automatico di nuovo attivo.
    const restored = await trx
      .updateTable('strikes')
      .set({ cleared_at: null, cleared_by: null, clear_reason: null, clear_note: null, cleared_by_payment_id: null })
      .where('cleared_by_payment_id', '=', locked.id)
      .where('clear_reason', '=', 'payment')
      .where('cleared_at', 'is not', null)
      .returning('id')
      .execute();
    // Se la prenotazione ha ancora uno strike automatico attivo era una multa non ancora azzerata: torna in multa
    // (altrimenti D18 e il debito aperto la ignorerebbero e il job di fine fascia ne creerebbe un secondo strike).
    // Altrimenti torna "dovuta"; se la fascia è già finita, il job di fine fascia applicherà la regola dello strike.
    let paymentState: 'none' | 'unpaid_strike' | 'due' = 'due';
    if (booking.state === 'closure_cancelled') {
      paymentState = 'none';
    } else {
      const activeStrike = await trx
        .selectFrom('strikes')
        .select('id')
        .where('booking_id', '=', booking.id)
        .where('kind', '=', 'automatic')
        .where('cleared_at', 'is', null)
        .limit(1)
        .executeTakeFirst();
      if (activeStrike) paymentState = 'unpaid_strike';
    }
    await trx.updateTable('bookings').set({ payment_state: paymentState }).where('id', '=', booking.id).execute();
    await writeAudit(trx, actor, now, {
      action: 'payment.voided', entityType: 'booking', entityId: booking.id, reason,
      details: { paymentId: locked.id, restoredStrikeIds: restored.map((r) => r.id) },
    });
  });
}

/** Registra la restituzione in contanti; lo stato della prenotazione lo aggiorna il chiamante. */
export async function recordRefund(trx: Kysely<Database>, actor: StaffActor, booking: Booking, now: Date, note: string): Promise<string> {
  const { id } = await trx
    .insertInto('payments')
    .values({ booking_id: booking.id, kind: 'refund', amount_cents: booking.price_cents, received_by: actor.id, received_at: now, note })
    .returning('id')
    .executeTakeFirstOrThrow();
  await writeAudit(trx, actor, now, {
    action: 'payment.refunded', entityType: 'booking', entityId: booking.id, details: { refundId: id, amountCents: booking.price_cents },
  });
  return id;
}
