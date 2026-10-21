import { localDateTime } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { rome, TODAY, TOMORROW } from '../test/fixtures';
import { agendaEntry } from '../test/staffFixtures';
import { blockPosition, daySummary, dayWindow, hourTicks, nowPosition, splitEntries } from './agenda';
import type { AgendaEntry } from './staffTypes';

function entry(overrides: Partial<AgendaEntry> = {}): AgendaEntry {
  return agendaEntry(overrides) as unknown as AgendaEntry;
}

// Giornata delle fixture: 09:00–22:00, 13 ore.
const OPEN = localDateTime(TODAY, '09:00');
const CLOSE = localDateTime(TODAY, '22:00');

describe('daySummary', () => {
  it('conta le attive, somma il da incassare di attive e tardive e conta le non pagate', () => {
    const entries = [
      entry({ bookingId: 'a', paymentState: 'due', priceCents: 1800 }),
      entry({ bookingId: 'b', paymentState: 'paid', priceCents: 1800 }),
      entry({ bookingId: 'c', state: 'late_cancelled', paymentState: 'due', priceCents: 1200 }),
    ];
    expect(daySummary(entries)).toEqual({ bookings: 2, toCollectCents: 3000, unpaid: 0 });
  });

  it('una prenotazione non pagata (strike) conta tra le non pagate e nel da incassare', () => {
    const entries = [entry({ bookingId: 'a', paymentState: 'unpaid_strike', priceCents: 1200 }), entry({ bookingId: 'b', paymentState: 'waived' })];
    expect(daySummary(entries)).toEqual({ bookings: 2, toCollectCents: 1200, unpaid: 1 });
  });

  it('una giornata vuota dà tre zeri', () => {
    expect(daySummary([])).toEqual({ bookings: 0, toCollectCents: 0, unpaid: 0 });
  });
});

describe('splitEntries', () => {
  it('mette le cancellazioni tardive in un elenco a parte, fuori dal calendario', () => {
    const active = entry({ bookingId: 'a' });
    const late = entry({ bookingId: 'l', state: 'late_cancelled' });
    expect(splitEntries([active, late])).toEqual({ calendar: [active], lateCancelled: [late] });
  });
});

describe('blockPosition', () => {
  it('posiziona un\'ora in proporzione alla giornata di 13 ore', () => {
    const pos = blockPosition({ startsAt: rome(TODAY, '10:00'), endsAt: rome(TODAY, '11:00') }, OPEN, CLOSE);
    expect(pos.topPct).toBeCloseTo(7.692, 3);
    expect(pos.heightPct).toBeCloseTo(7.692, 3);
  });

  it('un\'ora e mezza è alta una volta e mezza un\'ora', () => {
    const pos = blockPosition({ startsAt: rome(TODAY, '09:00'), endsAt: rome(TODAY, '10:30') }, OPEN, CLOSE);
    expect(pos.topPct).toBe(0);
    expect(pos.heightPct).toBeCloseTo(11.538, 3);
  });

  it('taglia ai bordi della giornata i blocchi che ne escono', () => {
    const before = blockPosition({ startsAt: rome(TODAY, '08:00'), endsAt: rome(TODAY, '10:00') }, OPEN, CLOSE);
    expect(before.topPct).toBe(0);
    expect(before.heightPct).toBeCloseTo(7.692, 3);
    const after = blockPosition({ startsAt: rome(TODAY, '21:00'), endsAt: rome(TODAY, '23:00') }, OPEN, CLOSE);
    expect(after.topPct + after.heightPct).toBeCloseTo(100, 6);
  });
});

describe('nowPosition', () => {
  it('fuori dalla giornata non c\'è linea', () => {
    expect(nowPosition(new Date(rome(TODAY, '08:59')), OPEN, CLOSE)).toBeNull();
    expect(nowPosition(new Date(rome(TODAY, '22:00')), OPEN, CLOSE)).toBeNull();
  });

  it('a metà giornata la linea è a metà', () => {
    expect(nowPosition(new Date(rome(TODAY, '15:30')), OPEN, CLOSE)).toBe(50);
  });
});

describe('dayWindow', () => {
  it('usa gli orari di apertura del giorno', () => {
    const bounds = dayWindow(TODAY, { open: '09:00', close: '22:00' }, []);
    expect(bounds.open.toISOString()).toBe(rome(TODAY, '09:00'));
    expect(bounds.close.toISOString()).toBe(rome(TODAY, '22:00'));
  });

  it('si allarga alle ore intere che contengono una prenotazione fuori orario', () => {
    const early = entry({ startsAt: rome(TODAY, '07:30'), endsAt: rome(TODAY, '08:30') });
    const late = entry({ startsAt: rome(TODAY, '22:00'), endsAt: rome(TODAY, '23:30') });
    const bounds = dayWindow(TODAY, { open: '09:00', close: '22:00' }, [early, late]);
    expect(bounds.open.toISOString()).toBe(rome(TODAY, '07:00'));
    expect(bounds.close.toISOString()).toBe(rome(TOMORROW, '00:00'));
  });

  it('senza orari usa le ore intere delle prenotazioni', () => {
    const bounds = dayWindow(TODAY, null, [entry({ startsAt: rome(TODAY, '10:30'), endsAt: rome(TODAY, '12:00') })]);
    expect(bounds.open.toISOString()).toBe(rome(TODAY, '10:00'));
    expect(bounds.close.toISOString()).toBe(rome(TODAY, '12:00'));
  });
});

describe('hourTicks', () => {
  it('mette una tacca ogni ora dall\'apertura alla chiusura', () => {
    const ticks = hourTicks(OPEN, CLOSE);
    expect(ticks).toHaveLength(14);
    expect(ticks[0]?.toISOString()).toBe(rome(TODAY, '09:00'));
    expect(ticks.at(-1)?.toISOString()).toBe(rome(TODAY, '22:00'));
  });
});
