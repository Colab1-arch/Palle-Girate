import { TIME_ZONE } from '@palle/shared';

/** Date, orari, prezzi e durate nella lingua dell'utente, sempre in fuso Europe/Rome. */
export interface Formatters {
  time: (instant: string) => string;
  range: (startsAt: string, endsAt: string) => string;
  /** Giorno per esteso di un istante, per esempio «martedì 20 ottobre». */
  dayOfInstant: (instant: string) => string;
  /** Giorno per esteso di una data locale `YYYY-MM-DD`. */
  dayOfDate: (date: string) => string;
  /** Giorno breve di una data locale `YYYY-MM-DD`, per i pulsanti: «mar 20 ott». */
  dayShort: (date: string) => string;
  price: (cents: number) => string;
  /** Prezzo senza centesimi quando è intero («60 €»), per targhette e scelte. */
  priceShort: (cents: number) => string;
  /** Durata breve, per esempio «90 min». */
  minutes: (minutes: number) => string;
  /** Data numerica di una data locale `YYYY-MM-DD`, per esempio «13/12/2027». */
  shortDate: (date: string) => string;
  /** Durata, per esempio «2 ore» o «90 minuti». */
  duration: (minutes: number) => string;
  days: (count: number) => string;
}

function unit(lng: string, name: 'minute' | 'hour' | 'day', value: number): string {
  return new Intl.NumberFormat(lng, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
}

/** Una data locale (senza ora) come istante a mezzogiorno UTC: a Roma resta sempre lo stesso giorno. */
function noonOf(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function createFormatters(lng: string): Formatters {
  const timeFormat = new Intl.DateTimeFormat(lng, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TIME_ZONE });
  const dayLong = new Intl.DateTimeFormat(lng, { weekday: 'long', day: 'numeric', month: 'long', timeZone: TIME_ZONE });
  const dayShort = new Intl.DateTimeFormat(lng, { weekday: 'short', day: 'numeric', month: 'short', timeZone: TIME_ZONE });
  const dayNumeric = new Intl.DateTimeFormat(lng, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TIME_ZONE });
  const euro = new Intl.NumberFormat(lng, { style: 'currency', currency: 'EUR' });
  const euroWhole = new Intl.NumberFormat(lng, { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const shortMinutes = new Intl.NumberFormat(lng, { style: 'unit', unit: 'minute', unitDisplay: 'short' });
  const time = (instant: string) => timeFormat.format(new Date(instant));
  return {
    time,
    range: (startsAt, endsAt) => `${time(startsAt)}–${time(endsAt)}`,
    dayOfInstant: (instant) => dayLong.format(new Date(instant)),
    dayOfDate: (date) => dayLong.format(noonOf(date)),
    dayShort: (date) => dayShort.format(noonOf(date)),
    shortDate: (date) => dayNumeric.format(noonOf(date)),
    price: (cents) => euro.format(cents / 100),
    priceShort: (cents) => (cents % 100 === 0 ? euroWhole.format(cents / 100) : euro.format(cents / 100)),
    minutes: (minutes) => shortMinutes.format(minutes),
    duration: (minutes) => (minutes % 60 === 0 ? unit(lng, 'hour', minutes / 60) : unit(lng, 'minute', minutes)),
    days: (count) => unit(lng, 'day', count),
  };
}

/** Data locale di Roma (`YYYY-MM-DD`) di un istante. */
export function romeDate(instant: string): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TIME_ZONE }).format(new Date(instant));
}
