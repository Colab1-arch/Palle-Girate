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

export interface Database {
  users: UsersTable;
  customers: CustomersTable;
  cards: CardsTable;
  courts: CourtsTable;
  court_prices: CourtPricesTable;
  settings: SettingsTable;
  audit_log: AuditLogTable;
  notification_outbox: NotificationOutboxTable;
}
