import { bookingRequestSchema, bookingScopeSchema, profilePatchRequestSchema } from '@palle/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requestAccountDeletion, withdrawAccountDeletion } from '../../modules/account-deletion/service.js';
import { cancelBooking } from '../../modules/bookings/cancel.js';
import { modifyBooking } from '../../modules/bookings/modify.js';
import { createStandardBooking } from '../../modules/bookings/standard.js';
import { getCustomerOverview, listCustomerBookings } from '../../modules/customers/queries.js';
import { markPrivacyRead } from '../../modules/customers/privacy.js';
import { updateCustomerProfile } from '../../modules/customers/service.js';
import { bookingDto } from '../dto.js';
import { clearSessionCookie } from '../hooks.js';
import { idParams, parse, requireActor } from '../validation.js';

const listQuery = z.object({ scope: bookingScopeSchema.default('upcoming') }).strict();

export function meRoutes(app: FastifyInstance): void {
  const access = { config: { access: 'customer' as const } };
  // Scritture di prenotazione: 30 ogni 10 minuti per cliente (spec §7.4), con UN solo contatore condiviso da creazione,
  // cancellazione e modifica, non 30 + 30 + 30. Con la configurazione per route @fastify/rate-limit crea un contatore
  // per ogni route; un limitatore creato una volta sola e agganciato a tutte e tre le route li unisce.
  // Gira dopo l'hook di sicurezza globale, quindi `request.auth` è già valorizzato quando si genera la chiave.
  const bookingWrite = {
    config: { access: 'customer' as const },
    onRequest: app.rateLimit({
      max: 30,
      timeWindow: '10 minutes',
      keyGenerator: (request: FastifyRequest) => request.auth.actor?.id ?? request.ip,
    }),
  };

  app.get('/api/me/status', access, (request) => getCustomerOverview(app.deps.db, app.deps.cipher, requireActor(request).id, app.deps.now()));

  app.get('/api/me/bookings', access, (request) => {
    const { scope } = parse(listQuery, request.query);
    return listCustomerBookings(app.deps.db, requireActor(request).id, app.deps.now(), scope);
  });

  app.post('/api/me/bookings', bookingWrite, async (request, reply) => {
    const actor = requireActor(request);
    const body = parse(bookingRequestSchema, request.body);
    const booking = await createStandardBooking(app.deps, actor, { customerId: actor.id, courtId: body.courtId, startsAt: body.startsAt });
    return reply.code(201).send(bookingDto(booking));
  });

  app.post('/api/me/bookings/:id/cancel', bookingWrite, async (request) => {
    const { id } = parse(idParams, request.params);
    const result = await cancelBooking(app.deps, requireActor(request), id);
    return { booking: bookingDto(result.booking), kind: result.kind };
  });

  app.post('/api/me/bookings/:id/modify', bookingWrite, async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(bookingRequestSchema, request.body);
    return bookingDto(await modifyBooking(app.deps, requireActor(request), { bookingId: id, courtId: body.courtId, startsAt: body.startsAt }));
  });

  app.patch('/api/me/profile', access, async (request, reply) => {
    const actor = requireActor(request);
    await updateCustomerProfile(app.deps, actor, actor.id, parse(profilePatchRequestSchema, request.body));
    return reply.code(204).send();
  });

  // Informativa privacy letta: raggiungibile anche prima di averla letta, altrimenti non si uscirebbe dal blocco.
  app.post('/api/me/privacy/read', { config: { access: 'customer' as const, allowWhilePrivacyPending: true } }, async (request, reply) => {
    await markPrivacyRead(app.deps, requireActor(request));
    return reply.code(204).send();
  });

  // Cancellazione dell'account (D11): con un debito aperto è rifiutata (OPEN_DEBT); altrimenti l'anonimizzazione è
  // immediata e le sessioni sono già revocate, quindi si cancella anche il cookie, come nel logout.
  app.post('/api/me/account/delete', access, async (request, reply) => {
    const outcome = await requestAccountDeletion(app.deps, requireActor(request));
    clearSessionCookie(reply, app.deps.config);
    return outcome;
  });

  app.post('/api/me/account/delete/withdraw', access, async (request, reply) => {
    await withdrawAccountDeletion(app.deps, requireActor(request));
    return reply.code(204).send();
  });
}
