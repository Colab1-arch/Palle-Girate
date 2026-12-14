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
      'bookings.id', 'bookings.court_id', 'courts.name as court_name', 'bookings.kind', 'bookings.starts_at', 'bookings.ends_at',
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
    startsAt: r.starts_at.toISOString(), endsAt: r.ends_at.toISOString(), state: r.state, paymentState: r.payment_state,
    priceCents: r.price_cents, customerId: r.customer_id, customerName: fullName(r.first_name, r.last_name),
    cardNumber: r.card_number, label: r.label,
  }));
}

/** Prenotazioni da incassare: fasce finite ancora dovute, multe, cancellazioni tardive non pagate. */
export async function listUnpaid(db: Kysely<Database>, now: Date): Promise<UnpaidEntry[]> {
  const rows = await baseQuery(db)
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

/** Dettaglio di una prenotazione con i suoi movimenti (anche annullati), per la scheda della reception. */
export async function getBookingWithPayments(db: Kysely<Database>, bookingId: string): Promise<{ booking: Booking; payments: PaymentEntry[] }> {
  const booking = await db.selectFrom('bookings').selectAll().where('id', '=', bookingId).executeTakeFirst();
  if (!booking) throw new DomainError('NOT_FOUND');
  const rows = await db.selectFrom('payments').selectAll().where('booking_id', '=', bookingId).orderBy('received_at').orderBy('id').execute();
  return {
    booking,
    payments: rows.map((p) => ({
      id: p.id, kind: p.kind, amountCents: p.amount_cents, receivedAt: p.received_at.toISOString(), receivedBy: p.received_by,
      note: p.note, voidedAt: p.voided_at?.toISOString() ?? null, voidReason: p.void_reason,
    })),
  };
}
