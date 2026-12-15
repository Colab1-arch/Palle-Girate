import type { FastifyReply } from 'fastify';
import type { DomainErrorCode } from '../domain/errors.js';

/** Ogni codice di dominio ha uno stato HTTP: il Record rende esaustiva la mappa a tempo di compilazione. */
export const HTTP_STATUS: Readonly<Record<DomainErrorCode, number>> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PASSWORD_CHANGE_REQUIRED: 403,
  PRIVACY_NOTICE_REQUIRED: 403,
  CSRF_FAILED: 403,
  TOO_MANY_ATTEMPTS: 429,
  TOO_MANY_OPEN_REQUESTS: 429,
  INVALID_INPUT: 400,
  WEAK_PASSWORD: 400,
  WRONG_PASSWORD: 400,
  EMAIL_TAKEN: 409,
  LOGIN_TAKEN: 409,
  INVALID_STATE: 409,
  OPEN_DEBT: 409,
  SLOT_TAKEN: 409,
  CUSTOMER_OVERLAP: 409,
  SERIES_CONFLICT: 409,
  ALREADY_PAID: 409,
  PAYMENT_NOT_DUE: 409,
  ACCOUNT_NOT_ACTIVE: 422,
  CARD_NOT_ACTIVE: 422,
  CARD_EXPIRED: 422,
  CARD_EXPIRES_BEFORE_SLOT: 422,
  STRIKE_BLOCKED: 422,
  COURT_INACTIVE: 422,
  COURT_CLOSED: 422,
  SLOT_NOT_ON_GRID: 422,
  SLOT_IN_PAST: 422,
  SLOT_OUTSIDE_HORIZON: 422,
  BOOKING_LIMIT_REACHED: 422,
  MODIFY_NOT_ALLOWED: 422,
  CANCEL_NOT_ALLOWED: 422,
};

export function sendError(reply: FastifyReply, status: number, code: string, details?: Readonly<Record<string, unknown>>): FastifyReply {
  return reply.code(status).send({ error: details ? { code, details } : { code } });
}
