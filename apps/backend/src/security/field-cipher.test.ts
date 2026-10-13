import { describe, expect, it } from 'vitest';
import { createFieldCipher, parseKeyRing } from './field-cipher.js';

const key = (byte: number) => Buffer.alloc(32, byte).toString('base64');
const CTX = 'customers.phone_enc';

describe('parseKeyRing', () => {
  it('legge più chiavi', () => {
    const ring = parseKeyRing(`1:${key(1)}, 2:${key(2)}`);
    expect([...ring.keys()]).toEqual(['1', '2']);
  });

  it('rifiuta formati e lunghezze non validi', () => {
    expect(() => parseKeyRing('')).toThrow();
    expect(() => parseKeyRing('senza-separatore')).toThrow();
    expect(() => parseKeyRing(`1:${Buffer.alloc(16).toString('base64')}`)).toThrow(/32 byte/);
    expect(() => parseKeyRing(`1:${key(1)},1:${key(2)}`)).toThrow(/duplicat/);
    expect(() => parseKeyRing(`id-con-trattino:${key(1)}`)).toThrow();
  });
});

describe('FieldCipher', () => {
  const cipher = createFieldCipher(parseKeyRing(`1:${key(1)}`), '1');

  it('cifra e decifra', () => {
    const payload = cipher.encrypt('+39 333 1234567', CTX);
    expect(payload).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(payload).not.toContain('333');
    expect(cipher.decrypt(payload, CTX)).toBe('+39 333 1234567');
  });

  it('due cifrature dello stesso testo sono diverse (IV casuale)', () => {
    expect(cipher.encrypt('abc', CTX)).not.toBe(cipher.encrypt('abc', CTX));
  });

  it('il contesto (AAD) lega il dato alla sua colonna', () => {
    const payload = cipher.encrypt('abc', CTX);
    expect(() => cipher.decrypt(payload, 'telegram_links.chat_id_enc')).toThrow();
  });

  it('rileva le manomissioni', () => {
    const [v, iv, ct, tag] = cipher.encrypt('abc', CTX).split(':') as [string, string, string, string];
    const flipped = Buffer.from(ct, 'base64');
    flipped[0] = (flipped[0] ?? 0) ^ 0xff;
    expect(() => cipher.decrypt([v, iv, flipped.toString('base64'), tag].join(':'), CTX)).toThrow();
    expect(() => cipher.decrypt([v, iv, ct, Buffer.alloc(8).toString('base64')].join(':'), CTX)).toThrow();
    expect(() => cipher.decrypt('non-cifrato', CTX)).toThrow();
  });

  it('dopo la rotazione legge le chiavi vecchie e cifra con la nuova', () => {
    const old = cipher.encrypt('abc', CTX);
    const rotated = createFieldCipher(parseKeyRing(`1:${key(1)},2:${key(2)}`), '2');
    expect(rotated.decrypt(old, CTX)).toBe('abc');
    expect(rotated.isCurrent(old)).toBe(false);
    const fresh = rotated.encrypt('abc', CTX);
    expect(fresh.startsWith('v2:')).toBe(true);
    expect(rotated.isCurrent(fresh)).toBe(true);
  });

  it('chiave sconosciuta o chiave attiva mancante', () => {
    const other = createFieldCipher(parseKeyRing(`9:${key(9)}`), '9');
    expect(() => other.decrypt(cipher.encrypt('abc', CTX), CTX)).toThrow(/non disponibile/);
    expect(() => createFieldCipher(parseKeyRing(`1:${key(1)}`), '2')).toThrow();
  });
});
