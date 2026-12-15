import { localDateTime } from '@palle/shared';
import type { BoardDay } from './types';

/** Un tratto libero di un campo (M1): da `start` a `end`, con gli inizi prenotabili che cadono dentro. */
export interface FreeGap {
  start: string;
  end: string;
  starts: string[];
}

export interface DayFrame {
  open: number;
  close: number;
}

/** Inizio e fine della giornata di apertura come millisecondi. */
export function dayFrame(date: string, hours: { open: string; close: string }): DayFrame {
  return {
    open: localDateTime(date, hours.open.slice(0, 5)).getTime(),
    close: localDateTime(date, hours.close.slice(0, 5)).getTime(),
  };
}

/** Posizione di un istante sulla corsia, in percentuale (0 all'apertura, 100 alla chiusura), limitata alla giornata. */
export function percentOf(instant: string | number, frame: DayFrame): number {
  const ms = typeof instant === 'number' ? instant : new Date(instant).getTime();
  const clamped = Math.min(Math.max(ms, frame.open), frame.close);
  return ((clamped - frame.open) / (frame.close - frame.open)) * 100;
}

/**
 * I tratti liberi di un giorno dopo `now`: gli spazi tra le parti occupate, con gli inizi liberi che il server ha
 * calcolato (la regola resta una sola, nel pacchetto condiviso). Un tratto senza inizi non è prenotabile e non compare.
 */
export function freeGaps(day: BoardDay, frame: DayFrame, now: number): FreeGap[] {
  const busy = [...day.busy]
    .map((b) => ({ start: new Date(b.startsAt).getTime(), end: new Date(b.endsAt).getTime() }))
    .sort((a, b) => a.start - b.start);
  const gaps: Array<{ start: number; end: number }> = [];
  let cursor = Math.max(frame.open, now);
  for (const interval of busy) {
    if (interval.start > cursor) gaps.push({ start: cursor, end: Math.min(interval.start, frame.close) });
    cursor = Math.max(cursor, interval.end);
  }
  if (cursor < frame.close) gaps.push({ start: cursor, end: frame.close });
  const starts = day.starts.map((s) => new Date(s).getTime());
  return gaps
    .map((gap) => ({
      start: new Date(gap.start).toISOString(),
      end: new Date(gap.end).toISOString(),
      starts: starts.filter((s) => s >= gap.start && s < gap.end).map((s) => new Date(s).toISOString()),
    }))
    .filter((gap) => gap.starts.length > 0);
}

/** L'inizio del tratto più vicino a un istante cliccato: l'ultimo inizio non dopo il clic, altrimenti il primo. */
export function nearestStart(gap: FreeGap, clicked: number): string {
  const before = gap.starts.filter((s) => new Date(s).getTime() <= clicked);
  return before.at(-1) ?? gap.starts[0] ?? gap.start;
}
