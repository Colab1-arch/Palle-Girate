import { cardExpiresSoon, isCardExpired, localDateOf, type CancellationKind } from '@palle/shared';
import { sql, type Kysely } from 'kysely';
import type { BookingKind, BookingState, CardStatus, CustomerStatus, Database, Locale, PaymentState } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import type { FieldCipher } from '../../security/field-cipher.js';
import { deletionDebtCents } from '../account-deletion/service.js';
import { cancellationKindFor } from '../bookings/cancellation-kind.js';
import { getSettings } from '../courts/settings.js';
import { getOpenDebt, type OpenDebt } from '../payments/service.js';
import { checkEligibility, type Eligibility } from './eligibility.js';
import { findCurrentCard } from './repository.js';
import { PHONE_CONTEXT } from './service.js';

export interface CustomerOverview {
  customerId: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  email: string | null;
  phone: string | null;
  locale: Locale;
  status: CustomerStatus;
  card: {
    id: string;
    number: string;
    status: CardStatus;
    blockReason: 'lost' | 'other' | null;
    validFrom: string | null;
    validUntil: string | null;
    expired: boolean;
    expiresSoon: boolean;
  } | null;
  activeStrikes: Array<{ id: string; kind: 'automatic' | 'manual'; reason: string | null; bookingId: string | null; createdAt: string }>;
  eligibility: Eligibility;
  openDebt: OpenDebt;
  /** Avviso dell'admin: solo se c'è la data e il debito aperto è maggiore di zero. */
  paymentReminder: {
    remindedAt: string;
    totalCents: number;
    bookings: Array<{ id: string; courtName: string; startsAt: string; priceCents: number }>;
  } | null;
  /** Solo con status deletion_pending: l'importo che blocca la cancellazione (debito aperto più prenotazioni già iniziate e non pagate). */
  deletionDebtCents: number | null;
}

export interface CustomerBookingView {
  id: string;
  courtId: string;
  courtName: string;
  kind: BookingKind;
  startsAt: string;
  endsAt: string;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  cancellation: CancellationKind;
  /** Perché è stata cancellata (es. 'strike_blocked'); null se non lo è. */
  cancelReason: string | null;
  /** Motivo della cancellazione straordinaria dell'admin; null se non c'è. */
  adminNote: string | null;
  /** Ultimo spostamento straordinario dell'admin, con la posizione di prima; null se non è mai stata spostata. */
  adminMove: { reason: string; fromCourtName: string; fromStartsAt: string } | null;
}

export async function getCustomerOverview(db: Kysely<Database>, cipher: FieldCipher, customerId: string, now: Date): Promise<CustomerOverview> {
  const c = await db
    .selectFrom('customers')
    .innerJoin('users', 'users.id', 'customers.user_id')
    .select(['customers.user_id', 'customers.first_name', 'customers.last_name', 'customers.birth_date', 'customers.email', 'customers.phone_enc', 'customers.status', 'customers.payment_reminder_at', 'users.locale'])
    .where('customers.user_id', '=', customerId)
    .executeTakeFirst();
  if (!c) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
  const card = await findCurrentCard(db, customerId);
  const strikes = await db
    .selectFrom('strikes')
    .select(['id', 'kind', 'reason', 'booking_id', 'created_at'])
    .where('customer_id', '=', customerId)
    .where('cleared_at', 'is', null)
    .orderBy('created_at')
    .execute();
  const { rules } = await getSettings(db);
  const openDebt = await getOpenDebt(db, customerId);
  const paymentReminder = c.payment_reminder_at && openDebt.totalCents > 0
    ? {
        remindedAt: c.payment_reminder_at.toISOString(),
        totalCents: openDebt.totalCents,
        bookings: (await db
          .selectFrom('bookings')
          .innerJoin('courts', 'courts.id', 'bookings.court_id')
          .select(['bookings.id', 'courts.name as court_name', 'bookings.starts_at', 'bookings.price_cents'])
          .where('bookings.id', 'in', openDebt.bookingIds)
          .orderBy('bookings.starts_at')
          .execute()).map((b) => ({ id: b.id, courtName: b.court_name, startsAt: b.starts_at.toISOString(), priceCents: b.price_cents })),
      }
    : null;
  const today = localDateOf(now);
  return {
    customerId: c.user_id,
    firstName: c.first_name,
    lastName: c.last_name,
    birthDate: c.birth_date,
    email: c.email,
    phone: c.phone_enc ? cipher.decrypt(c.phone_enc, PHONE_CONTEXT) : null,
    locale: c.locale,
    status: c.status,
    card: card
      ? {
          id: card.id,
          number: card.number,
          status: card.status,
          blockReason: card.block_reason,
          validFrom: card.valid_from,
          validUntil: card.valid_until,
          expired: card.valid_until !== null && isCardExpired(card.valid_until, today),
          expiresSoon: card.valid_until !== null && cardExpiresSoon(card.valid_until, today),
        }
      : null,
    activeStrikes: strikes.map((s) => ({ id: s.id, kind: s.kind, reason: s.reason, bookingId: s.booking_id, createdAt: s.created_at.toISOString() })),
    eligibility: await checkEligibility(db, customerId, rules, now),
    openDebt,
    paymentReminder,
    deletionDebtCents: c.status === 'deletion_pending' ? await deletionDebtCents(db, customerId, now) : null,
  };
}

export async function listCustomerBookings(
  db: Kysely<Database>,
  customerId: string,
  now: Date,
  scope: 'upcoming' | 'past',
  limit = 50,
): Promise<CustomerBookingView[]> {
  const { rules } = await getSettings(db);
  const base = db
    .selectFrom('bookings')
    .innerJoin('courts', 'courts.id', 'bookings.court_id')
    .select([
      'bookings.id', 'bookings.court_id', 'courts.name as court_name', 'bookings.kind', 'bookings.starts_at', 'bookings.ends_at',
      'bookings.state', 'bookings.payment_state', 'bookings.price_cents', 'bookings.cancel_reason', 'bookings.cancel_note',
    ])
    .where('bookings.customer_id', '=', customerId);
  const rows = scope === 'upcoming'
    ? await base.where('bookings.ends_at', '>', now).orderBy('bookings.starts_at', 'asc').limit(limit).execute()
    : await base.where('bookings.ends_at', '<=', now).orderBy('bookings.starts_at', 'desc').limit(limit).execute();
  const moves = rows.length === 0
    ? []
    : await db
        .selectFrom('booking_moves')
        .innerJoin('courts', 'courts.id', 'booking_moves.from_court_id')
        .select(['booking_moves.booking_id', 'booking_moves.reason', 'courts.name as from_court_name', 'booking_moves.from_starts_at'])
        .where('booking_moves.booking_id', 'in', rows.map((b) => b.id))
        .orderBy('booking_moves.moved_at')
        .orderBy('booking_moves.id')
        .execute();
  // In ordine cronologico: per ogni prenotazione resta l'ultimo spostamento.
  const lastMove = new Map(moves.map((m) => [m.booking_id, m]));
  return rows.map((b) => {
    const move = lastMove.get(b.id);
    return {
      id: b.id,
      courtId: b.court_id,
      courtName: b.court_name,
      kind: b.kind,
      startsAt: b.starts_at.toISOString(),
      endsAt: b.ends_at.toISOString(),
      state: b.state,
      paymentState: b.payment_state,
      priceCents: b.price_cents,
      cancellation: b.state === 'active' ? cancellationKindFor({ ...b, customer_id: customerId }, move !== undefined, now, rules) : 'not_allowed',
      cancelReason: b.cancel_reason,
      adminNote: b.cancel_note,
      adminMove: move ? { reason: move.reason, fromCourtName: move.from_court_name, fromStartsAt: move.from_starts_at.toISOString() } : null,
    };
  });
}

export interface CustomerSearchHit {
  customerId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  cardNumber: string | null;
  cardStatus: CardStatus | null;
  status: CustomerStatus;
}

const CARD_QUERY_RE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** Ricerca per numero tessera esatto, oppure per prefisso di cognome, nome o email (i caratteri jolly sono neutralizzati). */
export async function searchCustomers(db: Kysely<Database>, q: string): Promise<CustomerSearchHit[]> {
  const query = q.trim();
  const base = db
    .selectFrom('customers')
    .leftJoin('cards', (join) => join.onRef('cards.customer_id', '=', 'customers.user_id').on('cards.status', 'in', ['pending', 'active', 'blocked']))
    .select([
      'customers.user_id', 'customers.first_name', 'customers.last_name', 'customers.email', 'customers.status',
      'cards.number', 'cards.status as card_status',
    ])
    .where('customers.status', '!=', 'anonymized');
  const upper = query.toUpperCase();
  const prefix = `${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = CARD_QUERY_RE.test(upper)
    ? await base.where('cards.number', '=', upper).limit(20).execute()
    : await base
        .where((eb) => eb.or([
          eb('customers.last_name', 'ilike', prefix),
          eb('customers.first_name', 'ilike', prefix),
          eb(sql<string>`customers.email::text`, 'ilike', prefix),
        ]))
        .orderBy('customers.last_name')
        .limit(20)
        .execute();
  return rows.map((r) => ({
    customerId: r.user_id, firstName: r.first_name, lastName: r.last_name, email: r.email,
    cardNumber: r.number, cardStatus: r.card_status, status: r.status,
  }));
}

export async function findCustomerByCardNumber(db: Kysely<Database>, number: string): Promise<{ customerId: string; cardStatus: CardStatus } | null> {
  const row = await db.selectFrom('cards').select(['customer_id', 'status']).where('number', '=', number.toUpperCase()).executeTakeFirst();
  return row ? { customerId: row.customer_id, cardStatus: row.status } : null;
}
