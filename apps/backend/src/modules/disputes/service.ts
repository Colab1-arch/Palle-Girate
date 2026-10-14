import {
  DISPUTE_MESSAGE_MAX_LENGTH, DISPUTE_NOTE_MAX_LENGTH, type CustomerDisputeDto, type DisputeLinkKind, type StaffDisputeDto,
} from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database, DisputeStatus, DisputeType } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { isStaff, requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext, Trx } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { clearStrikeInTrx, waiveBookingDebtInTrx } from '../strikes/service.js';

export type { DisputeStatus, DisputeType };

/** Richieste aperte per cliente: oltre, il cliente aspetta una risposta prima di inviarne altre. */
const MAX_OPEN_REQUESTS = 5;
/** Righe massime dell'elenco dello staff. */
const STAFF_LIST_LIMIT = 200;

type DisputeOutcome = 'accepted' | 'rejected' | 'closed';

function requiredText(value: string, field: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) throw new DomainError('INVALID_INPUT', `${field} obbligatorio (max ${String(max)} caratteri)`);
  return trimmed;
}

/** Il collegamento deve appartenere al cliente: altrimenti NOT_FOUND, senza rivelare se esiste. */
async function requireOwnLink(
  trx: Trx,
  customerId: string,
  link: { bookingId: string | null; paymentId: string | null; strikeId: string | null },
): Promise<DisputeLinkKind | null> {
  if (link.bookingId) {
    const row = await trx.selectFrom('bookings').select('id').where('id', '=', link.bookingId).where('customer_id', '=', customerId).executeTakeFirst();
    if (!row) throw new DomainError('NOT_FOUND');
    return 'booking';
  }
  if (link.paymentId) {
    const row = await trx
      .selectFrom('payments')
      .innerJoin('bookings', 'bookings.id', 'payments.booking_id')
      .select('payments.id')
      .where('payments.id', '=', link.paymentId)
      .where('bookings.customer_id', '=', customerId)
      .executeTakeFirst();
    if (!row) throw new DomainError('NOT_FOUND');
    return 'payment';
  }
  if (link.strikeId) {
    const row = await trx.selectFrom('strikes').select('id').where('id', '=', link.strikeId).where('customer_id', '=', customerId).executeTakeFirst();
    if (!row) throw new DomainError('NOT_FOUND');
    return 'strike';
  }
  return null;
}

export async function submitDispute(
  ctx: ServiceContext,
  actor: Actor,
  input: { type: DisputeType; message: string; bookingId?: string | null; paymentId?: string | null; strikeId?: string | null },
): Promise<{ disputeId: string }> {
  if (actor.type !== 'user' || actor.role !== 'customer') throw new DomainError('FORBIDDEN');
  const customerId = actor.id;
  const message = requiredText(input.message, 'Messaggio', DISPUTE_MESSAGE_MAX_LENGTH);
  const link = { bookingId: input.bookingId ?? null, paymentId: input.paymentId ?? null, strikeId: input.strikeId ?? null };
  if ([link.bookingId, link.paymentId, link.strikeId].filter((id) => id !== null).length > 1) {
    throw new DomainError('INVALID_INPUT', 'Al massimo un collegamento');
  }
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const customer = await trx.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirstOrThrow();
    if (customer.status === 'anonymized') throw new DomainError('INVALID_STATE', 'Account anonimizzato');
    const linkKind = await requireOwnLink(trx, customerId, link);
    const open = await trx
      .selectFrom('disputes')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('customer_id', '=', customerId)
      .where('status', '=', 'open')
      .executeTakeFirstOrThrow();
    if (Number(open.n) >= MAX_OPEN_REQUESTS) throw new DomainError('TOO_MANY_OPEN_REQUESTS');
    const { id } = await trx
      .insertInto('disputes')
      .values({
        customer_id: customerId, type: input.type, message, booking_id: link.bookingId, payment_id: link.paymentId, strike_id: link.strikeId,
        created_at: now,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await enqueueNotification(trx, {
      channel: 'staff', template: TEMPLATES.staffDisputeOpened, params: { disputeId: id, type: input.type }, scheduledFor: now,
    });
    // Nello storico solo ID e tipo: il testo del cliente non ci entra mai.
    await writeAudit(trx, actor, now, { action: 'dispute.opened', entityType: 'dispute', entityId: id, details: { type: input.type, linkKind } });
    return { disputeId: id };
  });
}

/** Righe di `disputes` con la prenotazione collegata (e il campo), come servono a entrambi gli elenchi. */
function disputeRows(db: Kysely<Database>) {
  return db
    .selectFrom('disputes')
    .innerJoin('customers', 'customers.user_id', 'disputes.customer_id')
    .leftJoin('bookings', 'bookings.id', 'disputes.booking_id')
    .leftJoin('courts', 'courts.id', 'bookings.court_id')
    .leftJoin('strikes', 'strikes.id', 'disputes.strike_id')
    .select([
      'disputes.id', 'disputes.type', 'disputes.status', 'disputes.message', 'disputes.created_at', 'disputes.resolved_at',
      'disputes.resolution_note', 'disputes.booking_id', 'disputes.payment_id', 'disputes.strike_id',
      'customers.user_id as customer_id', 'customers.first_name', 'customers.last_name',
      'bookings.starts_at as booking_starts_at', 'bookings.state as booking_state', 'bookings.payment_state as booking_payment_state',
      'courts.name as court_name', 'strikes.cleared_at as strike_cleared_at',
    ]);
}

type DisputeRow = Awaited<ReturnType<ReturnType<typeof disputeRows>['execute']>>[number];

function customerDto(r: DisputeRow): CustomerDisputeDto {
  return {
    id: r.id,
    type: r.type,
    status: r.status,
    message: r.message,
    createdAt: r.created_at.toISOString(),
    resolvedAt: r.resolved_at ? r.resolved_at.toISOString() : null,
    resolutionNote: r.resolution_note,
    booking: r.booking_id && r.booking_starts_at && r.court_name
      ? { id: r.booking_id, courtName: r.court_name, startsAt: r.booking_starts_at.toISOString() }
      : null,
  };
}

function staffDto(r: DisputeRow): StaffDisputeDto {
  const linkKind: DisputeLinkKind | null = r.booking_id ? 'booking' : r.payment_id ? 'payment' : r.strike_id ? 'strike' : null;
  const waivableBooking = r.booking_payment_state === 'unpaid_strike' || (r.booking_state === 'late_cancelled' && r.booking_payment_state === 'due');
  const waivable = linkKind === 'strike' ? r.strike_cleared_at === null : linkKind === 'booking' && waivableBooking;
  return { ...customerDto(r), customer: { id: r.customer_id, firstName: r.first_name, lastName: r.last_name }, linkKind, waivable };
}

export async function listMyDisputes(db: Kysely<Database>, customerId: string): Promise<CustomerDisputeDto[]> {
  const rows = await disputeRows(db)
    .where('disputes.customer_id', '=', customerId)
    .orderBy('disputes.created_at', 'desc')
    .orderBy('disputes.id', 'desc')
    .execute();
  return rows.map(customerDto);
}

/** `open`: dalla più vecchia (la coda da smaltire); `all`: dalla più recente. Al massimo 200 righe. */
export async function listDisputes(db: Kysely<Database>, filter: { status: 'open' | 'all' }): Promise<StaffDisputeDto[]> {
  const base = disputeRows(db).limit(STAFF_LIST_LIMIT);
  const rows = filter.status === 'open'
    ? await base.where('disputes.status', '=', 'open').orderBy('disputes.created_at', 'asc').orderBy('disputes.id', 'asc').execute()
    : await base.orderBy('disputes.created_at', 'desc').orderBy('disputes.id', 'desc').execute();
  return rows.map(staffDto);
}

/** Nota del condono quando il cliente è anonimizzato: niente testo libero dello staff. */
const ANONYMIZED_WAIVER_NOTE = 'Contestazione accolta';

export async function resolveDispute(
  ctx: ServiceContext,
  actor: Actor,
  input: { disputeId: string; outcome: DisputeOutcome; note: string; waive?: boolean },
): Promise<{ waived: 'booking' | 'strike' | null }> {
  if (!isStaff(actor)) throw new DomainError('FORBIDDEN');
  // Accogliere o respingere è una decisione dell'admin (§2.10); chiudere una richiesta di aiuto spetta anche alla reception.
  if (input.outcome !== 'closed') requireAdmin(actor);
  const note = requiredText(input.note, 'Nota', DISPUTE_NOTE_MAX_LENGTH);
  const waive = input.waive === true;
  if (waive && input.outcome !== 'accepted') throw new DomainError('INVALID_INPUT', 'Il condono è ammesso solo accogliendo');
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('disputes').select('customer_id').where('id', '=', input.disputeId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Richiesta inesistente');
    // Ordine dei lock: cliente, poi contestazione (e, per il condono, strike o prenotazione).
    await lockCustomerOrFail(trx, head.customer_id);
    const customer = await trx.selectFrom('customers').select('status').where('user_id', '=', head.customer_id).executeTakeFirstOrThrow();
    // Cliente anonimizzato: lo staff può ancora smaltire la coda, ma senza scrivere nuovi testi e senza notifiche
    // (i testi delle contestazioni restano NULL dopo l'anonimizzazione, §2.9).
    const anonymized = customer.status === 'anonymized';
    const dispute = await trx.selectFrom('disputes').selectAll().where('id', '=', input.disputeId).forUpdate().executeTakeFirstOrThrow();
    if (dispute.status !== 'open') throw new DomainError('INVALID_STATE', 'La richiesta è già stata chiusa');
    if ((input.outcome === 'closed') !== (dispute.type === 'support')) {
      throw new DomainError('INVALID_INPUT', 'Esito non valido per questo tipo di richiesta');
    }
    let waived: 'booking' | 'strike' | null = null;
    if (waive) {
      // Per un cliente anonimizzato la nota dello staff non entra in strikes.clear_note né nell'audit: nota fissa.
      const waiverNote = anonymized ? ANONYMIZED_WAIVER_NOTE : note;
      // Qualunque errore (debito già pagato, strike già azzerato, niente da condonare) annulla l'intera transazione.
      if (dispute.strike_id) {
        await clearStrikeInTrx(trx, actor, dispute.strike_id, waiverNote, now);
        waived = 'strike';
      } else if (dispute.booking_id) {
        await waiveBookingDebtInTrx(trx, actor, dispute.booking_id, waiverNote, now);
        waived = 'booking';
      } else {
        throw new DomainError('INVALID_STATE', 'Niente da condonare');
      }
    }
    await trx
      .updateTable('disputes')
      .set({ status: input.outcome, resolution_note: anonymized ? null : note, resolved_by: actor.id, resolved_at: now })
      .where('id', '=', dispute.id)
      .execute();
    if (!anonymized) {
      await enqueueNotification(trx, {
        channel: 'customer', userId: dispute.customer_id, template: TEMPLATES.disputeResolved,
        params: { disputeId: dispute.id, outcome: input.outcome }, dedupeKey: `dispute:${dispute.id}`, scheduledFor: now,
      });
    }
    await writeAudit(trx, actor, now, {
      action: 'dispute.resolved', entityType: 'dispute', entityId: dispute.id, details: { outcome: input.outcome, waived },
    });
    return { waived };
  });
}
