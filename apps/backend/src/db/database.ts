import type { Sport } from '@palle/shared';
import type { ColumnType, Generated } from 'kysely';

export type Locale = 'it' | 'en' | 'de' | 'fr';
export type UserRole = 'customer' | 'reception' | 'admin';
export type CustomerStatus = 'active' | 'deletion_pending' | 'anonymized';
export type CardStatus = 'pending' | 'active' | 'blocked' | 'replaced' | 'deactivated';

/** jsonb: letto come oggetto, scritto come stringa JSON (evita la conversione degli array di pg). */
export type JsonColumn = ColumnType<Record<string, unknown>, string | undefined, string>;

export interface UsersTable {
  id: Generated<string>;
  role: UserRole;
  login: string;
  password_hash: string;
  must_change_password: Generated<boolean>;
  status: Generated<'active' | 'disabled'>;
  locale: Generated<Locale>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CustomersTable {
  user_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  email: string | null;
  phone_enc: string | null;
  status: Generated<CustomerStatus>;
  deletion_requested_at: Date | null;
  anonymized_at: Date | null;
  privacy_read_at: Date | null;
  payment_reminder_at: Date | null;
  created_at: Generated<Date>;
}

export interface CardsTable {
  id: Generated<string>;
  customer_id: string;
  number: string;
  status: Generated<CardStatus>;
  block_reason: 'lost' | 'other' | null;
  block_note: string | null;
  activated_at: Date | null;
  activated_by: string | null;
  created_at: Generated<Date>;
  /** Primo e ultimo giorno di validità ('YYYY-MM-DD', ora di Roma). NULL solo per le tessere in attesa. */
  valid_from: string | null;
  valid_until: string | null;
}

export interface CourtsTable {
  id: Generated<string>;
  sport: Sport;
  name: string;
  slot_minutes: number;
  active: Generated<boolean>;
  sort_order: Generated<number>;
}

export interface CourtPricesTable {
  id: Generated<string>;
  court_id: string;
  price_cents: number;
  valid_from: Date;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SettingsTable {
  id: Generated<boolean>;
  open_time: Generated<string>;
  close_time: Generated<string>;
  cancellation_window_minutes: Generated<number>;
  booking_horizon_days: Generated<number>;
  max_active_bookings: Generated<number>;
  strike_block_threshold: Generated<number>;
  facility_info: JsonColumn;
  updated_by: string | null;
  updated_at: Generated<Date>;
}

export interface AuditLogTable {
  id: Generated<string>;
  at: Date;
  actor_type: 'user' | 'system' | 'cli';
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  details: JsonColumn;
}

export interface NotificationOutboxTable {
  id: Generated<string>;
  channel: 'customer' | 'staff';
  user_id: string | null;
  template: string;
  params: JsonColumn;
  dedupe_key: string | null;
  scheduled_for: Date;
  attempts: Generated<number>;
  last_error: string | null;
  sent_at: Date | null;
  failed_at: Date | null;
  created_at: Generated<Date>;
}

export type BookingState = 'active' | 'cancelled' | 'late_cancelled' | 'closure_cancelled';
export type PaymentState = 'due' | 'paid' | 'unpaid_strike' | 'waived' | 'none';
export type BookingKind = 'standard' | 'special';

export interface BookingSeriesTable {
  id: Generated<string>;
  court_id: string;
  customer_id: string | null;
  label: string | null;
  weekday: number;
  slot_start_local: string;
  slot_count: number;
  date_from: string;
  date_to: string;
  created_by: string;
  created_at: Generated<Date>;
}

export interface BookingsTable {
  id: Generated<string>;
  court_id: string;
  customer_id: string | null;
  label: string | null;
  kind: BookingKind;
  series_id: string | null;
  rescheduled_from: string | null;
  starts_at: Date;
  ends_at: Date;
  /** Fine prevista prima di «Libera il campo» (M5); null se il campo non è stato liberato. */
  original_ends_at: Generated<Date | null>;
  price_cents: number;
  price_note: string | null;
  state: Generated<BookingState>;
  payment_state: Generated<PaymentState>;
  created_by: string | null;
  created_at: Generated<Date>;
  cancelled_at: Date | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  /** Motivo della cancellazione straordinaria dell'admin (1–500 caratteri). */
  cancel_note: string | null;
  reminder_sent_at: Date | null;
}

/** Spostamenti straordinari dell'admin: la prenotazione cambia sul posto, qui resta la posizione di prima. */
export interface BookingMovesTable {
  id: Generated<string>;
  booking_id: string;
  from_court_id: string;
  from_starts_at: Date;
  from_ends_at: Date;
  to_court_id: string;
  to_starts_at: Date;
  to_ends_at: Date;
  reason: string;
  moved_by: string;
  moved_at: Generated<Date>;
}

/** Cambi di prezzo dell'admin su una prenotazione con etichetta non pagata. */
export interface BookingPriceChangesTable {
  id: Generated<string>;
  booking_id: string;
  old_price_cents: number;
  new_price_cents: number;
  note: string;
  changed_by: string;
  changed_at: Generated<Date>;
}

export interface CourtClosuresTable {
  id: Generated<string>;
  court_id: string;
  starts_at: Date;
  ends_at: Date;
  reason: string;
  created_by: string;
  created_at: Generated<Date>;
}

export interface PaymentsTable {
  id: Generated<string>;
  booking_id: string;
  kind: 'payment' | 'refund';
  amount_cents: number;
  received_by: string;
  received_at: Date;
  note: string | null;
  voided_at: Date | null;
  voided_by: string | null;
  void_reason: string | null;
}

export interface StrikesTable {
  id: Generated<string>;
  customer_id: string;
  booking_id: string | null;
  kind: 'automatic' | 'manual';
  reason: string | null;
  created_by: string | null;
  created_at: Generated<Date>;
  cleared_at: Date | null;
  cleared_by: string | null;
  clear_reason: 'payment' | 'admin_waiver' | null;
  clear_note: string | null;
  cleared_by_payment_id: string | null;
}

export interface SessionsTable {
  id: Generated<string>;
  token_hash: string;
  user_id: string;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  user_agent: string | null;
}

export type DisputeType = 'dispute' | 'support';
export type DisputeStatus = 'open' | 'accepted' | 'rejected' | 'closed';

export interface DisputesTable {
  id: Generated<string>;
  customer_id: string;
  type: DisputeType;
  booking_id: string | null;
  payment_id: string | null;
  strike_id: string | null;
  /** NULL solo dopo l'anonimizzazione dell'account. */
  message: string | null;
  status: Generated<DisputeStatus>;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  created_at: Date;
}

export interface Database {
  users: UsersTable;
  customers: CustomersTable;
  cards: CardsTable;
  courts: CourtsTable;
  court_prices: CourtPricesTable;
  settings: SettingsTable;
  audit_log: AuditLogTable;
  notification_outbox: NotificationOutboxTable;
  booking_series: BookingSeriesTable;
  bookings: BookingsTable;
  booking_moves: BookingMovesTable;
  booking_price_changes: BookingPriceChangesTable;
  court_closures: CourtClosuresTable;
  payments: PaymentsTable;
  strikes: StrikesTable;
  sessions: SessionsTable;
  disputes: DisputesTable;
}
