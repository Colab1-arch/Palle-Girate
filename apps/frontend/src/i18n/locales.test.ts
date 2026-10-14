import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@palle/shared';
import { resources } from './resources';

function flatten(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => flatten(child, prefix === '' ? key : `${prefix}.${key}`));
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(strings);
}

function keysOf(lng: (typeof LOCALES)[number]): string[] {
  return flatten(resources[lng].public).sort();
}

describe('namespace public', () => {
  it('ha le stesse chiavi in italiano, inglese, tedesco e francese', () => {
    const reference = keysOf('it');
    expect(reference.length).toBeGreaterThan(30);
    for (const lng of LOCALES) expect(keysOf(lng), lng).toEqual(reference);
  });

  it('non contiene testi vuoti', () => {
    for (const lng of LOCALES) {
      for (const text of strings(resources[lng].public)) expect(text.trim(), lng).not.toBe('');
    }
  });

  it('ha un messaggio di errore per ogni DomainErrorCode e per i codici del trasporto', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../../backend/src/domain/errors.ts'), 'utf8');
    const block = /export type DomainErrorCode =([^;]+);/.exec(source)?.[1] ?? '';
    const domainCodes = [...block.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1] ?? '');
    expect(domainCodes.length).toBeGreaterThan(20);
    const required = [...domainCodes, 'INTERNAL', 'TOO_MANY_REQUESTS', 'INVALID_INPUT', 'NETWORK', 'UNKNOWN'];
    for (const lng of LOCALES) {
      const errors = resources[lng].public.errors as Record<string, string>;
      for (const code of required) expect(errors[code], `${lng}:${code}`).toBeTruthy();
    }
  });

  it('spiega ogni motivo di WEAK_PASSWORD', () => {
    for (const lng of LOCALES) {
      const errors = resources[lng].public.errors as Record<string, string>;
      for (const problem of ['TOO_SHORT', 'TOO_LONG', 'TOO_COMMON', 'CONTAINS_LOGIN', 'SAME_AS_CURRENT']) {
        expect(errors[`WEAK_PASSWORD_${problem}`], `${lng}:${problem}`).toBeTruthy();
      }
    }
  });
});

describe('namespace staff', () => {
  it('esiste in italiano', () => {
    expect(flatten(resources.it.staff).length).toBeGreaterThan(0);
  });
});
