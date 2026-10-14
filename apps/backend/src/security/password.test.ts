import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, generateTemporaryPassword, hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('hash Argon2id verificabile, mai uguale alla password', async () => {
    const hash = await hashPassword('Corretta-Cavallo-9');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,(?:t=2,p=1|p=1,t=2)\$/);
    expect(await verifyPassword(hash, 'Corretta-Cavallo-9')).toBe(true);
    expect(await verifyPassword(hash, 'corretta-cavallo-9')).toBe(false);
    expect(await verifyPassword('non-un-hash', 'x')).toBe(false);
  });

  it('politica: lunghezza, password comuni, login contenuto', () => {
    expect(checkPasswordPolicy('corta')).toBe('TOO_SHORT');
    expect(checkPasswordPolicy('x'.repeat(129))).toBe('TOO_LONG');
    expect(checkPasswordPolicy('password123')).toBe('TOO_COMMON');
    expect(checkPasswordPolicy('aaaaaaaaaaaa')).toBe('TOO_COMMON');
    expect(checkPasswordPolicy('Mario.Rossi-2026', 'mario.rossi')).toBe('CONTAINS_LOGIN');
    expect(checkPasswordPolicy('Tennis sul lago 7')).toBeNull();
    expect(checkPasswordPolicy('Tennis sul lago 7', 'a@x.it')).toBeNull();
    expect(checkPasswordPolicy('Tennis sul lago 7', '@x.it')).toBeNull();
  });

  it('password temporanee: 16 caratteri, senza caratteri ambigui, diverse ogni volta', () => {
    const all = new Set(Array.from({ length: 200 }, generateTemporaryPassword));
    expect(all.size).toBe(200);
    for (const p of all) {
      expect(p).toMatch(/^[a-hjkmnp-zA-HJ-NP-Z2-9]{16}$/);
      expect(checkPasswordPolicy(p)).toBeNull();
    }
  });
});
