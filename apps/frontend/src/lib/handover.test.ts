import { describe, expect, it } from 'vitest';
import { handoverSearch, readHandover } from './handover';

describe('campo e ora per chi subentra, nell\'indirizzo', () => {
  it('legge l\'ora nello stesso formato delle ore libere, comunque l\'abbia scritta il server', () => {
    const params = new URLSearchParams({ campo: 'c1', dalle: '2026-12-15T09:15:00+00:00' });
    expect(readHandover(params)).toEqual({ courtId: 'c1', startsAt: '2026-12-15T09:15:00.000Z' });
  });

  it('senza campo o con un\'ora non valida non porta niente', () => {
    expect(readHandover(new URLSearchParams({ dalle: '2026-12-15T09:15:00.000Z' }))).toBeNull();
    expect(readHandover(new URLSearchParams({ campo: 'c1', dalle: 'domani' }))).toBeNull();
  });

  it('scrive e rilegge la stessa scelta', () => {
    const handover = { courtId: 'c1', startsAt: '2026-12-15T09:15:00.000Z' };
    expect(readHandover(new URLSearchParams(handoverSearch(handover)))).toEqual(handover);
    expect(handoverSearch(null)).toBe('');
  });
});
