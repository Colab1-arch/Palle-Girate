import { describe, expect, it } from 'vitest';
import { activeCourts, priceSummary, sportColumns, type SportColumn } from './board';
import type { BoardCourt, SlotStatus } from './types';

const DATE = '2026-10-21';
const T = ['2026-10-21T08:00:00Z', '2026-10-21T09:00:00Z', '2026-10-21T10:00:00Z'];

/** Un campo con una fascia oraria per ogni stato dato, a partire dalle 08:00. */
function court(name: string, sport: string, statuses: SlotStatus[], priceCents = 1200, date = DATE): BoardCourt {
  return {
    courtId: `id-${name}`,
    name,
    sport,
    slotMinutes: 60,
    priceCents,
    days: [
      {
        date,
        slots: statuses.map((status, i) => {
          const startsAt = T[i];
          if (startsAt === undefined) throw new Error('più stati che orari di inizio');
          return { startsAt, endsAt: T[i + 1] ?? '2026-10-21T11:00:00Z', status };
        }),
      },
    ],
  };
}

/** La prima colonna del risultato; fallisce se non ce n'è. */
function firstColumn(courts: BoardCourt[], date: string): SportColumn {
  const [first] = sportColumns(courts, date);
  if (!first) throw new Error('nessuna colonna');
  return first;
}

describe('sportColumns', () => {
  it("raggruppa per sport nell'ordine calcio, tennis, canestro, bocce e salta gli sport senza campi", () => {
    const columns = sportColumns(
      [court('Bocce 1', 'bocce', ['free']), court('Tennis 1', 'tennis', ['free']), court('Calcio 1', 'calcio', ['free'])],
      DATE,
    );
    expect(columns.map((c) => c.sport)).toEqual(['calcio', 'tennis', 'bocce']);
  });

  it('due campi liberi alla stessa ora: stato free e freeCourts in ordine di nome', () => {
    const column = firstColumn([court('Tennis 2', 'tennis', ['free']), court('Tennis 1', 'tennis', ['free'])], DATE);
    expect(column.courts.map((c) => c.name)).toEqual(['Tennis 1', 'Tennis 2']);
    expect(column.rows).toHaveLength(1);
    expect(column.rows[0]?.status).toBe('free');
    expect(column.rows[0]?.freeCourts.map((c) => c.name)).toEqual(['Tennis 1', 'Tennis 2']);
    expect(column.slotMinutes).toBe(60);
  });

  it('i nomi con numeri si ordinano per valore: Tennis 2 prima di Tennis 10', () => {
    const column = firstColumn([court('Tennis 10', 'tennis', ['free']), court('Tennis 2', 'tennis', ['free'])], DATE);
    expect(column.courts.map((c) => c.name)).toEqual(['Tennis 2', 'Tennis 10']);
    expect(column.rows[0]?.freeCourts.map((c) => c.name)).toEqual(['Tennis 2', 'Tennis 10']);
  });

  it('un campo libero e uno prenotato: free con un solo campo', () => {
    const column = firstColumn([court('Tennis 1', 'tennis', ['booked']), court('Tennis 2', 'tennis', ['free'])], DATE);
    expect(column.rows[0]?.status).toBe('free');
    expect(column.rows[0]?.freeCourts.map((c) => c.name)).toEqual(['Tennis 2']);
  });

  it('tutti prenotati: booked; tutti chiusi: closed; uno chiuso e uno prenotato: booked', () => {
    const column = firstColumn(
      [court('Tennis 1', 'tennis', ['booked', 'closed', 'closed']), court('Tennis 2', 'tennis', ['booked', 'closed', 'booked'])],
      DATE,
    );
    expect(column.rows.map((r) => r.status)).toEqual(['booked', 'closed', 'booked']);
    expect(column.rows.every((r) => r.freeCourts.length === 0)).toBe(true);
  });

  it('le fasce passate non compaiono', () => {
    const column = firstColumn([court('Tennis 1', 'tennis', ['past', 'past', 'free']), court('Tennis 2', 'tennis', ['past', 'past', 'booked'])], DATE);
    expect(column.rows.map((r) => r.startsAt)).toEqual([T[2]]);
  });

  it('prezzi diversi: minPriceCents è il minore e samePrice è false', () => {
    const diff = firstColumn([court('Tennis 1', 'tennis', ['free'], 1500), court('Tennis 2', 'tennis', ['free'], 1200)], DATE);
    expect(diff.minPriceCents).toBe(1200);
    expect(diff.samePrice).toBe(false);
    const same = firstColumn([court('Tennis 1', 'tennis', ['free']), court('Tennis 2', 'tennis', ['free'])], DATE);
    expect(same.minPriceCents).toBe(1200);
    expect(same.samePrice).toBe(true);
  });

  it('un campo senza quel giorno non rompe il raggruppamento', () => {
    const column = firstColumn([court('Tennis 1', 'tennis', ['free']), court('Tennis 2', 'tennis', ['free'], 1200, '2026-10-22')], DATE);
    expect(column.rows).toHaveLength(1);
    expect(column.rows[0]?.freeCourts.map((c) => c.name)).toEqual(['Tennis 1']);
  });
});

describe('priceSummary', () => {
  it('il minore dei prezzi e se sono tutti uguali', () => {
    expect(priceSummary([{ priceCents: 1500 }, { priceCents: 1200 }])).toEqual({ minPriceCents: 1200, samePrice: false });
    expect(priceSummary([{ priceCents: 1200 }, { priceCents: 1200 }])).toEqual({ minPriceCents: 1200, samePrice: true });
  });
});

describe('activeCourts', () => {
  const courts = [court('Tennis 1', 'tennis', ['free']), court('Tennis 2', 'tennis', ['free'])];

  it('tiene solo i campi attivi secondo le informazioni pubbliche', () => {
    const info = [
      { courtId: 'id-Tennis 1', active: true },
      { courtId: 'id-Tennis 2', active: false },
    ];
    expect(activeCourts(courts, info).map((c) => c.name)).toEqual(['Tennis 1']);
  });

  it('finché le informazioni non sono arrivate tiene tutti i campi', () => {
    expect(activeCourts(courts, undefined)).toHaveLength(2);
  });
});
