import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  canModify,
  classifyCancellation,
  horizonEnd,
  isWithinHorizon,
} from './rules.js';
import { localDateTime } from './slots.js';

const start = localDateTime('2026-11-03', '18:00');
const minutesBefore = (m: number) => new Date(start.getTime() - m * 60_000);

describe('classifyCancellation', () => {
  it('esattamente 2 ore prima è gratuita', () => {
    expect(classifyCancellation(start, minutesBefore(120), DEFAULT_RULES)).toBe('free');
  });

  it('un millisecondo dopo è tardiva', () => {
    expect(classifyCancellation(start, new Date(minutesBefore(120).getTime() + 1), DEFAULT_RULES)).toBe('late');
  });

  it('un minuto prima dell\'inizio è tardiva', () => {
    expect(classifyCancellation(start, minutesBefore(1), DEFAULT_RULES)).toBe('late');
  });

  it('all\'inizio o dopo non è consentita', () => {
    expect(classifyCancellation(start, start, DEFAULT_RULES)).toBe('not_allowed');
    expect(classifyCancellation(start, new Date(start.getTime() + 1), DEFAULT_RULES)).toBe('not_allowed');
  });

  it('rispetta una finestra personalizzata', () => {
    const rules = { ...DEFAULT_RULES, cancellationWindowMinutes: 30 };
    expect(classifyCancellation(start, minutesBefore(30), rules)).toBe('free');
    expect(classifyCancellation(start, minutesBefore(29), rules)).toBe('late');
  });
});

describe('canModify', () => {
  it('coincide con la cancellazione gratuita', () => {
    expect(canModify(start, minutesBefore(120), DEFAULT_RULES)).toBe(true);
    expect(canModify(start, minutesBefore(119), DEFAULT_RULES)).toBe(false);
  });
});

describe('orizzonte di 14 giorni', () => {
  const now = localDateTime('2026-11-02', '10:00');

  it('il limite esatto è incluso, un millisecondo dopo no', () => {
    const limit = horizonEnd(now, DEFAULT_RULES);
    expect(limit.toISOString()).toBe(localDateTime('2026-11-16', '10:00').toISOString());
    expect(isWithinHorizon(limit, now, DEFAULT_RULES)).toBe(true);
    expect(isWithinHorizon(new Date(limit.getTime() + 1), now, DEFAULT_RULES)).toBe(false);
  });

  it('l\'istante attuale e il passato sono esclusi', () => {
    expect(isWithinHorizon(now, now, DEFAULT_RULES)).toBe(false);
    expect(isWithinHorizon(new Date(now.getTime() - 1), now, DEFAULT_RULES)).toBe(false);
  });

  it('a cavallo del cambio d\'ora conta i giorni di calendario locali', () => {
    const before = localDateTime('2026-10-20', '10:00'); // CEST
    expect(horizonEnd(before, DEFAULT_RULES).toISOString()).toBe('2026-11-03T09:00:00.000Z'); // 10:00 CET
  });
});
