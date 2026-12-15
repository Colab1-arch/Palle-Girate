export type DomainErrorCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'INVALID_STATE'
  | 'EMAIL_TAKEN'
  | 'ACCOUNT_NOT_ACTIVE'
  | 'CARD_NOT_ACTIVE'
  | 'CARD_EXPIRED'
  | 'CARD_EXPIRES_BEFORE_SLOT'
  | 'STRIKE_BLOCKED'
  | 'COURT_INACTIVE'
  | 'COURT_CLOSED'
  | 'SLOT_NOT_ON_GRID'
  | 'SLOT_IN_PAST'
  | 'SLOT_OUTSIDE_HORIZON'
  | 'SLOT_TAKEN'
  | 'CUSTOMER_OVERLAP'
  | 'BOOKING_LIMIT_REACHED'
  | 'MODIFY_NOT_ALLOWED'
  | 'CANCEL_NOT_ALLOWED'
  | 'ALREADY_PAID'
  | 'PAYMENT_NOT_DUE'
  | 'SERIES_CONFLICT'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'WRONG_PASSWORD'
  | 'WEAK_PASSWORD'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'PRIVACY_NOTICE_REQUIRED'
  | 'CSRF_FAILED'
  | 'TOO_MANY_ATTEMPTS'
  | 'LOGIN_TAKEN'
  | 'TOO_MANY_OPEN_REQUESTS'
  | 'OPEN_DEBT';

/** Errore di regola di business: l'API (piano 2) lo traduce in una risposta HTTP con messaggio tradotto. */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: DomainErrorCode, message?: string, details?: Record<string, unknown>) {
    super(message ?? code);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export function isPgError(err: unknown, code: string, constraint?: string): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { code?: unknown; constraint?: unknown };
  return e.code === code && (constraint === undefined || e.constraint === constraint);
}
