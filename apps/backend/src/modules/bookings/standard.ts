import { findSlot, horizonEnd, isWithinHorizon, type Slot } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireSelfOrStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockCourtForBooking, type CourtRow } from '../courts/repository.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { getSettings, type FacilitySettings } from '../courts/settings.js';
import { assertCardCoversSlot, assertEligible } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { countActiveStandardBookings, hasOverlappingClosure, insertBooking, type Booking } from './repository.js';

export interface StandardBookingInput {
  customerId: string;
  courtId: string;
  startsAt: Date;
}

export interface PreparedSlot {
  court: CourtRow;
  slot: Slot;
  settings: FacilitySettings;
}

/** Ordine dei lock: prima il campo (FOR NO KEY UPDATE), poi il cliente (FOR UPDATE). */
export async function prepareStandardSlot(trx: Kysely<Database>, courtId: string, startsAt: Date, now: Date): Promise<PreparedSlot> {
  const court = await lockCourtForBooking(trx, courtId);
  if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
  if (!court.active) throw new DomainError('COURT_INACTIVE');
  const settings = await getSettings(trx);
  const slot = findSlot(startsAt, court.slot_minutes, settings.hours);
  if (!slot) throw new DomainError('SLOT_NOT_ON_GRID');
  if (slot.startsAt.getTime() <= now.getTime()) throw new DomainError('SLOT_IN_PAST');
  if (!isWithinHorizon(slot.startsAt, now, settings.rules)) throw new DomainError('SLOT_OUTSIDE_HORIZON');
  return { court, slot, settings };
}

/** Da chiamare con il cliente già bloccato (lockCustomerOrFail). */
export async function assertStandardBookable(trx: Kysely<Database>, customerId: string, prepared: PreparedSlot, now: Date): Promise<void> {
  const { court, slot, settings } = prepared;
  await assertEligible(trx, customerId, settings.rules, now);
  await assertCardCoversSlot(trx, customerId, slot.startsAt);
  if (await hasOverlappingClosure(trx, court.id, slot.startsAt, slot.endsAt)) throw new DomainError('COURT_CLOSED');
  const active = await countActiveStandardBookings(trx, customerId, now, horizonEnd(now, settings.rules));
  if (active >= settings.rules.maxActiveBookings) throw new DomainError('BOOKING_LIMIT_REACHED');
}

export async function notifyBookingCreated(trx: Kysely<Database>, booking: Booking, now: Date): Promise<void> {
  if (booking.customer_id) {
    await enqueueNotification(trx, {
      channel: 'customer', userId: booking.customer_id, template: TEMPLATES.bookingConfirmed,
      params: { bookingId: booking.id }, scheduledFor: now,
    });
  }
  await enqueueNotification(trx, {
    channel: 'staff', template: TEMPLATES.staffBookingCreated, params: { bookingId: booking.id }, scheduledFor: now,
  });
}

export async function createStandardBooking(ctx: ServiceContext, actor: Actor, input: StandardBookingInput): Promise<Booking> {
  requireSelfOrStaff(actor, input.customerId);
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const prepared = await prepareStandardSlot(trx, input.courtId, input.startsAt, now);
      await lockCustomerOrFail(trx, input.customerId);
      await assertStandardBookable(trx, input.customerId, prepared, now);
      const priceCents = await getCurrentPriceCents(trx, prepared.court.id, now);
      const booking = await insertBooking(trx, {
        court_id: prepared.court.id,
        customer_id: input.customerId,
        kind: 'standard',
        starts_at: prepared.slot.startsAt,
        ends_at: prepared.slot.endsAt,
        price_cents: priceCents,
        created_by: actor.id,
        created_at: now,
      });
      await writeAudit(trx, actor, now, {
        action: 'booking.created', entityType: 'booking', entityId: booking.id,
        details: { courtId: booking.court_id, startsAt: booking.starts_at.toISOString(), priceCents },
      });
      await notifyBookingCreated(trx, booking, now);
      return booking;
    }),
  );
}
