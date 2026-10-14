import { argon2id, hash, verify } from 'argon2';
import { randomInt } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { COMMON_PASSWORDS } from './common-passwords.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
const HASH_OPTIONS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
const TEMP_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type PasswordProblem = 'TOO_SHORT' | 'TOO_LONG' | 'TOO_COMMON' | 'CONTAINS_LOGIN';

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, HASH_OPTIONS);
}

/** false anche se l'hash è malformato: non deve mai lanciare durante il login. */
export async function verifyPassword(passwordHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}

export function checkPasswordPolicy(plain: string, login?: string): PasswordProblem | null {
  if (plain.length < PASSWORD_MIN_LENGTH) return 'TOO_SHORT';
  if (plain.length > PASSWORD_MAX_LENGTH) return 'TOO_LONG';
  const lower = plain.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || new Set(lower).size <= 2) return 'TOO_COMMON';
  const loginLower = login?.trim().toLowerCase();
  if (loginLower && loginLower.length >= 3 && lower.includes(loginLower.split('@')[0] ?? loginLower)) return 'CONTAINS_LOGIN';
  return null;
}

export function assertPasswordPolicy(plain: string, login?: string): void {
  const problem = checkPasswordPolicy(plain, login);
  if (problem) throw new DomainError('WEAK_PASSWORD', 'Password non accettabile', { problem });
}

export function generateTemporaryPassword(): string {
  let out = '';
  for (let i = 0; i < 16; i++) out += TEMP_ALPHABET.charAt(randomInt(TEMP_ALPHABET.length));
  return out;
}
