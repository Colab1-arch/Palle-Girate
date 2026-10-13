import { describe, expect, it } from 'vitest';
import {
  type Slot,
  assertValidOpeningHours,
  consecutiveSlots,
  findSlot,
  localDateOf,
  localDateTime,
  slotsForDay,
} from './slots.js';

const HOURS = { open: '08:00', close: '23:00' };
const iso = (d: Date) => d.toISOString();
/** Accesso per indice senza asserzioni non-null: fallisce con un errore chiaro se manca. */
const at = (slots: Slot[], index: number): Slot => {
  const slot = slots[index];
  if (!slot) throw new Error(`Nessuna fascia all'indice ${index}`);
  return slot;
};

describe('slotsForDay', () => {
  it('calcio: 10 fasce da 90 minuti, l\'ultima termina alle 23:00', () => {
    const slots = slotsForDay('2026-11-02', 90, HOURS);
    expect(slots).toHaveLength(10);
    expect(iso(at(slots, 0).startsAt)).toBe('2026-11-02T07:00:00.000Z'); // 08:00 CET
    expect(iso(at(slots, 9).startsAt)).toBe('2026-11-02T20:30:00.000Z'); // 21:30 CET
    expect(iso(at(slots, 9).endsAt)).toBe('2026-11-02T22:00:00.000Z'); // 23:00 CET
  });

  it('altri campi: 15 fasce da 60 minuti', () => {
    const slots = slotsForDay('2026-11-02', 60, HOURS);
    expect(slots).toHaveLength(15);
    expect(iso(at(slots, 14).startsAt)).toBe('2026-11-02T21:00:00.000Z'); // 22:00 CET
    expect(iso(at(slots, 14).endsAt)).toBe('2026-11-02T22:00:00.000Z');
  });

  it('cambio d\'ora: la prima fascia resta alle 08:00 locali', () => {
    expect(iso(at(slotsForDay('2026-03-28', 60, HOURS), 0).startsAt)).toBe('2026-03-28T07:00:00.000Z'); // CET
    expect(iso(at(slotsForDay('2026-03-29', 60, HOURS), 0).startsAt)).toBe('2026-03-29T06:00:00.000Z'); // CEST
    expect(iso(at(slotsForDay('2026-10-24', 60, HOURS), 0).startsAt)).toBe('2026-10-24T06:00:00.000Z'); // CEST
    expect(iso(at(slotsForDay('2026-10-25', 60, HOURS), 0).startsAt)).toBe('2026-10-25T07:00:00.000Z'); // CET
    expect(slotsForDay('2026-03-29', 90, HOURS)).toHaveLength(10);
    expect(slotsForDay('2026-10-25', 60, HOURS)).toHaveLength(15);
  });

  it('orari personalizzati: 09:00-22:00 dà 8 fasce da calcio', () => {
    const slots = slotsForDay('2026-11-02', 90, { open: '09:00', close: '22:00' });
    expect(slots).toHaveLength(8);
    expect(iso(at(slots, 7).endsAt)).toBe('2026-11-02T20:00:00.000Z'); // 21:00 CET
  });

  it('accetta il formato HH:MM:SS restituito da PostgreSQL', () => {
    expect(slotsForDay('2026-11-02', 60, { open: '08:00:00', close: '23:00:00' })).toHaveLength(15);
  });

  it('rifiuta date e orari non validi', () => {
    expect(() => {
      slotsForDay('2026-13-01', 60, HOURS);
    }).toThrow(RangeError);
    expect(() => {
      slotsForDay('02/11/2026', 60, HOURS);
    }).toThrow(RangeError);
    expect(() => {
      slotsForDay('2026-11-02', 0, HOURS);
    }).toThrow(RangeError);
    expect(() => {
      assertValidOpeningHours({ open: '23:00', close: '08:00' });
    }).toThrow(RangeError);
    expect(() => {
      assertValidOpeningHours({ open: '8:00', close: '23:00' });
    }).toThrow(RangeError);
    expect(() => {
      assertValidOpeningHours({ open: '08:00', close: '24:00' });
    }).toThrow(RangeError);
  });
});

describe('findSlot', () => {
  it('riconosce solo gli inizi sulla griglia', () => {
    expect(findSlot(localDateTime('2026-11-03', '18:00'), 60, HOURS)).not.toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '18:30'), 60, HOURS)).toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '22:00'), 60, HOURS)).not.toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '23:00'), 60, HOURS)).toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '21:30'), 90, HOURS)).not.toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '22:00'), 90, HOURS)).toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '07:00'), 60, HOURS)).toBeNull();
  });

  it('restituisce la fine corretta', () => {
    const slot = findSlot(localDateTime('2026-11-03', '18:30'), 90, HOURS);
    expect(slot && iso(slot.endsAt)).toBe('2026-11-03T19:00:00.000Z'); // 20:00 CET
  });

  it('un istante non valido non è una fascia', () => {
    expect(findSlot(new Date(Number.NaN), 60, HOURS)).toBeNull();
  });
});

describe('consecutiveSlots', () => {
  it('unisce fasce consecutive dentro la giornata', () => {
    const span = consecutiveSlots(localDateTime('2026-11-03', '20:00'), 60, HOURS, 3);
    expect(span && iso(span.endsAt)).toBe('2026-11-03T22:00:00.000Z'); // 23:00 CET
  });

  it('rifiuta intervalli che escono dalla giornata o non partono sulla griglia', () => {
    expect(consecutiveSlots(localDateTime('2026-11-03', '20:00'), 60, HOURS, 4)).toBeNull();
    expect(consecutiveSlots(localDateTime('2026-11-03', '20:30'), 60, HOURS, 1)).toBeNull();
    expect(consecutiveSlots(localDateTime('2026-11-03', '20:00'), 60, HOURS, 0)).toBeNull();
  });

  it('giornata intera di calcio: 10 fasce', () => {
    const span = consecutiveSlots(localDateTime('2026-11-03', '08:00'), 90, HOURS, 10);
    expect(span && [iso(span.startsAt), iso(span.endsAt)]).toEqual([
      '2026-11-03T07:00:00.000Z',
      '2026-11-03T22:00:00.000Z',
    ]);
  });
});

describe('localDateOf / localDateTime', () => {
  it('converte in data locale di Roma', () => {
    expect(localDateOf(new Date('2026-11-02T23:30:00Z'))).toBe('2026-11-03');
    expect(iso(localDateTime('2026-07-01', '08:00'))).toBe('2026-07-01T06:00:00.000Z');
  });

  it('rifiuta valori non validi', () => {
    expect(() => {
      localDateTime('2026-02-30', '08:00');
    }).toThrow(RangeError);
    expect(() => {
      localDateTime('2026-02-01', '25:00');
    }).toThrow(RangeError);
  });
});
