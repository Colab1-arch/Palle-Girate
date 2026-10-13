import { DomainError, isPgError } from '../../domain/errors.js';

/** Traduce le violazioni dei vincoli EXCLUDE (SQLSTATE 23P01) in errori di dominio. */
export async function withBookingConstraints<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isPgError(error, '23P01', 'bookings_court_no_overlap')) throw new DomainError('SLOT_TAKEN');
    if (isPgError(error, '23P01', 'bookings_customer_no_overlap')) throw new DomainError('CUSTOMER_OVERLAP');
    throw error;
  }
}
