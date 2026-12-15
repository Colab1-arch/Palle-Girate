import { FEATURES, isoDateSchema, localDateOf } from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getAvailability, MAX_BOARD_DAYS } from '../../modules/board/service.js';
import { listCurrentPrices } from '../../modules/courts/pricing.js';
import { getFullSettings } from '../../modules/courts/settings.js';
import { parse } from '../validation.js';

const availabilityQuery = z.object({
  from: isoDateSchema.optional(),
  days: z.coerce.number().int().min(1).max(MAX_BOARD_DAYS).default(1),
}).strict();

export function publicRoutes(app: FastifyInstance): void {
  // Letture pubbliche: limite generoso per IP, contro chi le usa per sovraccaricare il database.
  const publicRead = { config: { access: 'public' as const, rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const { db } = app.deps;

  app.get('/api/public/info', publicRead, async () => {
    const now = app.deps.now();
    const { hours, rules, facilityInfo } = await getFullSettings(db);
    const courts = await listCurrentPrices(db, now);
    return {
      hours,
      rules: {
        cancellationWindowMinutes: rules.cancellationWindowMinutes,
        bookingHorizonDays: rules.bookingHorizonDays,
        maxActiveBookings: rules.maxActiveBookings,
      },
      facilityInfo: app.deps.config.features.has('facility_info') ? facilityInfo : null,
      courts: courts.map((c) => ({ courtId: c.courtId, name: c.name, sport: c.sport, slotMinutes: c.slotMinutes, active: c.active, priceCents: c.priceCents })),
    };
  });

  app.get('/api/public/features', publicRead, () => ({ enabled: FEATURES.filter((f) => app.deps.config.features.has(f)) }));

  app.get('/api/public/availability', publicRead, async (request) => {
    const now = app.deps.now();
    const query = parse(availabilityQuery, request.query);
    return { now: now.toISOString(), courts: await getAvailability(db, { from: query.from ?? localDateOf(now), days: query.days }, now) };
  });
}
