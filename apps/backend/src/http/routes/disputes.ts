import { disputeListQuerySchema, disputeRequestSchema, disputeResolveSchema } from '@palle/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { listDisputes, listMyDisputes, resolveDispute, submitDispute } from '../../modules/disputes/service.js';
import { idParams, parse, requireActor } from '../validation.js';

export function disputeRoutes(app: FastifyInstance): void {
  const customerAccess = { config: { access: 'customer' as const, feature: 'disputes' as const } };
  const staffAccess = { config: { access: 'staff' as const, feature: 'disputes' as const } };
  // Invio: 10 all'ora per cliente. L'hook di sicurezza gira prima del limitatore, quindi `request.auth` è già valorizzato.
  const submitAccess = {
    config: {
      access: 'customer' as const,
      feature: 'disputes' as const,
      rateLimit: { max: 10, timeWindow: '1 hour', keyGenerator: (request: FastifyRequest) => request.auth.actor?.id ?? request.ip },
    },
  };

  app.post('/api/me/disputes', submitAccess, async (request, reply) => {
    const body = parse(disputeRequestSchema, request.body);
    return reply.code(201).send(await submitDispute(app.deps, requireActor(request), body));
  });

  app.get('/api/me/disputes', customerAccess, (request) => listMyDisputes(app.deps.db, requireActor(request).id));

  app.get('/api/staff/disputes', staffAccess, (request) => listDisputes(app.deps.db, parse(disputeListQuerySchema, request.query)));

  app.post('/api/staff/disputes/:id/resolve', staffAccess, (request) => {
    const body = parse(disputeResolveSchema, request.body);
    return resolveDispute(app.deps, requireActor(request), { disputeId: parse(idParams, request.params).id, ...body });
  });
}
