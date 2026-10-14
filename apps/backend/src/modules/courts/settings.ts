import { assertValidOpeningHours, TIME_ZONE, type BookingRules, type OpeningHours } from '@palle/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError, isPgError } from '../../domain/errors.js';

export interface FacilitySettings {
  hours: OpeningHours;
  rules: BookingRules;
}

export interface FullSettings extends FacilitySettings {
  facilityInfo: Record<string, unknown>;
}

export interface SettingsPatch {
  hours?: OpeningHours;
  rules?: Partial<BookingRules>;
}

/** Tutte le impostazioni, comprese le informazioni sull'impianto (testo libero dell'admin). */
export async function getFullSettings(db: Kysely<Database>): Promise<FullSettings> {
  const s = await db.selectFrom('settings').selectAll().executeTakeFirstOrThrow();
  return {
    hours: { open: s.open_time.slice(0, 5), close: s.close_time.slice(0, 5) },
    rules: {
      cancellationWindowMinutes: s.cancellation_window_minutes,
      bookingHorizonDays: s.booking_horizon_days,
      maxActiveBookings: s.max_active_bookings,
      strikeBlockThreshold: s.strike_block_threshold,
    },
    facilityInfo: s.facility_info,
  };
}

/** Orari e regole (senza le informazioni sull'impianto): è ciò che si registra nell'audit. */
export async function getSettings(db: Kysely<Database>): Promise<FacilitySettings> {
  const { hours, rules } = await getFullSettings(db);
  return { hours, rules };
}

function validatePatch(patch: SettingsPatch): void {
  if (patch.hours) {
    try {
      assertValidOpeningHours(patch.hours);
    } catch {
      throw new DomainError('INVALID_INPUT', 'Orari di apertura non validi');
    }
  }
  for (const value of Object.values(patch.rules ?? {})) {
    if (!Number.isInteger(value)) throw new DomainError('INVALID_INPUT', 'Le regole devono essere numeri interi');
  }
}

export async function updateSettings(
  ctx: ServiceContext,
  actor: Actor,
  patch: SettingsPatch,
): Promise<{ settings: FacilitySettings; bookingsOutsideHours: string[] }> {
  requireAdmin(actor);
  validatePatch(patch);
  const now = ctx.now();
  try {
    return await ctx.db.transaction().execute(async (trx) => {
      const before = await getSettings(trx);
      const r = patch.rules ?? {};
      await trx
        .updateTable('settings')
        .set({
          open_time: patch.hours?.open ?? before.hours.open,
          close_time: patch.hours?.close ?? before.hours.close,
          cancellation_window_minutes: r.cancellationWindowMinutes ?? before.rules.cancellationWindowMinutes,
          booking_horizon_days: r.bookingHorizonDays ?? before.rules.bookingHorizonDays,
          max_active_bookings: r.maxActiveBookings ?? before.rules.maxActiveBookings,
          strike_block_threshold: r.strikeBlockThreshold ?? before.rules.strikeBlockThreshold,
          updated_by: actor.id,
          updated_at: now,
        })
        .execute();
      const settings = await getSettings(trx);
      // Le prenotazioni esistenti non vengono toccate: le segnaliamo soltanto (spec §2.1).
      const outside = await trx
        .selectFrom('bookings')
        .select('id')
        .where('state', '=', 'active')
        .where('starts_at', '>', now)
        .where(sql<boolean>`(
          (starts_at AT TIME ZONE ${TIME_ZONE})::time < ${settings.hours.open}::time
          OR (ends_at AT TIME ZONE ${TIME_ZONE})::time > ${settings.hours.close}::time
        )`)
        .orderBy('starts_at')
        .execute();
      await writeAudit(trx, actor, now, {
        action: 'settings.updated', entityType: 'settings', entityId: null,
        details: { before: { ...before }, after: { ...settings } },
      });
      return { settings, bookingsOutsideHours: outside.map((b) => b.id) };
    });
  } catch (error) {
    if (isPgError(error, '23514') || isPgError(error, '22003')) throw new DomainError('INVALID_INPUT', 'Valori fuori dai limiti consentiti');
    throw error;
  }
}
