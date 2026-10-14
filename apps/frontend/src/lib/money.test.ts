import { describe, expect, it } from 'vitest';
import { centsToEuroText, parseEuroToCents } from './money';

describe('parseEuroToCents', () => {
  it.each([
    ['12,50', 1250],
    ['12.50', 1250],
    ['12,5', 1250],
    ['12.5', 1250],
    ['12', 1200],
    ['12.', 1200],
    ['12,', 1200],
    [',50', 50],
    ['.5', 50],
    ['0,05', 5],
    ['0', 0],
    ['1.234,50', 123450],
    ['1.234.567,00', null],
    ['  7,00  ', 700],
    ['999.999,99', 99999999],
  ])('«%s» vale %s centesimi', (text, expected) => {
    expect(parseEuroToCents(text)).toBe(expected);
  });

  it.each(['', '   ', ',', '.', 'abc', '12,505', '12,5,0', '1,2,3', '-5', '+5', '12 €', '€12', '1.23,50', '1.2345,00', '1e3', '12,5a', '1000000'])(
    '«%s» non è un importo valido',
    (text) => {
      expect(parseEuroToCents(text)).toBeNull();
    },
  );

  it('«1.234» senza virgola è ambiguo: lo rifiuta invece di indovinare', () => {
    expect(parseEuroToCents('1.234')).toBeNull();
  });
});

describe('centsToEuroText', () => {
  it.each([
    [1250, '12,50'],
    [5, '0,05'],
    [0, '0,00'],
    [123450, '1234,50'],
  ])('%s centesimi diventano «%s»', (cents, expected) => {
    expect(centsToEuroText(cents)).toBe(expected);
  });

  it('il testo ottenuto rientra nella stessa cifra', () => {
    expect(parseEuroToCents(centsToEuroText(123450))).toBe(123450);
  });
});
