/** Conti dell'agenda della reception: numeri del giorno e posizioni dei blocchi nel calendario. */
import { localDateTime } from '@palle/shared';
import { isPayable, type AgendaEntry } from './staffTypes';

const HOUR_MS = 60 * 60_000;

export interface DaySummary {
  bookings: number;
  toCollectCents: number;
  unpaid: number;
}

/** bookings: attive; toCollectCents: somma di isPayable (attive e tardive); unpaid: paymentState 'unpaid_strike'. */
export function daySummary(entries: readonly AgendaEntry[]): DaySummary {
  let bookings = 0;
  let toCollectCents = 0;
  let unpaid = 0;
  for (const entry of entries) {
    if (entry.state === 'active') bookings += 1;
    if (isPayable(entry)) toCollectCents += entry.priceCents;
    if (entry.paymentState === 'unpaid_strike') unpaid += 1;
  }
  return { bookings, toCollectCents, unpaid };
}

/** Le cancellazioni tardive liberano il campo: vanno in un elenco a parte, non nel calendario. */
export function splitEntries(entries: readonly AgendaEntry[]): { calendar: AgendaEntry[]; lateCancelled: AgendaEntry[] } {
  return {
    calendar: entries.filter((e) => e.state !== 'late_cancelled'),
    lateCancelled: entries.filter((e) => e.state === 'late_cancelled'),
  };
}

function clampPct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** Posizione in percentuale dell'altezza della giornata [open, close). Taglia ai bordi i blocchi che escono dalla giornata. */
export function blockPosition(entry: Pick<AgendaEntry, 'startsAt' | 'endsAt'>, open: Date, close: Date): { topPct: number; heightPct: number } {
  const span = close.getTime() - open.getTime();
  const pct = (instant: string) => clampPct(((new Date(instant).getTime() - open.getTime()) / span) * 100);
  const topPct = pct(entry.startsAt);
  return { topPct, heightPct: Math.max(0, pct(entry.endsAt) - topPct) };
}

/** Posizione in percentuale della linea dell'ora attuale; null fuori dalla giornata. */
export function nowPosition(now: Date, open: Date, close: Date): number | null {
  const t = now.getTime();
  if (t < open.getTime() || t >= close.getTime()) return null;
  return ((t - open.getTime()) / (close.getTime() - open.getTime())) * 100;
}

/**
 * Estremi della giornata nel calendario: gli orari di apertura del giorno, allargati alle ore intere
 * che contengono eventuali prenotazioni fuori orario (per esempio dopo un cambio di orari), così nessun blocco sparisce.
 * Senza orari (informazioni non disponibili) bastano le prenotazioni.
 * Roma ha sempre uno scarto di ore intere da UTC: arrotondare all'ora in UTC dà l'ora intera locale.
 */
export function dayWindow(
  date: string,
  hours: { open: string; close: string } | null,
  entries: readonly Pick<AgendaEntry, 'startsAt' | 'endsAt'>[],
): { open: Date; close: Date } {
  let open = hours ? localDateTime(date, hours.open).getTime() : Infinity;
  let close = hours ? localDateTime(date, hours.close).getTime() : -Infinity;
  for (const entry of entries) {
    open = Math.min(open, Math.floor(new Date(entry.startsAt).getTime() / HOUR_MS) * HOUR_MS);
    close = Math.max(close, Math.ceil(new Date(entry.endsAt).getTime() / HOUR_MS) * HOUR_MS);
  }
  return { open: new Date(open), close: new Date(close) };
}

/** Tacche dell'asse delle ore: una ogni ora a partire dall'apertura, senza superare la chiusura. */
export function hourTicks(open: Date, close: Date): Date[] {
  const ticks: Date[] = [];
  for (let t = open.getTime(); t <= close.getTime(); t += HOUR_MS) ticks.push(new Date(t));
  return ticks;
}
