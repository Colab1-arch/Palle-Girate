/** Dati di prova delle API pubbliche e del cliente. Gli orari sono a Roma (ottobre 2026: UTC+2). */

export const TENNIS_ID = '11111111-1111-4111-8111-111111111111';
export const CALCIO_ID = '22222222-2222-4222-8222-222222222222';

export const TODAY = '2026-10-19';
export const TOMORROW = '2026-10-20';

/** Istante ISO di un orario locale di Roma (valido per le date prima del 25 ottobre 2026). */
export function rome(date: string, time: string): string {
  return new Date(`${date}T${time}:00+02:00`).toISOString();
}

/** Gli inizi a un quarto d'ora tra due orari locali compresi (M1). */
export function startsBetween(date: string, from: string, to: string): string[] {
  const out: string[] = [];
  for (let ms = new Date(rome(date, from)).getTime(); ms <= new Date(rome(date, to)).getTime(); ms += 15 * 60_000) out.push(new Date(ms).toISOString());
  return out;
}

export function busy(date: string, from: string, minutes: number, status: 'booked' | 'closed' = 'booked') {
  const startsAt = rome(date, from);
  return { startsAt, endsAt: new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString(), status };
}

export const INFO = {
  hours: { open: '09:00', close: '22:00' },
  rules: { cancellationWindowMinutes: 120, bookingHorizonDays: 14, maxActiveBookings: 3 },
  facilityInfo: {},
  courts: [
    { courtId: TENNIS_ID, name: 'Tennis 1', sport: 'tennis', slotMinutes: 60, active: true, priceCents: 1200 },
    { courtId: CALCIO_ID, name: 'Calcio 1', sport: 'calcio', slotMinutes: 90, active: true, priceCents: 6000 },
  ],
};

/** Adesso sono le 09:40 di oggi a Roma. */
export const NOW = rome(TODAY, '09:40');

/**
 * Oggi sul tennis: prenotato 10–11, chiuso 11–12, poi libero; sul calcio una partita già finita alle 9 e poi libero.
 * Domani: tutto libero. Gli inizi liberi li calcola il server ogni 15 minuti (M1).
 */
export const AVAILABILITY = {
  now: NOW,
  courts: [
    {
      courtId: TENNIS_ID,
      name: 'Tennis 1',
      sport: 'tennis',
      slotMinutes: 60,
      priceCents: 1200,
      days: [
        { date: TODAY, busy: [busy(TODAY, '10:00', 60), busy(TODAY, '11:00', 60, 'closed')], starts: startsBetween(TODAY, '12:00', '21:00') },
        { date: TOMORROW, busy: [], starts: startsBetween(TOMORROW, '09:00', '21:00') },
      ],
    },
    {
      courtId: CALCIO_ID,
      name: 'Calcio 1',
      sport: 'calcio',
      slotMinutes: 90,
      priceCents: 6000,
      days: [
        { date: TODAY, busy: [busy(TODAY, '08:00', 90)], starts: startsBetween(TODAY, '10:30', '20:30') },
        { date: TOMORROW, busy: [], starts: startsBetween(TOMORROW, '09:00', '20:30') },
      ],
    },
  ],
};

/** Tessera attiva dal 14/12/2026 al 13/12/2027, non scaduta. */
export const CARD_VALIDITY = { validFrom: '2026-12-14', validUntil: '2027-12-13', expired: false, expiresSoon: false };

export const STATUS_OK = {
  customerId: 'u1',
  firstName: 'Mario',
  lastName: 'Rossi',
  birthDate: '1990-05-17',
  email: 'mario@example.com',
  phone: '+393331234567',
  locale: 'it',
  status: 'active',
  card: { id: 'c1', number: 'ABCDEF1234', status: 'active', blockReason: null, ...CARD_VALIDITY },
  activeStrikes: [],
  eligibility: { eligible: true },
  openDebt: { fineCents: 0, lateCancellationCents: 0, totalCents: 0, bookingIds: [] },
  paymentReminder: null,
  deletionDebtCents: null,
};

export function bookingView(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    courtId: TENNIS_ID,
    courtName: 'Tennis 1',
    kind: 'standard',
    startsAt: rome(TOMORROW, '10:00'),
    endsAt: rome(TOMORROW, '11:00'),
    state: 'active',
    paymentState: 'due',
    priceCents: 1200,
    cancellation: 'free',
    cancelReason: null,
    adminNote: null,
    adminMove: null,
    ...overrides,
  };
}
