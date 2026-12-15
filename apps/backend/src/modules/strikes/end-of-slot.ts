import { sql } from 'kysely';
import { writeAudit } from '../../domain/audit.js';
import { SYSTEM_ACTOR, type ServiceContext } from '../../domain/context.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockBooking } from '../bookings/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { afterStrikeAdded } from './service.js';

const BATCH_SIZE = 200;
const MAX_ROUNDS = 50;

export interface EndOfSlotResult {
  strikesAssigned: number;
  unpaidSpecialAlerts: number;
  /** Prenotazioni la cui elaborazione è fallita: non bloccano le altre e restano "due" per il prossimo giro. */
  failedBookingIds: string[];
  /** Come failedBookingIds, con la causa (solo il messaggio dell'errore, senza dati personali). */
  failures: { bookingId: string; error: string }[];
}

/** Ricontrolla tutto sotto lock: se nel frattempo è arrivato un pagamento, non fa nulla. */
async function strikeIfStillUnpaid(ctx: ServiceContext, bookingId: string, customerId: string, now: Date): Promise<boolean> {
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const b = await lockBooking(trx, bookingId);
    const stillDue = b !== undefined && b.payment_state === 'due' && b.price_cents > 0 &&
      (b.state === 'active' || b.state === 'late_cancelled') && b.ends_at.getTime() <= now.getTime();
    if (!stillDue) return false;
    await trx.updateTable('bookings').set({ payment_state: 'unpaid_strike' }).where('id', '=', bookingId).execute();
    const { id: strikeId } = await trx
      .insertInto('strikes')
      .values({ customer_id: customerId, booking_id: bookingId, kind: 'automatic', created_at: now })
      .returning('id')
      .executeTakeFirstOrThrow();
    await afterStrikeAdded(trx, SYSTEM_ACTOR, customerId, strikeId, bookingId, now);
    await enqueueNotification(trx, {
      channel: 'staff', template: TEMPLATES.staffBookingUnpaid, params: { bookingId }, dedupeKey: `unpaid:${bookingId}:${strikeId}`, scheduledFor: now,
    });
    await writeAudit(trx, SYSTEM_ACTOR, now, { action: 'strike.automatic', entityType: 'booking', entityId: bookingId, details: { strikeId } });
    return true;
  });
}

async function alertUnpaidSpecials(ctx: ServiceContext, now: Date): Promise<number> {
  const rows = await ctx.db
    .selectFrom('bookings')
    .select('id')
    .where('ends_at', '<=', now)
    .where('payment_state', '=', 'due')
    .where('price_cents', '>', 0)
    .where('state', 'in', ['active', 'late_cancelled'])
    .where('customer_id', 'is', null)
    .where(sql<boolean>`NOT EXISTS (
      SELECT 1 FROM notification_outbox o WHERE o.dedupe_key = 'unpaid_special:' || bookings.id::text
    )`)
    .limit(500)
    .execute();
  for (const row of rows) {
    await enqueueNotification(ctx.db, {
      channel: 'staff', template: TEMPLATES.staffSpecialUnpaid, params: { bookingId: row.id },
      dedupeKey: `unpaid_special:${row.id}`, scheduledFor: now,
    });
  }
  return rows.length;
}

/** Job di fine fascia (spec §6.6): idempotente e recupera gli arretrati dopo un fermo. */
export async function processEndedSlots(ctx: ServiceContext): Promise<EndOfSlotResult> {
  const now = ctx.now();
  let strikesAssigned = 0;
  const failedBookingIds: string[] = [];
  const failures: { bookingId: string; error: string }[] = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let query = ctx.db
      .selectFrom('bookings')
      .select(['id', 'customer_id'])
      .where('ends_at', '<=', now)
      .where('payment_state', '=', 'due')
      .where('price_cents', '>', 0)
      .where('state', 'in', ['active', 'late_cancelled'])
      .where('customer_id', 'is not', null);
    // Le prenotazioni già fallite in questa esecuzione restano "due": le escludo, altrimenti il ciclo le ripescherebbe.
    if (failedBookingIds.length > 0) query = query.where('id', 'not in', failedBookingIds);
    const candidates = await query.orderBy('ends_at').orderBy('id').limit(BATCH_SIZE).execute();
    for (const c of candidates) {
      if (!c.customer_id) continue;
      try {
        if (await strikeIfStillUnpaid(ctx, c.id, c.customer_id, now)) strikesAssigned++;
      } catch (error) {
        // Una prenotazione "avvelenata" non deve fermare le altre; la causa è in failures (il job la registra).
        failedBookingIds.push(c.id);
        failures.push({ bookingId: c.id, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (candidates.length < BATCH_SIZE) break;
  }
  return { strikesAssigned, unpaidSpecialAlerts: await alertUnpaidSpecials(ctx, now), failedBookingIds, failures };
}
