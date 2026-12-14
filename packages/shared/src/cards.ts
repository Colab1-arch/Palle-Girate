import { DateTime } from 'luxon';
import { TIME_ZONE } from './time.js';

// Giorni prima della scadenza da cui il cliente vede l'avviso.
export const CARD_EXPIRY_WARNING_DAYS = 30;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function day(date: string): DateTime {
  const parsed = DATE_RE.test(date) ? DateTime.fromISO(date, { zone: TIME_ZONE }) : null;
  if (!parsed?.isValid) throw new RangeError(`Data non valida: "${date}"`);
  return parsed;
}

function iso(value: DateTime): string {
  const date = value.toISODate();
  if (date === null) throw new RangeError('Data non valida');
  return date;
}

// Ultimo giorno di validità: lo stesso giorno dell'anno dopo, meno un giorno. Chi comincia il 29 febbraio
// ha come «stesso giorno» il 28 febbraio dell'anno dopo e vale fino a quel giorno compreso.
export function cardValidUntil(validFrom: string): string {
  const start = day(validFrom);
  const nextYear = start.plus({ years: 1 });
  return iso(start.month === 2 && start.day === 29 ? nextYear : nextYear.minus({ days: 1 }));
}

export function isCardExpired(validUntil: string, today: string): boolean {
  return day(today) > day(validUntil);
}

// Una tessera non scaduta si allunga di un anno dalla fine; una scaduta riparte da oggi.
export function renewCardValidity(
  current: { validFrom: string; validUntil: string },
  today: string,
): { validFrom: string; validUntil: string } {
  if (isCardExpired(current.validUntil, today)) {
    return { validFrom: iso(day(today)), validUntil: cardValidUntil(today) };
  }
  return { validFrom: current.validFrom, validUntil: iso(day(current.validUntil).plus({ years: 1 })) };
}

export function cardExpiresSoon(validUntil: string, today: string): boolean {
  if (isCardExpired(validUntil, today)) return false;
  return day(validUntil).diff(day(today), 'days').days <= CARD_EXPIRY_WARNING_DAYS;
}
