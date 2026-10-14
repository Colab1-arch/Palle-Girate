/** Dati di prova delle API del gestionale. Gli orari sono a Roma (ottobre 2026: UTC+2). */
import { bookingView, rome, STATUS_OK, TENNIS_ID, TODAY } from './fixtures';

export const CUSTOMER_ID = '33333333-3333-4333-8333-333333333333';

export function agendaEntry(overrides: Record<string, unknown> = {}) {
  return {
    bookingId: 'b1',
    courtId: TENNIS_ID,
    courtName: 'Tennis 1',
    kind: 'standard',
    startsAt: rome(TODAY, '10:00'),
    endsAt: rome(TODAY, '11:00'),
    state: 'active',
    paymentState: 'due',
    priceCents: 1200,
    customerId: CUSTOMER_ID,
    customerName: 'Mario Rossi',
    cardNumber: 'ABCDEF1234',
    label: null,
    ...overrides,
  };
}

/** Scheda di Mario Rossi con una prenotazione futura da pagare. */
export function staffCustomer(overrides: Record<string, unknown> = {}) {
  return {
    ...STATUS_OK,
    customerId: CUSTOMER_ID,
    upcomingBookings: [bookingView()],
    pastBookings: [],
    ...overrides,
  };
}

export const FIXED_DAY = `?giorno=${TODAY}`;
