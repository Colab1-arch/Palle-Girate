import { describe, expect, it } from 'vitest';

describe('fuso orario dei test', () => {
  it('non è quello di Roma: così un codice che dipende dall\'orologio locale fallisce subito', () => {
    // A gennaio Roma è UTC+1 (offset -60); New York è UTC-5 (offset 300).
    expect(new Date(2026, 0, 1, 12).getTimezoneOffset()).not.toBe(-60);
    expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).not.toBe(-120);
  });
});
