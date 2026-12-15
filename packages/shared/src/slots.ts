import { DateTime } from 'luxon';
import { TIME_ZONE } from './time.js';

export interface OpeningHours {
  open: string;
  close: string;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function minutesOfDay(time: string): number {
  const match = TIME_RE.exec(time);
  if (!match) throw new RangeError(`Orario non valido: "${time}"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function localDay(date: string): DateTime {
  const day = DATE_RE.test(date) ? DateTime.fromISO(date, { zone: TIME_ZONE }) : null;
  if (!day?.isValid) throw new RangeError(`Data non valida: "${date}"`);
  return day;
}

function atMinute(day: DateTime, minute: number): Date {
  return day
    .set({ hour: Math.floor(minute / 60), minute: minute % 60, second: 0, millisecond: 0 })
    .toJSDate();
}

export function assertValidOpeningHours(hours: OpeningHours): void {
  if (minutesOfDay(hours.open) >= minutesOfDay(hours.close)) {
    throw new RangeError('L\'apertura deve precedere la chiusura');
  }
}

export function slotsForDay(date: string, slotMinutes: number, hours: OpeningHours): Slot[] {
  assertValidOpeningHours(hours);
  if (!Number.isInteger(slotMinutes) || slotMinutes <= 0) {
    throw new RangeError(`Durata fascia non valida: ${slotMinutes}`);
  }
  const day = localDay(date);
  const open = minutesOfDay(hours.open);
  const close = minutesOfDay(hours.close);
  const slots: Slot[] = [];
  for (let start = open; start + slotMinutes <= close; start += slotMinutes) {
    slots.push({ startsAt: atMinute(day, start), endsAt: atMinute(day, start + slotMinutes) });
  }
  return slots;
}

export function localDateOf(instant: Date): string {
  const date = DateTime.fromJSDate(instant, { zone: TIME_ZONE }).toISODate();
  if (date === null) throw new RangeError('Istante non valido');
  return date;
}

export function localDateTime(date: string, time: string): Date {
  return atMinute(localDay(date), minutesOfDay(time));
}

/** M1: gli inizi cadono sui quarti d'ora (spec §9). */
export const QUARTER_MINUTES = 15;

function minuteOfLocalDay(instant: Date): { date: string; minute: number } | null {
  if (Number.isNaN(instant.getTime())) return null;
  const local = DateTime.fromJSDate(instant, { zone: TIME_ZONE });
  if (local.second !== 0 || local.millisecond !== 0) return null;
  const date = local.toISODate();
  return date === null ? null : { date, minute: local.hour * 60 + local.minute };
}

/** Tutti gli inizi a un quarto d'ora di una giornata, con la fine entro la chiusura (calcio: ultimo 21:30 con 08–23). */
export function startsForDay(date: string, durationMinutes: number, hours: OpeningHours): Slot[] {
  assertValidOpeningHours(hours);
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw new RangeError(`Durata non valida: ${durationMinutes}`);
  }
  const day = localDay(date);
  const open = minutesOfDay(hours.open);
  const close = minutesOfDay(hours.close);
  const first = Math.ceil(open / QUARTER_MINUTES) * QUARTER_MINUTES;
  const starts: Slot[] = [];
  for (let start = first; start + durationMinutes <= close; start += QUARTER_MINUTES) {
    starts.push({ startsAt: atMinute(day, start), endsAt: atMinute(day, start + durationMinutes) });
  }
  return starts;
}

/**
 * Intervallo a durata libera (prenotazione con etichetta): inizio e fine sui quarti d'ora dello stesso giorno, almeno
 * un quarto d'ora, dentro l'orario di apertura.
 */
export function quarterRange(startsAt: Date, endsAt: Date, hours: OpeningHours): Slot | null {
  assertValidOpeningHours(hours);
  const start = minuteOfLocalDay(startsAt);
  const end = minuteOfLocalDay(endsAt);
  if (!start || !end || start.date !== end.date) return null;
  if (start.minute % QUARTER_MINUTES !== 0 || end.minute % QUARTER_MINUTES !== 0) return null;
  if (start.minute < minutesOfDay(hours.open) || end.minute > minutesOfDay(hours.close)) return null;
  if (end.minute - start.minute < QUARTER_MINUTES) return null;
  return { startsAt, endsAt };
}

/** `count` durate standard di fila da un inizio a un quarto d'ora (serie ricorrenti). */
export function consecutiveSlots(
  startsAt: Date,
  slotMinutes: number,
  hours: OpeningHours,
  count: number,
): Slot | null {
  if (Number.isNaN(startsAt.getTime()) || !Number.isInteger(count) || count < 1) return null;
  if (!Number.isInteger(slotMinutes) || slotMinutes <= 0) return null;
  const endsAt = new Date(startsAt.getTime() + count * slotMinutes * 60_000);
  return quarterRange(startsAt, endsAt, hours);
}

/** Una partita di durata standard che inizia a un quarto d'ora e finisce entro la chiusura (M1). */
export function findSlot(startsAt: Date, slotMinutes: number, hours: OpeningHours): Slot | null {
  return consecutiveSlots(startsAt, slotMinutes, hours, 1);
}

/** Prezzo proposto in proporzione alla tariffa della durata standard, arrotondato al centesimo (tennis 3 h 30 = 63 €). */
export function proportionalPriceCents(priceCents: number, slotMinutes: number, minutes: number): number {
  if (slotMinutes <= 0 || minutes <= 0) return 0;
  return Math.round((priceCents * minutes) / slotMinutes);
}
