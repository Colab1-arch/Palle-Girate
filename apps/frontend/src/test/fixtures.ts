/** Dati di prova delle API pubbliche e del cliente. Gli orari sono a Roma (ottobre 2026: UTC+2). */

export const TENNIS_ID = '11111111-1111-4111-8111-111111111111';
export const CALCIO_ID = '22222222-2222-4222-8222-222222222222';
export const TENNIS2_ID = '33333333-3333-4333-8333-333333333333';

export const TODAY = '2026-10-19';
export const TOMORROW = '2026-10-20';

/** Istante ISO di un orario locale di Roma (valido per le date prima del 25 ottobre 2026). */
export function rome(date: string, time: string): string {
  return new Date(`${date}T${time}:00+02:00`).toISOString();
}

export type SlotStatus = 'free' | 'booked' | 'closed' | 'past';

export function slot(date: string, time: string, minutes: number, status: SlotStatus) {
  const startsAt = rome(date, time);
  return { startsAt, endsAt: new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString(), status };
}

export const INFO = {
  hours: { open: '09:00', close: '22:00' },
  rules: { cancellationWindowMinutes: 120, bookingHorizonDays: 14, maxActiveBookings: 3 },
  facilityInfo: {},
  courts: [
    { courtId: TENNIS_ID, name: 'Tennis 1', sport: 'tennis', slotMinutes: 60, active: true, priceCents: 1200 },
    { courtId: CALCIO_ID, name: 'Calcio 1', sport: 'calcio', slotMinutes: 90, active: true, priceCents: 6000 },
    { courtId: TENNIS2_ID, name: 'Tennis 2', sport: 'tennis', slotMinutes: 60, active: true, priceCents: 1200 },
  ],
};

/**
 * Oggi: quattro stati diversi sul tennis, alle 12:00 entrambi i campi da tennis liberi.
 * Domani: tutto libero tranne Tennis 2 alle 09:00 (prenotato), così a quell'ora c'è un solo campo da tennis libero.
 */
export const AVAILABILITY = {
  courts: [
    {
      courtId: TENNIS_ID,
      name: 'Tennis 1',
      sport: 'tennis',
      slotMinutes: 60,
      priceCents: 1200,
      days: [
        {
          date: TODAY,
          slots: [slot(TODAY, '09:00', 60, 'past'), slot(TODAY, '10:00', 60, 'booked'), slot(TODAY, '11:00', 60, 'closed'), slot(TODAY, '12:00', 60, 'free')],
        },
        { date: TOMORROW, slots: [slot(TOMORROW, '09:00', 60, 'free'), slot(TOMORROW, '10:00', 60, 'free')] },
      ],
    },
    {
      courtId: CALCIO_ID,
      name: 'Calcio 1',
      sport: 'calcio',
      slotMinutes: 90,
      priceCents: 6000,
      days: [
        { date: TODAY, slots: [slot(TODAY, '09:00', 90, 'past'), slot(TODAY, '10:30', 90, 'free')] },
        { date: TOMORROW, slots: [slot(TOMORROW, '09:00', 90, 'free'), slot(TOMORROW, '10:30', 90, 'free')] },
      ],
    },
    {
      courtId: TENNIS2_ID,
      name: 'Tennis 2',
      sport: 'tennis',
      slotMinutes: 60,
      priceCents: 1200,
      days: [
        {
          date: TODAY,
          slots: [slot(TODAY, '09:00', 60, 'past'), slot(TODAY, '10:00', 60, 'closed'), slot(TODAY, '11:00', 60, 'closed'), slot(TODAY, '12:00', 60, 'free')],
        },
        { date: TOMORROW, slots: [slot(TOMORROW, '09:00', 60, 'booked'), slot(TOMORROW, '10:00', 60, 'free')] },
      ],
    },
  ],
};

export const STATUS_OK = {
  customerId: 'u1',
  firstName: 'Mario',
  lastName: 'Rossi',
  birthDate: '1990-05-17',
  email: 'mario@example.com',
  phone: '+393331234567',
  locale: 'it',
  status: 'active',
  card: { id: 'c1', number: 'ABCDEF1234', status: 'active', blockReason: null },
  activeStrikes: [],
  eligibility: { eligible: true },
  openDebt: { fineCents: 0, lateCancellationCents: 0, totalCents: 0, bookingIds: [] },
  deletionDebtCents: null,
};

export function bookingView(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    courtId: TENNIS_ID,
    courtName: 'Tennis 1',
    startsAt: rome(TOMORROW, '10:00'),
    endsAt: rome(TOMORROW, '11:00'),
    state: 'active',
    paymentState: 'due',
    priceCents: 1200,
    cancellation: 'free',
    ...overrides,
  };
}
