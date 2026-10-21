import type { BoardCourt, BoardSlot } from './types';

export type SportKey = 'calcio' | 'tennis' | 'canestro' | 'bocce';

/** Ordine di presentazione degli sport sulla bacheca. */
export const SPORT_ORDER: readonly SportKey[] = ['calcio', 'tennis', 'canestro', 'bocce'];

export type RowStatus = 'free' | 'booked' | 'closed';

export interface SportRow {
  startsAt: string;
  endsAt: string;
  status: RowStatus;
  /** Campi liberi a quell'ora, in ordine di nome: il primo è quello che l'app propone. */
  freeCourts: BoardCourt[];
}

export interface SportColumn {
  sport: SportKey;
  /** In ordine di nome. */
  courts: BoardCourt[];
  minPriceCents: number;
  /** Vero se tutti i campi dello sport costano uguale. */
  samePrice: boolean;
  slotMinutes: number;
  /** Senza le fasce «past», in ordine di inizio. */
  rows: SportRow[];
}

/** Il prezzo da mostrare per uno sport: il minore dei suoi campi e se costano tutti uguale («da X €» altrimenti). */
export function priceSummary(courts: ReadonlyArray<{ priceCents: number }>): { minPriceCents: number; samePrice: boolean } {
  const prices = courts.map((c) => c.priceCents);
  const minPriceCents = Math.min(...prices);
  return { minPriceCents, samePrice: prices.every((p) => p === minPriceCents) };
}

/**
 * Solo i campi attivi: la disponibilità pubblica restituisce anche quelli non attivi (con tutte le fasce chiuse),
 * mentre l'attivazione la dicono le informazioni pubbliche. Finché queste non sono arrivate si tengono tutti.
 */
export function activeCourts(
  courts: readonly BoardCourt[],
  info: ReadonlyArray<{ courtId: string; active: boolean }> | undefined,
): BoardCourt[] {
  if (!info) return [...courts];
  const active = new Set(info.filter((c) => c.active).map((c) => c.courtId));
  return courts.filter((c) => active.has(c.courtId));
}

function byName(a: BoardCourt, b: BoardCourt): number {
  return a.name.localeCompare(b.name, 'it', { numeric: true });
}

/** Libero se lo è almeno un campo, altrimenti prenotato se lo è almeno uno, altrimenti chiuso. */
function rowStatus(freeCount: number, bookedCount: number): RowStatus {
  if (freeCount > 0) return 'free';
  return bookedCount > 0 ? 'booked' : 'closed';
}

function buildRows(courts: BoardCourt[], date: string): SportRow[] {
  const byStart = new Map<string, { endsAt: string; slots: Array<{ court: BoardCourt; slot: BoardSlot }> }>();
  for (const court of courts) {
    const day = court.days.find((d) => d.date === date);
    if (!day) continue;
    for (const slot of day.slots) {
      if (slot.status === 'past') continue;
      // I campi di uno sport condividono la griglia: l'ora di fine è quella della prima fascia trovata.
      const entry = byStart.get(slot.startsAt) ?? { endsAt: slot.endsAt, slots: [] };
      entry.slots.push({ court, slot });
      byStart.set(slot.startsAt, entry);
    }
  }
  return [...byStart.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([startsAt, { endsAt, slots }]) => {
      const freeCourts = slots.filter((s) => s.slot.status === 'free').map((s) => s.court);
      const bookedCount = slots.filter((s) => s.slot.status === 'booked').length;
      return { startsAt, endsAt, status: rowStatus(freeCourts.length, bookedCount), freeCourts };
    });
}

/** Le fasce di un giorno raggruppate per sport, nell'ordine di `SPORT_ORDER`; gli sport senza campi sono omessi. */
export function sportColumns(courts: readonly BoardCourt[], date: string): SportColumn[] {
  const columns: SportColumn[] = [];
  for (const sport of SPORT_ORDER) {
    const sportCourts = courts.filter((c) => c.sport === sport).sort(byName);
    const first = sportCourts[0];
    if (!first) continue;
    columns.push({
      sport,
      courts: sportCourts,
      ...priceSummary(sportCourts),
      slotMinutes: first.slotMinutes,
      rows: buildRows(sportCourts, date),
    });
  }
  return columns;
}
