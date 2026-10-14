import { classifyCancellation, type CancellationKind } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { BookingKind, BookingState, CardStatus, CustomerStatus, Database, Locale, PaymentState } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import type { FieldCipher } from '../../security/field-cipher.js';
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
  card: { id: string; number: string; status: CardStatus; blockReason: 'lost' | 'other' | null } | null;
  activeStrikes: Array<{ id: string; kind: 'automatic' | 'manual'; reason: string | null; bookingId: string | null; createdAt: string }>;
  eligibility: Eligibility;
  openDebt: OpenDebt;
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
}

export async function getCustomerOverview(db: Kysely<Database>, cipher: FieldCipher, customerId: string): Promise<CustomerOverview> {
  const c = await db
    .selectFrom('customers')
    .innerJoin('users', 'users.id', 'customers.user_id')
    .select(['customers.user_id', 'customers.first_name', 'customers.last_name', 'customers.birth_date', 'customers.email', 'customers.phone_enc', 'customers.status', 'users.locale'])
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
  return {
    customerId: c.user_id,
    firstName: c.first_name,
    lastName: c.last_name,
    birthDate: c.birth_date,
    email: c.email,
    phone: c.phone_enc ? cipher.decrypt(c.phone_enc, PHONE_CONTEXT) : null,
    locale: c.locale,
    status: c.status,
    card: card ? { id: card.id, number: card.number, status: card.status, blockReason: card.block_reason } : null,
    activeStrikes: strikes.map((s) => ({ id: s.id, kind: s.kind, reason: s.reason, bookingId: s.booking_id, createdAt: s.created_at.toISOString() })),
    eligibility: await checkEligibility(db, customerId, rules),
    openDebt: await getOpenDebt(db, customerId),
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
      'bookings.state', 'bookings.payment_state', 'bookings.price_cents',
    ])
    .where('bookings.customer_id', '=', customerId);
  const rows = scope === 'upcoming'
    ? await base.where('bookings.ends_at', '>', now).orderBy('bookings.starts_at', 'asc').limit(limit).execute()
    : await base.where('bookings.ends_at', '<=', now).orderBy('bookings.starts_at', 'desc').limit(limit).execute();
  return rows.map((b) => ({
    id: b.id,
    courtId: b.court_id,
    courtName: b.court_name,
    kind: b.kind,
    startsAt: b.starts_at.toISOString(),
    endsAt: b.ends_at.toISOString(),
    state: b.state,
    paymentState: b.payment_state,
    priceCents: b.price_cents,
    cancellation: b.state === 'active' ? classifyCancellation(b.starts_at, now, rules) : 'not_allowed',
  }));
}
