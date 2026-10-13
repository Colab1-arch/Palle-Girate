import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 10;

export const CARD_NUMBER_RE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** 50 bit di entropia da CSPRNG: casuale, non indovinabile, leggibile a voce. */
export function generateCardNumber(): string {
  let out = '';
  for (let i = 0; i < LENGTH; i++) out += ALPHABET.charAt(randomInt(ALPHABET.length));
  return out;
}
