import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { UserActor } from '../domain/context.js';
import { DomainError } from '../domain/errors.js';

/** Valida con Zod; un errore diventa 400 INVALID_INPUT tramite il gestore degli errori. */
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  return schema.parse(value);
}

export const idParams = z.object({ id: z.uuid() }).strict();

export function requireActor(request: FastifyRequest): UserActor {
  const actor = request.auth.actor;
  if (!actor) throw new DomainError('UNAUTHENTICATED');
  return actor;
}
