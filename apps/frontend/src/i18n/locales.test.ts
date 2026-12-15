import { readdirSync, readFileSync } from 'node:fs';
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

/** Percorsi dei file sorgente (non di test) sotto una cartella. */
function sourceFiles(dir: string): string[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- cartelle dei sorgenti del frontend, scelte dal test
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.'))
    .map((entry) => resolve(entry.parentPath, entry.name));
}

describe('namespace staff', () => {
  const staffKeys = new Set(flatten(resources.it.staff));

  it('esiste in italiano', () => {
    expect(staffKeys.size).toBeGreaterThan(0);
  });

  it('non contiene testi vuoti', () => {
    for (const text of strings(resources.it.staff)) expect(text.trim()).not.toBe('');
  });

  it('ha ogni chiave usata come testo fisso dal gestionale', () => {
    const files = [
      ...sourceFiles(resolve(import.meta.dirname, '../pages/staff')),
      resolve(import.meta.dirname, '../components/ConfirmDialog.tsx'),
    ];
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- file dei sorgenti del frontend elencati sopra
    const used = files.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/\bt\('([A-Za-z0-9_.]+)'/g)].map((m) => m[1] ?? ''));
    expect(used.length).toBeGreaterThan(100);
    expect([...new Set(used)].filter((key) => !staffKeys.has(key))).toEqual([]);
  });

  it('ha le chiavi scelte in base ai dati (stati, motivi, ruoli, lingue, menu)', () => {
    const prefixed = (prefix: string, names: readonly string[]) => names.map((name) => `${prefix}.${name}`);
    const dynamic = [
      ...prefixed('booking.state', ['active', 'cancelled', 'late_cancelled', 'closure_cancelled']),
      ...prefixed('booking.payment', ['due', 'paid', 'unpaid_strike', 'waived', 'none']),
      ...prefixed('booking.kind', ['standard', 'special']),
      ...prefixed('card.status', ['pending', 'active', 'blocked', 'replaced', 'deactivated', 'none']),
      ...prefixed('card.reason', ['lost', 'other']),
      ...prefixed('customer.status', ['active', 'deletion_pending', 'anonymized']),
      ...prefixed('customer.cannotBook', ['ACCOUNT_NOT_ACTIVE', 'CARD_NOT_ACTIVE', 'STRIKE_BLOCKED']),
      ...['free', 'late', 'admin'].flatMap((way) => ['Due', 'Paid'].flatMap((paid) => prefixed(`cancel.${way}${paid}`, ['title', 'text']))),
      ...prefixed('detail.movement', ['payment', 'refund']),
      ...prefixed('role', ['reception', 'admin']),
      ...prefixed('locales', LOCALES),
      ...prefixed('menu', ['agenda', 'search', 'newCustomer', 'special', 'closure', 'unpaid', 'refunds', 'prices', 'hours', 'accounts']),
      ...prefixed('accounts.status', ['active', 'disabled']),
    ];
    expect(dynamic.filter((key) => !staffKeys.has(key))).toEqual([]);
  });
});
