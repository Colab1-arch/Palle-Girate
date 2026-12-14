import { describe, expect, it } from 'vitest';
import {
  CARD_EXPIRY_WARNING_DAYS,
  cardExpiresSoon,
  cardValidUntil,
  isCardExpired,
  renewCardValidity,
} from './cards.js';

describe('cardValidUntil', () => {
  it('vale fino al giorno prima dello stesso giorno dell\'anno dopo', () => {
    expect(cardValidUntil('2026-12-14')).toBe('2027-12-13');
  });

  it('dal 1° marzo vale fino al 29 febbraio di un anno bisestile', () => {
    expect(cardValidUntil('2027-03-01')).toBe('2028-02-29');
  });

  it('dal 29 febbraio vale fino al 28 febbraio dell\'anno dopo', () => {
    expect(cardValidUntil('2028-02-29')).toBe('2029-02-28');
  });

  it('rifiuta una data non valida', () => {
    expect(() => cardValidUntil('2026-13-01')).toThrow(RangeError);
  });
});

describe('renewCardValidity', () => {
  const current = { validFrom: '2026-12-14', validUntil: '2027-12-13' };

  it('una tessera non scaduta si allunga di un anno dalla fine', () => {
    expect(renewCardValidity(current, '2027-06-01')).toEqual({ validFrom: '2026-12-14', validUntil: '2028-12-13' });
  });

  it('l\'ultimo giorno di validità la tessera non è ancora scaduta', () => {
    expect(renewCardValidity(current, '2027-12-13')).toEqual({ validFrom: '2026-12-14', validUntil: '2028-12-13' });
  });

  it('una tessera scaduta riparte da oggi', () => {
    expect(renewCardValidity(current, '2028-01-10')).toEqual({ validFrom: '2028-01-10', validUntil: '2029-01-09' });
  });
});

describe('isCardExpired', () => {
  it('l\'ultimo giorno vale, il giorno dopo è scaduta', () => {
    expect(isCardExpired('2027-12-13', '2027-12-13')).toBe(false);
    expect(isCardExpired('2027-12-13', '2027-12-14')).toBe(true);
  });
});

describe('cardExpiresSoon', () => {
  it('avvisa da 30 giorni prima', () => {
    expect(CARD_EXPIRY_WARNING_DAYS).toBe(30);
    expect(cardExpiresSoon('2027-12-13', '2027-11-13')).toBe(true);
  });

  it('il cambio dell\'ora legale non sposta il conteggio dei giorni', () => {
    // Dal 13 ottobre al 12 novembre 2027 ci sono 30 giorni, a cavallo della fine dell'ora legale (31 ottobre).
    expect(cardExpiresSoon('2027-11-12', '2027-10-13')).toBe(true);
    expect(cardExpiresSoon('2027-11-12', '2027-10-12')).toBe(false);
  });

  it('31 giorni prima non avvisa', () => {
    expect(cardExpiresSoon('2027-12-13', '2027-11-12')).toBe(false);
  });

  it('una tessera già scaduta non "scade presto"', () => {
    expect(cardExpiresSoon('2027-12-13', '2027-12-14')).toBe(false);
  });
});
