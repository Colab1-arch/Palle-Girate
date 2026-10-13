import { describe, expect, it } from 'vitest';
import { CARD_NUMBER_RE, generateCardNumber } from './card-number.js';

describe('generateCardNumber', () => {
  it('10 caratteri Crockford base32, senza I, L, O, U', () => {
    for (let i = 0; i < 500; i++) {
      const n = generateCardNumber();
      expect(n).toMatch(CARD_NUMBER_RE);
      expect(n).not.toMatch(/[ILOU]/);
    }
  });

  it('non si ripete in 10.000 estrazioni', () => {
    const seen = new Set(Array.from({ length: 10_000 }, generateCardNumber));
    expect(seen.size).toBe(10_000);
  });
});
