import { consecutiveSlots } from '@palle/shared';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockCourtForBooking } from '../courts/repository.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';
import { assertCardCoversSlot, assertEligible } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { hasOverlappingClosure, insertBooking, type Booking } from './repository.js';
import { notifyBookingCreated } from './standard.js';

/** Limite del CHECK su bookings.price_cents: oltre, il database darebbe un errore grezzo (23514). */
const MAX_PRICE_CENTS = 10_000_000;

export interface SpecialBookingInput {
  courtId: string;
  startsAt: Date;
  slotCount: number;
  customerId?: string | null;
  label?: string | null;
  priceCents?: number;
  priceNote?: string | null;
}

export function resolveOwner(input: { customerId?: string | null; label?: string | null }): { customerId: string | null; label: string | null } {
  const trimmed = input.label?.trim();
  const label = trimmed !== undefined && trimmed.length > 0 ? trimmed : null;
  if (label !== null && label.length > 120) throw new DomainError('INVALID_INPUT', 'Etichetta troppo lunga (max 120)');
  const customerId = input.customerId ?? null;
  if (customerId === null && label === null) throw new DomainError('INVALID_INPUT', 'Serve un cliente oppure un\'etichetta');
  return { customerId, label };
}

/** D10: prenotazione della reception, senza limite 3/14 né orizzonte; mai sovrapposta sul campo. */
export async function createSpecialBooking(ctx: ServiceContext, actor: Actor, input: SpecialBookingInput): Promise<Booking> {
  requireStaff(actor);
  const owner = resolveOwner(input);
  if (!Number.isInteger(input.slotCount) || input.slotCount < 1 || input.slotCount > 20) {
    throw new DomainError('INVALID_INPUT', 'Numero di fasce non valido');
  }
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const court = await lockCourtForBooking(trx, input.courtId);
      if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
      if (!court.active) throw new DomainError('COURT_INACTIVE');
      const settings = await getSettings(trx);
      const span = consecutiveSlots(input.startsAt, court.slot_minutes, settings.hours, input.slotCount);
      if (!span) throw new DomainError('SLOT_NOT_ON_GRID');
      if (span.startsAt.getTime() <= now.getTime()) throw new DomainError('SLOT_IN_PAST');
      if (owner.customerId) {
        await lockCustomerOrFail(trx, owner.customerId);
        await assertEligible(trx, owner.customerId, settings.rules, now);
        await assertCardCoversSlot(trx, owner.customerId, span.startsAt);
      }
      if (await hasOverlappingClosure(trx, court.id, span.startsAt, span.endsAt)) throw new DomainError('COURT_CLOSED');

      const defaultPrice = (await getCurrentPriceCents(trx, court.id, now)) * input.slotCount;
      const priceCents = input.priceCents ?? defaultPrice;
      const priceNote = input.priceNote?.trim() ?? '';
      if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > MAX_PRICE_CENTS) {
        throw new DomainError('INVALID_INPUT', 'Prezzo non valido');
      }
      if (priceCents !== defaultPrice && priceNote.length === 0) {
        throw new DomainError('INVALID_INPUT', 'Un prezzo diverso da quello di listino richiede una nota');
      }

      const booking = await insertBooking(trx, {
        court_id: court.id,
        customer_id: owner.customerId,
        label: owner.label,
        kind: 'special',
        starts_at: span.startsAt,
        ends_at: span.endsAt,
        price_cents: priceCents,
        price_note: priceNote.length > 0 ? priceNote : null,
        created_by: actor.id,
        created_at: now,
      });
      await writeAudit(trx, actor, now, {
        action: 'booking.special_created', entityType: 'booking', entityId: booking.id,
        reason: booking.price_note, details: { courtId: court.id, slotCount: input.slotCount, priceCents, defaultPrice },
      });
      await notifyBookingCreated(trx, booking, now);
      return booking;
    }),
  );
}
