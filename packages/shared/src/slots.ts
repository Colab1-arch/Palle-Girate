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

export function consecutiveSlots(
  startsAt: Date,
  slotMinutes: number,
  hours: OpeningHours,
  count: number,
): Slot | null {
  if (Number.isNaN(startsAt.getTime()) || !Number.isInteger(count) || count < 1) return null;
  const day = slotsForDay(localDateOf(startsAt), slotMinutes, hours);
  const index = day.findIndex((s) => s.startsAt.getTime() === startsAt.getTime());
  const first = day[index];
  const last = day[index + count - 1];
  if (index < 0 || !first || !last) return null;
  return { startsAt: first.startsAt, endsAt: last.endsAt };
}

export function findSlot(startsAt: Date, slotMinutes: number, hours: OpeningHours): Slot | null {
  return consecutiveSlots(startsAt, slotMinutes, hours, 1);
}
