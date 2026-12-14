import { consecutiveSlots, localDateTime, TIME_ZONE, type OpeningHours } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockCourtForBooking } from '../courts/repository.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';
import { assertCardCoversSlot, assertEligible } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { insertBooking } from './repository.js';
import { resolveOwner } from './special.js';

export interface SeriesInput {
  courtId: string;
  /** Giorno ISO: 1 = lunedì … 7 = domenica. */
  weekday: number;
  startTime: string;
  slotCount: number;
  dateFrom: string;
  dateTo: string;
  customerId?: string | null;
  label?: string | null;
  skipDates?: string[];
}

export interface SeriesOccurrence {
  date: string;
  startsAt: Date;
  endsAt: Date;
}

export interface SeriesConflict {
  date: string;
  reason: 'SLOT_TAKEN' | 'COURT_CLOSED' | 'SLOT_IN_PAST';
}

const MAX_RANGE_DAYS = 366;

export function seriesOccurrences(input: SeriesInput, slotMinutes: number, hours: OpeningHours): SeriesOccurrence[] {
  const from = DateTime.fromISO(input.dateFrom, { zone: TIME_ZONE });
  const to = DateTime.fromISO(input.dateTo, { zone: TIME_ZONE });
  if (!from.isValid || !to.isValid || to.toMillis() < from.toMillis()) throw new DomainError('INVALID_INPUT', 'Intervallo di date non valido');
  if (to.diff(from, 'days').days > MAX_RANGE_DAYS) throw new DomainError('INVALID_INPUT', 'Serie più lunga di un anno');
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7) throw new DomainError('INVALID_INPUT', 'Giorno della settimana non valido');
  if (!Number.isInteger(input.slotCount) || input.slotCount < 1 || input.slotCount > 20) throw new DomainError('INVALID_INPUT', 'Numero di fasce non valido');

  const skip = new Set(input.skipDates ?? []);
  const occurrences: SeriesOccurrence[] = [];
  for (let day = from; day.toMillis() <= to.toMillis(); day = day.plus({ days: 1 })) {
    const date = day.toISODate();
    if (day.weekday !== input.weekday || skip.has(date)) continue;
    let start: Date;
    try {
      start = localDateTime(date, input.startTime);
    } catch {
      throw new DomainError('INVALID_INPUT', 'Orario non valido');
    }
    const span = consecutiveSlots(start, slotMinutes, hours, input.slotCount);
    if (!span) throw new DomainError('SLOT_NOT_ON_GRID');
    occurrences.push({ date, startsAt: span.startsAt, endsAt: span.endsAt });
  }
  if (occurrences.length === 0) throw new DomainError('INVALID_INPUT', 'Nessuna occorrenza nell\'intervallo');
  return occurrences;
}

async function findSeriesConflicts(
  db: Kysely<Database>,
  courtId: string,
  occurrences: SeriesOccurrence[],
  now: Date,
): Promise<SeriesConflict[]> {
  const first = occurrences[0];
  const last = occurrences[occurrences.length - 1];
  if (!first || !last) return [];
  const [bookings, closures] = await Promise.all([
    db.selectFrom('bookings').select(['starts_at', 'ends_at'])
      .where('court_id', '=', courtId).where('state', '=', 'active')
      .where('starts_at', '<', last.endsAt).where('ends_at', '>', first.startsAt).execute(),
    db.selectFrom('court_closures').select(['starts_at', 'ends_at'])
      .where('court_id', '=', courtId)
      .where('starts_at', '<', last.endsAt).where('ends_at', '>', first.startsAt).execute(),
  ]);
  const overlaps = (o: SeriesOccurrence, r: { starts_at: Date; ends_at: Date }) =>
    r.starts_at.getTime() < o.endsAt.getTime() && r.ends_at.getTime() > o.startsAt.getTime();
  return occurrences.flatMap((o): SeriesConflict[] => {
    if (o.startsAt.getTime() <= now.getTime()) return [{ date: o.date, reason: 'SLOT_IN_PAST' }];
    if (closures.some((c) => overlaps(o, c))) return [{ date: o.date, reason: 'COURT_CLOSED' }];
    if (bookings.some((b) => overlaps(o, b))) return [{ date: o.date, reason: 'SLOT_TAKEN' }];
    return [];
  });
}

export async function previewSeries(
  ctx: ServiceContext,
  actor: Actor,
  input: SeriesInput,
): Promise<{ occurrences: SeriesOccurrence[]; conflicts: SeriesConflict[] }> {
  requireStaff(actor);
  resolveOwner(input);
  const court = await ctx.db.selectFrom('courts').select(['id', 'slot_minutes']).where('id', '=', input.courtId).executeTakeFirst();
  if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
  const { hours } = await getSettings(ctx.db);
  const occurrences = seriesOccurrences(input, court.slot_minutes, hours);
  return { occurrences, conflicts: await findSeriesConflicts(ctx.db, court.id, occurrences, ctx.now()) };
}

/** Tutto o niente: se c'è anche un solo conflitto non viene inserito nulla (spec §2.4). */
export async function createSeries(ctx: ServiceContext, actor: Actor, input: SeriesInput): Promise<{ seriesId: string; bookingIds: string[] }> {
  requireStaff(actor);
  const owner = resolveOwner(input);
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const court = await lockCourtForBooking(trx, input.courtId);
      if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
      if (!court.active) throw new DomainError('COURT_INACTIVE');
      const settings = await getSettings(trx);
      const occurrences = seriesOccurrences(input, court.slot_minutes, settings.hours);
      if (owner.customerId) {
        await lockCustomerOrFail(trx, owner.customerId);
        await assertEligible(trx, owner.customerId, settings.rules, now);
        for (const o of occurrences) await assertCardCoversSlot(trx, owner.customerId, o.startsAt);
      }
      const conflicts = await findSeriesConflicts(trx, court.id, occurrences, now);
      if (conflicts.length > 0) throw new DomainError('SERIES_CONFLICT', 'Alcune date non sono disponibili', { conflicts });

      const firstDate = occurrences[0]?.date ?? input.dateFrom;
      const { id: seriesId } = await trx
        .insertInto('booking_series')
        .values({
          court_id: court.id, customer_id: owner.customerId, label: owner.label, weekday: input.weekday,
          slot_start_local: input.startTime, slot_count: input.slotCount, date_from: firstDate, date_to: input.dateTo, created_by: actor.id,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const priceCents = (await getCurrentPriceCents(trx, court.id, now)) * input.slotCount;
      const bookingIds: string[] = [];
      for (const o of occurrences) {
        const booking = await insertBooking(trx, {
          court_id: court.id, customer_id: owner.customerId, label: owner.label, kind: 'special', series_id: seriesId,
          starts_at: o.startsAt, ends_at: o.endsAt, price_cents: priceCents, created_by: actor.id, created_at: now,
        });
        bookingIds.push(booking.id);
      }
      await writeAudit(trx, actor, now, {
        action: 'series.created', entityType: 'booking_series', entityId: seriesId, details: { count: bookingIds.length, priceCents },
      });
      if (owner.customerId) {
        await enqueueNotification(trx, {
          channel: 'customer', userId: owner.customerId, template: TEMPLATES.bookingConfirmed,
          params: { seriesId, count: bookingIds.length }, scheduledFor: now,
        });
      }
      await enqueueNotification(trx, {
        channel: 'staff', template: TEMPLATES.staffBookingCreated, params: { seriesId, count: bookingIds.length }, scheduledFor: now,
      });
      return { seriesId, bookingIds };
    }),
  );
}
