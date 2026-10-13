import { DateTime } from 'luxon';
import { TIME_ZONE } from './time.js';

export interface BookingRules {
  cancellationWindowMinutes: number;
  bookingHorizonDays: number;
  maxActiveBookings: number;
  strikeBlockThreshold: number;
}

export const DEFAULT_RULES: Readonly<BookingRules> = {
  cancellationWindowMinutes: 120,
  bookingHorizonDays: 14,
  maxActiveBookings: 3,
  strikeBlockThreshold: 2,
};

export type CancellationKind = 'free' | 'late' | 'not_allowed';

const MINUTE_MS = 60_000;

export function classifyCancellation(startsAt: Date, now: Date, rules: BookingRules): CancellationKind {
  const remaining = startsAt.getTime() - now.getTime();
  if (remaining >= rules.cancellationWindowMinutes * MINUTE_MS) return 'free';
  if (remaining > 0) return 'late';
  return 'not_allowed';
}

export function canModify(startsAt: Date, now: Date, rules: BookingRules): boolean {
  return classifyCancellation(startsAt, now, rules) === 'free';
}

export function horizonEnd(now: Date, rules: BookingRules): Date {
  return DateTime.fromJSDate(now, { zone: TIME_ZONE }).plus({ days: rules.bookingHorizonDays }).toJSDate();
}

export function isWithinHorizon(startsAt: Date, now: Date, rules: BookingRules): boolean {
  return startsAt.getTime() > now.getTime() && startsAt.getTime() <= horizonEnd(now, rules).getTime();
}
