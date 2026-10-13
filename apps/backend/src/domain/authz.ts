import type { Actor, UserActor } from './context.js';
import { DomainError } from './errors.js';

export type StaffActor = UserActor & { role: 'reception' | 'admin' };
export type AdminActor = UserActor & { role: 'admin' };

export function isStaff(actor: Actor): actor is StaffActor {
  return actor.type === 'user' && actor.role !== 'customer';
}

export function requireStaff(actor: Actor): asserts actor is StaffActor {
  if (!isStaff(actor)) throw new DomainError('FORBIDDEN');
}

export function requireAdmin(actor: Actor): asserts actor is AdminActor {
  if (actor.type !== 'user' || actor.role !== 'admin') throw new DomainError('FORBIDDEN');
}

/** Il cliente agisce solo per sé stesso; lo staff per qualunque cliente. */
export function requireSelfOrStaff(actor: Actor, customerId: string): asserts actor is UserActor {
  if (actor.type !== 'user') throw new DomainError('FORBIDDEN');
  if (actor.role === 'customer' && actor.id !== customerId) throw new DomainError('FORBIDDEN');
}
