import { describe, expect, it } from 'vitest';
import { rome } from '../test/fixtures';
import { dayFrame, freeGaps, nearestStart, percentOf } from './timeline';

const DAY = '2026-10-19';
const frame = dayFrame(DAY, { open: '08:00', close: '23:00' });
const at = (time: string) => rome(DAY, time);
const every15 = (from: string, to: string) => {
  const out: string[] = [];
  for (let ms = new Date(at(from)).getTime(); ms <= new Date(at(to)).getTime(); ms += 15 * 60_000) out.push(new Date(ms).toISOString());
  return out;
};

describe('tabellone: posizioni e tratti liberi (M1)', () => {
  it('posizione in percentuale sulla giornata 8–23', () => {
    expect(percentOf(at('08:00'), frame)).toBe(0);
    expect(percentOf(at('23:00'), frame)).toBe(100);
    expect(percentOf(at('15:30'), frame)).toBe(50);
    expect(percentOf(at('07:00'), frame)).toBe(0);
  });

  it('i tratti liberi stanno tra le parti occupate e dopo adesso, con i loro inizi', () => {
    const day = {
      date: DAY,
      busy: [
        { startsAt: at('12:00'), endsAt: at('13:00'), status: 'booked' as const },
        { startsAt: at('21:00'), endsAt: at('23:00'), status: 'closed' as const },
      ],
      starts: [...every15('10:15', '11:00'), ...every15('13:00', '20:00')],
    };
    const gaps = freeGaps(day, frame, new Date(at('10:05')).getTime());
    expect(gaps.map((g) => [g.start, g.end])).toEqual([[at('10:05'), at('12:00')], [at('13:00'), at('21:00')]]);
    expect(gaps[0]?.starts[0]).toBe(at('10:15'));
    expect(gaps[0]?.starts.at(-1)).toBe(at('11:00'));
  });

  it('un buco senza inizi possibili non è un tratto libero', () => {
    const day = {
      date: DAY,
      busy: [
        { startsAt: at('08:00'), endsAt: at('10:00'), status: 'booked' as const },
        { startsAt: at('10:30'), endsAt: at('23:00'), status: 'booked' as const },
      ],
      starts: [],
    };
    expect(freeGaps(day, frame, new Date(at('07:00')).getTime())).toEqual([]);
  });

  it('il clic sceglie l\'ultimo inizio non dopo il punto cliccato', () => {
    const gap = { start: at('13:00'), end: at('21:00'), starts: every15('13:00', '20:00') };
    expect(nearestStart(gap, new Date(at('17:40')).getTime())).toBe(at('17:30'));
    expect(nearestStart(gap, new Date(at('12:00')).getTime())).toBe(at('13:00'));
  });
});
