import { TIME_ZONE } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { BookingKind, BookingState, Database, PaymentState } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import type { Booking } from './repository.js';

export interface AgendaEntry {
  bookingId: string;
  courtId: string;
  courtName: string;
  kind: BookingKind;
  startsAt: string;
  endsAt: string;
  /** Fine prevista prima di «Libera il campo» (M5), se il campo è stato liberato. */
  originalEndsAt: string | null;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  customerId: string | null;
  customerName: string | null;
  cardNumber: string | null;
  label: string | null;
}

export interface UnpaidEntry {
  bookingId: string;
  courtName: string;
  startsAt: string;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  customerId: string | null;
  customerName: string | null;
  label: string | null;
  /** Ultimo avviso di pagamento dell'admin al cliente; null senza avviso o per le prenotazioni con etichetta. */
  remindedAt: string | null;
}

function baseQuery(db: Kysely<Database>) {
  return db
    .selectFrom('bookings')
    .innerJoin('courts', 'courts.id', 'bookings.court_id')
    .leftJoin('customers', 'customers.user_id', 'bookings.customer_id')
    .leftJoin('cards', (join) => join.onRef('cards.customer_id', '=', 'bookings.customer_id').on('cards.status', 'in', ['pending', 'active', 'blocked']))
    .select([
      'bookings.id', 'bookings.court_id', 'courts.name as court_name', 'bookings.kind', 'bookings.starts_at', 'bookings.ends_at', 'bookings.original_ends_at',
      'bookings.state', 'bookings.payment_state', 'bookings.price_cents', 'bookings.customer_id', 'bookings.label',
      'customers.first_name', 'customers.last_name', 'customers.payment_reminder_at', 'cards.number as card_number',
    ]);
}

const fullName = (first: string | null, last: string | null) => (first !== null && last !== null ? `${first} ${last}` : null);

/** Agenda di un giorno locale di Roma: prenotazioni attive e cancellazioni tardive (ancora da incassare). */
export async function listAgenda(db: Kysely<Database>, date: string): Promise<AgendaEntry[]> {
  const day = DateTime.fromISO(date, { zone: TIME_ZONE });
  if (!day.isValid) throw new DomainError('INVALID_INPUT', 'Data non valida');
  const rows = await baseQuery(db)
    .where('bookings.starts_at', '>=', day.startOf('day').toJSDate())
    .where('bookings.starts_at', '<', day.plus({ days: 1 }).startOf('day').toJSDate())
    .where('bookings.state', 'in', ['active', 'late_cancelled'])
    .orderBy('bookings.starts_at')
    .orderBy('courts.sort_order')
    .execute();
  return rows.map((r) => ({
    bookingId: r.id, courtId: r.court_id, courtName: r.court_name, kind: r.kind,
    startsAt: r.starts_at.toISOString(), endsAt: r.ends_at.toISOString(), originalEndsAt: r.original_ends_at?.toISOString() ?? null,
    state: r.state, paymentState: r.payment_state,
    priceCents: r.price_cents, customerId: r.customer_id, customerName: fullName(r.first_name, r.last_name),
    cardNumber: r.card_number, label: r.label,
  }));
}

/**
 * Prenotazioni da incassare: fasce finite ancora dovute, multe, cancellazioni tardive non pagate. Una fascia a 0 €
 * (prenotazione con etichetta portata a zero dall'admin) non c'è niente da incassare e non compare.
 */
export async function listUnpaid(db: Kysely<Database>, now: Date): Promise<UnpaidEntry[]> {
  const rows = await baseQuery(db)
    .where('bookings.price_cents', '>', 0)
    .where((eb) => eb.or([
      eb('bookings.payment_state', '=', 'unpaid_strike'),
      eb.and([eb('bookings.state', '=', 'late_cancelled'), eb('bookings.payment_state', '=', 'due')]),
      eb.and([eb('bookings.state', '=', 'active'), eb('bookings.payment_state', '=', 'due'), eb('bookings.ends_at', '<=', now)]),
    ]))
    .orderBy('bookings.starts_at')
    .limit(500)
    .execute();
  return rows.map((r) => ({
    bookingId: r.id, courtName: r.court_name, startsAt: r.starts_at.toISOString(), state: r.state, paymentState: r.payment_state,
    priceCents: r.price_cents, customerId: r.customer_id, customerName: fullName(r.first_name, r.last_name), label: r.label,
    remindedAt: r.payment_reminder_at?.toISOString() ?? null,
  }));
}

export interface PaymentEntry {
  id: string;
  kind: 'payment' | 'refund';
  amountCents: number;
  receivedAt: string;
  receivedBy: string;
  note: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

/** Spostamento straordinario dell'admin, con la posizione di prima e quella nuova. */
export interface MoveEntry {
  fromCourtName: string;
  fromStartsAt: string;
  toCourtName: string;
  toStartsAt: string;
  reason: string;
  movedAt: string;
}

/** Cambio di prezzo dell'admin su una prenotazione con etichetta. */
export interface PriceChangeEntry {
  oldPriceCents: number;
  newPriceCents: number;
  note: string;
  changedAt: string;
}

/**
 * Dettaglio di una prenotazione con i suoi movimenti di cassa (anche annullati), gli spostamenti straordinari e i cambi di prezzo,
 * in ordine cronologico, per la scheda della reception.
 */
export async function getBookingWithPayments(
  db: Kysely<Database>,
  bookingId: string,
): Promise<{ booking: Booking; payments: PaymentEntry[]; moves: MoveEntry[]; priceChanges: PriceChangeEntry[] }> {
  const booking = await db.selectFrom('bookings').selectAll().where('id', '=', bookingId).executeTakeFirst();
  if (!booking) throw new DomainError('NOT_FOUND');
  const rows = await db.selectFrom('payments').selectAll().where('booking_id', '=', bookingId).orderBy('received_at').orderBy('id').execute();
  const moves = await db
    .selectFrom('booking_moves')
    .innerJoin('courts as from_court', 'from_court.id', 'booking_moves.from_court_id')
    .innerJoin('courts as to_court', 'to_court.id', 'booking_moves.to_court_id')
    .select([
      'from_court.name as from_court_name', 'booking_moves.from_starts_at', 'to_court.name as to_court_name', 'booking_moves.to_starts_at',
      'booking_moves.reason', 'booking_moves.moved_at',
    ])
    .where('booking_moves.booking_id', '=', bookingId)
    .orderBy('booking_moves.moved_at')
    .orderBy('booking_moves.id')
    .execute();
  const priceChanges = await db
    .selectFrom('booking_price_changes')
    .select(['old_price_cents', 'new_price_cents', 'note', 'changed_at'])
    .where('booking_id', '=', bookingId)
    .orderBy('changed_at')
    .orderBy('id')
    .execute();
  return {
    booking,
    payments: rows.map((p) => ({
      id: p.id, kind: p.kind, amountCents: p.amount_cents, receivedAt: p.received_at.toISOString(), receivedBy: p.received_by,
      note: p.note, voidedAt: p.voided_at?.toISOString() ?? null, voidReason: p.void_reason,
    })),
    moves: moves.map((m) => ({
      fromCourtName: m.from_court_name, fromStartsAt: m.from_starts_at.toISOString(),
      toCourtName: m.to_court_name, toStartsAt: m.to_starts_at.toISOString(),
      reason: m.reason, movedAt: m.moved_at.toISOString(),
    })),
    priceChanges: priceChanges.map((c) => ({
      oldPriceCents: c.old_price_cents, newPriceCents: c.new_price_cents, note: c.note, changedAt: c.changed_at.toISOString(),
    })),
  };
}
