import { TIME_ZONE } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import { expect } from 'vitest';
import type { BookingKind, BookingState, Database, PaymentState } from '../../src/db/database.js';
import type { StaffActor } from '../../src/domain/authz.js';
import type { Actor, ServiceContext, UserActor } from '../../src/domain/context.js';
import { createFieldCipher, parseKeyRing } from '../../src/security/field-cipher.js';

export type CourtName = 'Calcio' | 'Tennis 1' | 'Tennis 2' | 'Canestro' | 'Bocce';

/** Istante a partire da un orario locale di Roma, es. rome('2026-11-03T18:00'). */
export function rome(local: string): Date {
  const dt = DateTime.fromISO(local, { zone: TIME_ZONE });
  if (!dt.isValid) throw new Error(`Data locale non valida: ${local}`);
  return dt.toJSDate();
}

export async function courtByName(db: Kysely<Database>, name: CourtName) {
  return db.selectFrom('courts').selectAll().where('name', '=', name).executeTakeFirstOrThrow();
}

/** Crea un utente staff. Per 'admin' riusa l'unico admin se esiste già. */
export async function insertStaff(db: Kysely<Database>, role: 'reception' | 'admin'): Promise<StaffActor> {
  if (role === 'admin') {
    const existing = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
    if (existing) return { type: 'user', id: existing.id, role };
  }
  const { id } = await db
    .insertInto('users')
    .values({ role, login: `${role}-${crypto.randomUUID().slice(0, 8)}`, password_hash: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { type: 'user', id, role };
}

export async function expectPgError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
let customerSeq = 0;

function fixtureCardNumber(): string {
  let out = '';
  for (let i = 0; i < 10; i++) out += CROCKFORD.charAt(Math.floor(Math.random() * CROCKFORD.length));
  return out;
}

export interface CustomerFixtureOptions {
  cardStatus?: 'pending' | 'active' | 'blocked';
  status?: 'active' | 'deletion_pending';
  /** Informativa privacy già letta (predefinito: sì, così i test esistenti non cambiano). */
  privacyRead?: boolean;
  /** Ultimo giorno di validità della tessera attiva o bloccata (predefinito: '2099-12-31'). */
  cardValidUntil?: string;
}

/** Inserisce direttamente un cliente con tessera (di default attivo e prenotabile). */
export async function insertCustomer(db: Kysely<Database>, options: CustomerFixtureOptions = {}): Promise<string> {
  customerSeq += 1;
  const email = `cliente${customerSeq}.${crypto.randomUUID().slice(0, 8)}@example.test`;
  const { id } = await db
    .insertInto('users')
    .values({ role: 'customer', login: email, password_hash: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('customers')
    .values({
      user_id: id,
      first_name: 'Mario',
      last_name: `Rossi${customerSeq}`,
      birth_date: '1990-01-01',
      email,
      phone_enc: testCipher.encrypt('+390000000000', 'customers.phone_enc'),
      status: options.status ?? 'active',
      privacy_read_at: options.privacyRead === false ? null : new Date(),
    })
    .execute();
  const cardStatus = options.cardStatus ?? 'active';
  const valid = cardStatus !== 'pending';
  await db
    .insertInto('cards')
    .values({
      customer_id: id,
      number: fixtureCardNumber(),
      status: cardStatus,
      block_reason: cardStatus === 'blocked' ? 'lost' : null,
      valid_from: valid ? '2020-01-01' : null,
      valid_until: valid ? (options.cardValidUntil ?? '2099-12-31') : null,
    })
    .execute();
  return id;
}

export interface BookingRowOptions {
  startsAt: Date;
  courtName?: CourtName;
  customerId?: string | null;
  label?: string | null;
  kind?: BookingKind;
  minutes?: number;
  state?: BookingState;
  paymentState?: PaymentState;
  priceCents?: number;
}

/** Inserisce direttamente una prenotazione, senza le regole dei servizi (per preparare scenari). */
export async function insertBookingRow(db: Kysely<Database>, o: BookingRowOptions): Promise<string> {
  const court = await courtByName(db, o.courtName ?? 'Tennis 1');
  const customerId = o.customerId ?? null;
  const minutes = o.minutes ?? court.slot_minutes;
  const { id } = await db
    .insertInto('bookings')
    .values({
      court_id: court.id,
      customer_id: customerId,
      label: o.label ?? (customerId ? null : 'Evento di prova'),
      kind: o.kind ?? (customerId ? 'standard' : 'special'),
      starts_at: o.startsAt,
      ends_at: new Date(o.startsAt.getTime() + minutes * 60_000),
      price_cents: o.priceCents ?? 1800,
      state: o.state ?? 'active',
      payment_state: o.paymentState ?? 'due',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

export async function insertStrikeRow(
  db: Kysely<Database>,
  customerId: string,
  options: { bookingId?: string; cleared?: boolean } = {},
): Promise<string> {
  const { id } = await db
    .insertInto('strikes')
    .values({
      customer_id: customerId,
      booking_id: options.bookingId ?? null,
      kind: options.bookingId ? 'automatic' : 'manual',
      reason: options.bookingId ? null : 'Strike di prova',
      cleared_at: options.cleared ? new Date() : null,
      clear_reason: options.cleared ? 'admin_waiver' : null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

export const testCipher = createFieldCipher(parseKeyRing(`1:${Buffer.alloc(32, 7).toString('base64')}`), '1');

export interface TestContext extends ServiceContext {
  setNow(date: Date): void;
}

export function makeCtx(db: Kysely<Database>, now: Date): TestContext {
  let current = now;
  return {
    db,
    cipher: testCipher,
    now: () => current,
    setNow(date) {
      current = date;
    },
  };
}

export function customerActor(id: string): UserActor {
  return { type: 'user', id, role: 'customer' };
}

export async function expectDomainError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'DomainError', code });
}

export const VALID_PROFILE = {
  firstName: 'Giulia',
  lastName: 'Bianchi',
  birthDate: '1995-04-12',
  email: 'Giulia.Bianchi@Example.test',
  phone: '+39 333 123 4567',
  locale: 'it' as const,
};

export type { Actor };
