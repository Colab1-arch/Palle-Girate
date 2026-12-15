import {
  adminMoveRequestSchema, agendaQuerySchema, bookingPriceChangeRequestSchema, bookingRequestSchema, closureRequestSchema, noteRequestSchema, reasonRequestSchema,
  seriesRequestSchema, specialBookingRequestSchema, staffBookingRequestSchema,
} from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { DomainError } from '../../domain/errors.js';
import { adminCancelBooking, adminMoveBooking, releaseCourt } from '../../modules/bookings/admin-interventions.js';
import { cancelBooking } from '../../modules/bookings/cancel.js';
import { changeBookingPrice } from '../../modules/bookings/price-change.js';
import { modifyBooking } from '../../modules/bookings/modify.js';
import { getBookingWithPayments, listAgenda, listUnpaid } from '../../modules/bookings/queries.js';
import { createSeries, previewSeries } from '../../modules/bookings/series.js';
import { createSpecialBooking } from '../../modules/bookings/special.js';
import { createStandardBooking } from '../../modules/bookings/standard.js';
import { createClosure, listRefundsDue, refundClosedBooking } from '../../modules/closures/service.js';
import { registerPayment } from '../../modules/payments/service.js';
import { bookingDto } from '../dto.js';
import { idParams, parse, requireActor } from '../validation.js';

export function staffBookingRoutes(app: FastifyInstance): void {
  const access = { config: { access: 'staff' as const } };
  const adminAccess = { config: { access: 'admin' as const } };
  const series = { config: { access: 'staff' as const, feature: 'series' as const } };
  const closures = { config: { access: 'staff' as const, feature: 'closures' as const } };
  const { db } = app.deps;

  app.get('/api/staff/agenda', access, (request) => listAgenda(db, parse(agendaQuerySchema, request.query).date));
  app.get('/api/staff/unpaid', access, () => listUnpaid(db, app.deps.now()));

  app.get('/api/staff/bookings/:id', access, async (request) => {
    const { booking, payments, moves, priceChanges } = await getBookingWithPayments(db, parse(idParams, request.params).id);
    return { booking: { ...bookingDto(booking), cancelReason: booking.cancel_reason, cancelNote: booking.cancel_note, moves, priceChanges }, payments };
  });

  app.post('/api/staff/bookings', access, async (request, reply) => {
    const body = parse(staffBookingRequestSchema, request.body);
    return reply.code(201).send(bookingDto(await createStandardBooking(app.deps, requireActor(request), body)));
  });

  app.post('/api/staff/bookings/special', access, async (request, reply) => {
    const body = parse(specialBookingRequestSchema, request.body);
    // Senza customer_special la prenotazione speciale ha solo l'etichetta: customerId è un campo sconosciuto.
    if (body.customerId !== undefined && !app.deps.config.features.has('customer_special')) {
      throw new DomainError('INVALID_INPUT', 'customerId non è ammesso', { fields: ['customerId'] });
    }
    return reply.code(201).send(bookingDto(await createSpecialBooking(app.deps, requireActor(request), body)));
  });

  app.post('/api/staff/series/preview', series, async (request) => {
    const result = await previewSeries(app.deps, requireActor(request), parse(seriesRequestSchema, request.body));
    return {
      occurrences: result.occurrences.map((o) => ({ date: o.date, startsAt: o.startsAt.toISOString(), endsAt: o.endsAt.toISOString() })),
      conflicts: result.conflicts,
    };
  });

  app.post('/api/staff/series', series, async (request, reply) =>
    reply.code(201).send(await createSeries(app.deps, requireActor(request), parse(seriesRequestSchema, request.body))));

  app.post('/api/staff/bookings/:id/cancel', access, async (request) => {
    const result = await cancelBooking(app.deps, requireActor(request), parse(idParams, request.params).id);
    return { booking: bookingDto(result.booking), kind: result.kind, refundId: result.refundId };
  });

  app.post('/api/staff/bookings/:id/modify', access, async (request) => {
    const body = parse(bookingRequestSchema, request.body);
    return bookingDto(await modifyBooking(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, ...body }));
  });

  // Interventi straordinari (spec §7.3): solo admin, con il motivo obbligatorio.
  app.post('/api/staff/bookings/:id/admin-cancel', adminAccess, async (request) => {
    const { reason } = parse(reasonRequestSchema, request.body);
    return bookingDto(await adminCancelBooking(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, reason }));
  });

  app.post('/api/staff/bookings/:id/release', adminAccess, async (request) =>
    bookingDto(await releaseCourt(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id })));

  app.post('/api/staff/bookings/:id/admin-move', adminAccess, async (request) => {
    const body = parse(adminMoveRequestSchema, request.body);
    return bookingDto(await adminMoveBooking(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, ...body }));
  });

  // Prezzo di una prenotazione con etichetta non pagata (E7): solo admin, con la nota obbligatoria.
  app.patch('/api/staff/bookings/:id/price', adminAccess, async (request) => {
    const body = parse(bookingPriceChangeRequestSchema, request.body);
    return bookingDto(await changeBookingPrice(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, ...body }));
  });

  app.post('/api/staff/bookings/:id/payments', access, async (request, reply) => {
    const body = parse(noteRequestSchema, request.body ?? {});
    const result = await registerPayment(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, note: body.note ?? null });
    return reply.code(201).send(result);
  });

  app.get('/api/staff/refunds', access, async () =>
    (await listRefundsDue(db)).map((r) => ({ ...r, startsAt: r.startsAt.toISOString() })));

  app.post('/api/staff/bookings/:id/refund', access, async (request, reply) => {
    const body = parse(noteRequestSchema, request.body ?? {});
    const refundId = await refundClosedBooking(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, note: body.note ?? null });
    return reply.code(201).send({ refundId });
  });

  app.post('/api/staff/closures', closures, async (request, reply) =>
    reply.code(201).send(await createClosure(app.deps, requireActor(request), parse(closureRequestSchema, request.body))));
}
