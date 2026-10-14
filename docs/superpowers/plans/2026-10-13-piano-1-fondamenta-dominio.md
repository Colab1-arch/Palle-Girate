# Palle Girate — Piano 1: fondamenta e nucleo di dominio

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** costruire il monorepo, il database PostgreSQL 18 con migrazioni e vincoli, e i servizi di dominio di prenotazioni, chiusure, pagamenti e strike. Tutto deve essere verificato da test su un PostgreSQL reale, compresi i test di concorrenza.

**Architecture:**
- Monorepo con npm workspaces:
  - `packages/shared`: regole pure (fasce orarie, finestra delle 2 ore, orizzonte di 14 giorni, schemi Zod);
  - `apps/backend`: servizi di dominio TypeScript sopra Kysely.
- Le garanzie critiche stanno nel database:
  - vincoli `EXCLUDE` contro le doppie prenotazioni e le fasce sovrapposte;
  - `CHECK` sugli stati;
  - permessi minimi per il ruolo `palle_app`;
  - storico append-only.
- I limiti applicativi (3/14, idoneità, chiusure) si controllano in transazione con lock di riga (`FOR NO KEY UPDATE` sul campo (serializza le prenotazioni per campo, evita deadlock sul vincolo EXCLUDE), `FOR UPDATE` sul cliente).
- Ogni servizio riceve un `ServiceContext` con un orologio iniettato, così i test controllano il tempo.
- Questo piano non prevede né HTTP né frontend: arrivano nei piani 2–4.

**Tech Stack:** Node.js 24, TypeScript 6.0, PostgreSQL 18, Kysely 0.29, pg 8, Luxon 3, Zod 4, Vitest 5, Testcontainers 12, ESLint 10 + typescript-eslint 8 + eslint-plugin-security.

**Spec:** `docs/superpowers/specs/2026-10-13-palle-girate-design.md`

**Piani successivi** (ciascuno con la propria spec di riferimento, la stessa):
- Piano 2: API HTTP Fastify, autenticazione, permessi, CSRF, rate limit, CLI admin, rotazione chiavi.
- Piano 3: outbox, bot Telegram, scheduler dei job, contestazioni, cancellazione dell'account.
- Piano 4: frontend (bacheca, prenotazione, area cliente, gestionale, report ed export).
- Piano 5: Docker completo (backend, frontend, Caddy), backup e ripristino, E2E Playwright, documentazione operativa, hook pre-commit.

## Global Constraints

**Ambiente e strumenti**
- Node.js `>=24.0.0 <25`. Moduli ESM (`"type": "module"`); import relativi con estensione `.js`.
- TypeScript **6.0.3**: typescript-eslint 8.71.2 supporta `typescript >=4.8.4 <6.1.0`, quindi niente TS 7.
- Versioni delle dipendenze fissate esattamente (`save-exact=true`).
- PostgreSQL **18**, immagine `postgres:18-alpine`. Il volume del container si monta su `/var/lib/postgresql` (convenzione delle immagini 18).

**Dati e tempo**
- Chiavi primarie `uuid DEFAULT uuidv7()`.
- Importi in centesimi `integer`, mai `float`.
- Istanti in `timestamptz`. Le fasce si calcolano in `Europe/Rome`.
- Nessun servizio usa `new Date()` o `now()` del DB per la logica: si usa sempre `ctx.now()`.

**Regole di default (spec §2.4, §2.7, D3)**
- Finestra di cancellazione: **120 minuti**; esattamente 2 ore = cancellazione gratuita.
- Orizzonte di prenotazione: **14 giorni**, `starts_at <= now + 14 giorni` (giorni di calendario in `Europe/Rome`).
- Massimo **3** prenotazioni standard attive con `starts_at` in `[now, now + 14 giorni]`.
- Blocco con **2** strike attivi.

**Campi iniziali e apertura (spec §2.1)**
| Nome | Sport | Durata | Prezzo |
|---|---|---|---|
| Calcio | calcio | 90 min | 6000 cent |
| Tennis 1 | tennis | 60 min | 1800 cent |
| Tennis 2 | tennis | 60 min | 1800 cent |
| Canestro | canestro | 60 min | 2500 cent |
| Bocce | bocce | 60 min | 1000 cent |

L'apertura di default è dalle 08:00 alle 23:00.

**D18:** quando un pagamento salda una prenotazione `unpaid_strike` e porta a zero le prenotazioni `unpaid_strike` del cliente, si azzerano **tutti** gli strike attivi, anche quelli manuali. Pagare una prenotazione non in multa non azzera nulla.

**Sicurezza**
- Telefono cifrato con AES-256-GCM, formato `v<keyId>:<iv>:<ciphertext>:<tag>` in base64.
- Il contesto AAD è il nome della colonna (`customers.phone_enc`).
- Il ruolo DB `palle_app` non ha `DELETE` su nessuna tabella e su `audit_log` ha solo `SELECT` e `INSERT`.

**Convenzioni di scrittura**
- Codice e identificatori in inglese; commenti e documentazione in italiano.
- Ogni commit termina con la riga `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

Queste sono le situazioni reali più probabili che la spec implica senza dirle esplicitamente. Ciascuna ha un test nel task indicato:

1. **Istanti di confine.** Esattamente 2 ore prima dell'inizio, esattamente al limite dei 14 giorni e l'ultima fascia che termina alle 23:00 devono comportarsi come dice la spec (gratuita, ammessa, prenotabile). Test nei Task 2, 8 e 11.
2. **Giorni del cambio d'ora** (29/03/2026 e 25/10/2026). Griglia, orizzonte e serie ricorrenti devono restare alle 08:00 locali. Test nei Task 1, 2 e 14.
3. **Prezzo cambiato dopo la prenotazione.** La prenotazione conserva il prezzo vecchio; una nuova prenotazione o una modifica usa quello nuovo. Test nei Task 8 e 11.
4. **Tessera sostituita.** Dopo la sostituzione il cliente resta idoneo con la nuova tessera, e la vecchia non conta. Test nel Task 6.
5. **Server spento per ore.** Il job di fine fascia recupera tutte le prenotazioni scadute in un solo giro e invia la notifica di blocco una volta sola. Test nel Task 13.

---

## Mappa dei file

```
package.json · .npmrc · tsconfig.base.json · eslint.config.js · .env.example · compose.yaml · compose.dev.yaml · README.md
scripts/secrets-scan.mjs
packages/shared/
  package.json · tsconfig.json · tsconfig.build.json · vitest.config.ts
  src/index.ts           # export pubblici
  src/time.ts            # TIME_ZONE
  src/courts.ts          # Sport, durate
  src/slots.ts           # griglia fasce, findSlot, consecutiveSlots, localDateTime
  src/rules.ts           # BookingRules, classifyCancellation, horizonEnd, ...
  src/schemas/customer.ts# schema Zod del profilo cliente
  src/*.test.ts
apps/backend/
  package.json · tsconfig.json · vitest.config.ts
  src/config/env.ts                  # parsing variabili d'ambiente
  src/db/database.ts                 # tipi Kysely delle tabelle
  src/db/connection.ts               # createDb
  src/db/migrate.ts                  # runner migrazioni .sql
  src/db/app-role.ts                 # password del ruolo palle_app
  src/db/seed.ts                     # campi e prezzi iniziali
  src/db/migrations/0001_core.sql
  src/db/migrations/0002_bookings.sql
  src/cli/migrate.ts
  src/security/field-cipher.ts       # AES-256-GCM con key ring
  src/domain/context.ts              # ServiceContext, Actor
  src/domain/authz.ts                # requireStaff, requireAdmin, ...
  src/domain/errors.ts               # DomainError, isPgError
  src/domain/audit.ts                # writeAudit
  src/domain/outbox.ts               # enqueueNotification, TEMPLATES
  src/modules/customers/{repository,eligibility,service}.ts
  src/modules/cards/{card-number,service}.ts
  src/modules/courts/{repository,settings,pricing}.ts
  src/modules/bookings/{repository,constraints,standard,cancel,modify,special,series}.ts
  src/modules/payments/service.ts
  src/modules/closures/service.ts
  src/modules/strikes/{service,end-of-slot}.ts
  src/**/*.test.ts                   # test d'integrazione accanto al codice
  test/global-setup.ts               # container PostgreSQL + DB template
  test/helpers/{db,fixtures,locks}.ts
  test/concurrency/*.test.ts
```

---

### Task 1: Monorepo, strumenti e griglia delle fasce

**Files:**
- Create: `package.json`, `.npmrc`, `tsconfig.base.json`, `eslint.config.js`
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/tsconfig.build.json`, `packages/shared/vitest.config.ts`
- Create: `packages/shared/src/time.ts`, `packages/shared/src/courts.ts`, `packages/shared/src/slots.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/src/slots.test.ts`

**Interfaces:**
- Produces (`@palle/shared`):
  - `TIME_ZONE: 'Europe/Rome'`
  - `type Sport = 'calcio' | 'tennis' | 'canestro' | 'bocce'`, `SLOT_MINUTES: Record<Sport, 60 | 90>`
  - `interface OpeningHours { open: string; close: string }` (`"HH:MM"` o `"HH:MM:SS"`)
  - `interface Slot { startsAt: Date; endsAt: Date }`
  - `assertValidOpeningHours(hours: OpeningHours): void` (lancia `RangeError`)
  - `slotsForDay(date: string, slotMinutes: number, hours: OpeningHours): Slot[]`
  - `findSlot(startsAt: Date, slotMinutes: number, hours: OpeningHours): Slot | null`
  - `consecutiveSlots(startsAt: Date, slotMinutes: number, hours: OpeningHours, count: number): Slot | null` (restituisce l'intervallo complessivo)
  - `localDateOf(instant: Date): string` (`YYYY-MM-DD` in Europe/Rome)
  - `localDateTime(date: string, time: string): Date`

- [ ] **Step 1: Configura il monorepo**

`package.json`:
```json
{
  "name": "palle-girate",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24.0.0 <25" },
  "workspaces": ["packages/*", "apps/*"],
  "scripts": {
    "lint": "eslint .",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "test": "npm run test --workspaces --if-present",
    "secrets:scan": "node scripts/secrets-scan.mjs",
    "verify": "npm run lint && npm run typecheck && npm run test && npm audit --audit-level=high && npm run secrets:scan"
  },
  "devDependencies": {
    "@eslint/js": "10.0.1",
    "@types/node": "24.19.2",
    "eslint": "10.12.0",
    "eslint-plugin-security": "4.2.0",
    "typescript": "6.0.3",
    "typescript-eslint": "8.71.2",
    "vitest": "5.0.4"
  }
}
```

`.npmrc`:
```
engine-strict=true
save-exact=true
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2024",
    "lib": ["ES2024"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "customConditions": ["development"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "sourceMap": true,
    "types": ["node"]
  }
}
```

`eslint.config.js`:
```js
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/dist/**', '**/node_modules/**', '**/coverage/**']),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  security.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Troppi falsi positivi su ogni accesso obj[key]; gli indici sono già tipizzati da TS.
      'security/detect-object-injection': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
```

`packages/shared/package.json`:
```json
{
  "name": "@palle/shared",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": {
      "development": "./src/index.ts",
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "luxon": "3.7.2",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@types/luxon": "3.7.6"
  }
}
```

`packages/shared/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": ["src", "vitest.config.ts"]
}
```

`packages/shared/tsconfig.build.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist", "noEmit": false },
  "include": ["src"],
  "exclude": ["src/**/*.test.ts"]
}
```

`packages/shared/vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
```

Esegui: `npm install`
Atteso: installazione completata, viene creato `package-lock.json` e nessun errore `EBADENGINE`.

- [ ] **Step 2: Scrivi il test della griglia (deve fallire)**

`packages/shared/src/slots.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import {
  assertValidOpeningHours,
  consecutiveSlots,
  findSlot,
  localDateOf,
  localDateTime,
  slotsForDay,
} from './slots.js';

const HOURS = { open: '08:00', close: '23:00' };
const iso = (d: Date) => d.toISOString();

describe('slotsForDay', () => {
  it('calcio: 10 fasce da 90 minuti, l\'ultima termina alle 23:00', () => {
    const slots = slotsForDay('2026-11-02', 90, HOURS);
    expect(slots).toHaveLength(10);
    expect(iso(slots[0]!.startsAt)).toBe('2026-11-02T07:00:00.000Z'); // 08:00 CET
    expect(iso(slots[9]!.startsAt)).toBe('2026-11-02T20:30:00.000Z'); // 21:30 CET
    expect(iso(slots[9]!.endsAt)).toBe('2026-11-02T22:00:00.000Z'); // 23:00 CET
  });

  it('altri campi: 15 fasce da 60 minuti', () => {
    const slots = slotsForDay('2026-11-02', 60, HOURS);
    expect(slots).toHaveLength(15);
    expect(iso(slots[14]!.startsAt)).toBe('2026-11-02T21:00:00.000Z'); // 22:00 CET
    expect(iso(slots[14]!.endsAt)).toBe('2026-11-02T22:00:00.000Z');
  });

  it('cambio d\'ora: la prima fascia resta alle 08:00 locali', () => {
    expect(iso(slotsForDay('2026-03-28', 60, HOURS)[0]!.startsAt)).toBe('2026-03-28T07:00:00.000Z'); // CET
    expect(iso(slotsForDay('2026-03-29', 60, HOURS)[0]!.startsAt)).toBe('2026-03-29T06:00:00.000Z'); // CEST
    expect(iso(slotsForDay('2026-10-24', 60, HOURS)[0]!.startsAt)).toBe('2026-10-24T06:00:00.000Z'); // CEST
    expect(iso(slotsForDay('2026-10-25', 60, HOURS)[0]!.startsAt)).toBe('2026-10-25T07:00:00.000Z'); // CET
    expect(slotsForDay('2026-03-29', 90, HOURS)).toHaveLength(10);
    expect(slotsForDay('2026-10-25', 60, HOURS)).toHaveLength(15);
  });

  it('orari personalizzati: 09:00-22:00 dà 8 fasce da calcio', () => {
    const slots = slotsForDay('2026-11-02', 90, { open: '09:00', close: '22:00' });
    expect(slots).toHaveLength(8);
    expect(iso(slots[7]!.endsAt)).toBe('2026-11-02T20:00:00.000Z'); // 21:00 CET
  });

  it('accetta il formato HH:MM:SS restituito da PostgreSQL', () => {
    expect(slotsForDay('2026-11-02', 60, { open: '08:00:00', close: '23:00:00' })).toHaveLength(15);
  });

  it('rifiuta date e orari non validi', () => {
    expect(() => slotsForDay('2026-13-01', 60, HOURS)).toThrow(RangeError);
    expect(() => slotsForDay('02/11/2026', 60, HOURS)).toThrow(RangeError);
    expect(() => slotsForDay('2026-11-02', 0, HOURS)).toThrow(RangeError);
    expect(() => assertValidOpeningHours({ open: '23:00', close: '08:00' })).toThrow(RangeError);
    expect(() => assertValidOpeningHours({ open: '8:00', close: '23:00' })).toThrow(RangeError);
    expect(() => assertValidOpeningHours({ open: '08:00', close: '24:00' })).toThrow(RangeError);
  });
});

describe('findSlot', () => {
  it('riconosce solo gli inizi sulla griglia', () => {
    expect(findSlot(localDateTime('2026-11-03', '18:00'), 60, HOURS)).not.toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '18:30'), 60, HOURS)).toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '22:00'), 60, HOURS)).not.toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '23:00'), 60, HOURS)).toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '21:30'), 90, HOURS)).not.toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '22:00'), 90, HOURS)).toBeNull();
    expect(findSlot(localDateTime('2026-11-03', '07:00'), 60, HOURS)).toBeNull();
  });

  it('restituisce la fine corretta', () => {
    const slot = findSlot(localDateTime('2026-11-03', '18:30'), 90, HOURS);
    expect(slot && iso(slot.endsAt)).toBe('2026-11-03T19:00:00.000Z'); // 20:00 CET
  });

  it('un istante non valido non è una fascia', () => {
    expect(findSlot(new Date(Number.NaN), 60, HOURS)).toBeNull();
  });
});

describe('consecutiveSlots', () => {
  it('unisce fasce consecutive dentro la giornata', () => {
    const span = consecutiveSlots(localDateTime('2026-11-03', '20:00'), 60, HOURS, 3);
    expect(span && iso(span.endsAt)).toBe('2026-11-03T22:00:00.000Z'); // 23:00 CET
  });

  it('rifiuta intervalli che escono dalla giornata o non partono sulla griglia', () => {
    expect(consecutiveSlots(localDateTime('2026-11-03', '20:00'), 60, HOURS, 4)).toBeNull();
    expect(consecutiveSlots(localDateTime('2026-11-03', '20:30'), 60, HOURS, 1)).toBeNull();
    expect(consecutiveSlots(localDateTime('2026-11-03', '20:00'), 60, HOURS, 0)).toBeNull();
  });

  it('giornata intera di calcio: 10 fasce', () => {
    const span = consecutiveSlots(localDateTime('2026-11-03', '08:00'), 90, HOURS, 10);
    expect(span && [iso(span.startsAt), iso(span.endsAt)]).toEqual([
      '2026-11-03T07:00:00.000Z',
      '2026-11-03T22:00:00.000Z',
    ]);
  });
});

describe('localDateOf / localDateTime', () => {
  it('converte in data locale di Roma', () => {
    expect(localDateOf(new Date('2026-11-02T23:30:00Z'))).toBe('2026-11-03');
    expect(iso(localDateTime('2026-07-01', '08:00'))).toBe('2026-07-01T06:00:00.000Z');
  });

  it('rifiuta valori non validi', () => {
    expect(() => localDateTime('2026-02-30', '08:00')).toThrow(RangeError);
    expect(() => localDateTime('2026-02-01', '25:00')).toThrow(RangeError);
  });
});
```

- [ ] **Step 3: Esegui il test per verificare che fallisca**

Esegui: `npm test -w @palle/shared`
Atteso: FAIL, `Failed to resolve import "./slots.js"`.

- [ ] **Step 4: Implementa**

`packages/shared/src/time.ts`:
```ts
export const TIME_ZONE = 'Europe/Rome';
```

`packages/shared/src/courts.ts`:
```ts
export const SPORTS = ['calcio', 'tennis', 'canestro', 'bocce'] as const;
export type Sport = (typeof SPORTS)[number];

/** Durate fisse delle fasce (non modificabili dalla configurazione, spec §2.1). */
export const SLOT_MINUTES: Readonly<Record<Sport, 60 | 90>> = {
  calcio: 90,
  tennis: 60,
  canestro: 60,
  bocce: 60,
};
```

`packages/shared/src/slots.ts`:
```ts
import { DateTime } from 'luxon';
import { TIME_ZONE } from './time.js';

export interface OpeningHours {
  open: string;
  close: string;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function minutesOfDay(time: string): number {
  const match = TIME_RE.exec(time);
  if (!match) throw new RangeError(`Orario non valido: "${time}"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function localDay(date: string): DateTime {
  const day = DATE_RE.test(date) ? DateTime.fromISO(date, { zone: TIME_ZONE }) : null;
  if (!day?.isValid) throw new RangeError(`Data non valida: "${date}"`);
  return day;
}

function atMinute(day: DateTime, minute: number): Date {
  return day
    .set({ hour: Math.floor(minute / 60), minute: minute % 60, second: 0, millisecond: 0 })
    .toJSDate();
}

export function assertValidOpeningHours(hours: OpeningHours): void {
  if (minutesOfDay(hours.open) >= minutesOfDay(hours.close)) {
    throw new RangeError('L\'apertura deve precedere la chiusura');
  }
}

export function slotsForDay(date: string, slotMinutes: number, hours: OpeningHours): Slot[] {
  assertValidOpeningHours(hours);
  if (!Number.isInteger(slotMinutes) || slotMinutes <= 0) {
    throw new RangeError(`Durata fascia non valida: ${slotMinutes}`);
  }
  const day = localDay(date);
  const open = minutesOfDay(hours.open);
  const close = minutesOfDay(hours.close);
  const slots: Slot[] = [];
  for (let start = open; start + slotMinutes <= close; start += slotMinutes) {
    slots.push({ startsAt: atMinute(day, start), endsAt: atMinute(day, start + slotMinutes) });
  }
  return slots;
}

export function localDateOf(instant: Date): string {
  const date = DateTime.fromJSDate(instant, { zone: TIME_ZONE }).toISODate();
  if (date === null) throw new RangeError('Istante non valido');
  return date;
}

export function localDateTime(date: string, time: string): Date {
  return atMinute(localDay(date), minutesOfDay(time));
}

export function consecutiveSlots(
  startsAt: Date,
  slotMinutes: number,
  hours: OpeningHours,
  count: number,
): Slot | null {
  if (Number.isNaN(startsAt.getTime()) || !Number.isInteger(count) || count < 1) return null;
  const day = slotsForDay(localDateOf(startsAt), slotMinutes, hours);
  const index = day.findIndex((s) => s.startsAt.getTime() === startsAt.getTime());
  const first = day[index];
  const last = day[index + count - 1];
  if (index < 0 || !first || !last) return null;
  return { startsAt: first.startsAt, endsAt: last.endsAt };
}

export function findSlot(startsAt: Date, slotMinutes: number, hours: OpeningHours): Slot | null {
  return consecutiveSlots(startsAt, slotMinutes, hours, 1);
}
```

`packages/shared/src/index.ts`:
```ts
export * from './courts.js';
export * from './slots.js';
export * from './time.js';
```

- [ ] **Step 5: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/shared`
Atteso: PASS, tutti i test di `slots.test.ts`.

Esegui: `npm run typecheck && npm run lint`
Atteso: nessun errore.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json .npmrc tsconfig.base.json eslint.config.js packages/shared
git commit -m "feat(shared): monorepo e griglia delle fasce orarie" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Regole di prenotazione condivise

**Files:**
- Create: `packages/shared/src/rules.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/rules.test.ts`

**Interfaces:**
- Consumes: `TIME_ZONE` (Task 1).
- Produces:
  - `interface BookingRules { cancellationWindowMinutes: number; bookingHorizonDays: number; maxActiveBookings: number; strikeBlockThreshold: number }`
  - `DEFAULT_RULES: BookingRules`
  - `type CancellationKind = 'free' | 'late' | 'not_allowed'`
  - `classifyCancellation(startsAt: Date, now: Date, rules: BookingRules): CancellationKind`
  - `canModify(startsAt: Date, now: Date, rules: BookingRules): boolean`
  - `horizonEnd(now: Date, rules: BookingRules): Date`
  - `isWithinHorizon(startsAt: Date, now: Date, rules: BookingRules): boolean`

- [ ] **Step 1: Scrivi il test (deve fallire)**

`packages/shared/src/rules.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  canModify,
  classifyCancellation,
  horizonEnd,
  isWithinHorizon,
} from './rules.js';
import { localDateTime } from './slots.js';

const start = localDateTime('2026-11-03', '18:00');
const minutesBefore = (m: number) => new Date(start.getTime() - m * 60_000);

describe('classifyCancellation', () => {
  it('esattamente 2 ore prima è gratuita', () => {
    expect(classifyCancellation(start, minutesBefore(120), DEFAULT_RULES)).toBe('free');
  });

  it('un millisecondo dopo è tardiva', () => {
    expect(classifyCancellation(start, new Date(minutesBefore(120).getTime() + 1), DEFAULT_RULES)).toBe('late');
  });

  it('un minuto prima dell\'inizio è tardiva', () => {
    expect(classifyCancellation(start, minutesBefore(1), DEFAULT_RULES)).toBe('late');
  });

  it('all\'inizio o dopo non è consentita', () => {
    expect(classifyCancellation(start, start, DEFAULT_RULES)).toBe('not_allowed');
    expect(classifyCancellation(start, new Date(start.getTime() + 1), DEFAULT_RULES)).toBe('not_allowed');
  });

  it('rispetta una finestra personalizzata', () => {
    const rules = { ...DEFAULT_RULES, cancellationWindowMinutes: 30 };
    expect(classifyCancellation(start, minutesBefore(30), rules)).toBe('free');
    expect(classifyCancellation(start, minutesBefore(29), rules)).toBe('late');
  });
});

describe('canModify', () => {
  it('coincide con la cancellazione gratuita', () => {
    expect(canModify(start, minutesBefore(120), DEFAULT_RULES)).toBe(true);
    expect(canModify(start, minutesBefore(119), DEFAULT_RULES)).toBe(false);
  });
});

describe('orizzonte di 14 giorni', () => {
  const now = localDateTime('2026-11-02', '10:00');

  it('il limite esatto è incluso, un millisecondo dopo no', () => {
    const limit = horizonEnd(now, DEFAULT_RULES);
    expect(limit.toISOString()).toBe(localDateTime('2026-11-16', '10:00').toISOString());
    expect(isWithinHorizon(limit, now, DEFAULT_RULES)).toBe(true);
    expect(isWithinHorizon(new Date(limit.getTime() + 1), now, DEFAULT_RULES)).toBe(false);
  });

  it('l\'istante attuale e il passato sono esclusi', () => {
    expect(isWithinHorizon(now, now, DEFAULT_RULES)).toBe(false);
    expect(isWithinHorizon(new Date(now.getTime() - 1), now, DEFAULT_RULES)).toBe(false);
  });

  it('a cavallo del cambio d\'ora conta i giorni di calendario locali', () => {
    const before = localDateTime('2026-10-20', '10:00'); // CEST
    expect(horizonEnd(before, DEFAULT_RULES).toISOString()).toBe('2026-11-03T09:00:00.000Z'); // 10:00 CET
  });
});
```

- [ ] **Step 2: Esegui il test per verificare che fallisca**

Esegui: `npm test -w @palle/shared`
Atteso: FAIL, `Failed to resolve import "./rules.js"`.

- [ ] **Step 3: Implementa**

`packages/shared/src/rules.ts`:
```ts
import { DateTime } from 'luxon';
import { TIME_ZONE } from './time.js';

export interface BookingRules {
  cancellationWindowMinutes: number;
  bookingHorizonDays: number;
  maxActiveBookings: number;
  strikeBlockThreshold: number;
}

export const DEFAULT_RULES: Readonly<BookingRules> = {
  cancellationWindowMinutes: 120,
  bookingHorizonDays: 14,
  maxActiveBookings: 3,
  strikeBlockThreshold: 2,
};

export type CancellationKind = 'free' | 'late' | 'not_allowed';

const MINUTE_MS = 60_000;

export function classifyCancellation(startsAt: Date, now: Date, rules: BookingRules): CancellationKind {
  const remaining = startsAt.getTime() - now.getTime();
  if (remaining >= rules.cancellationWindowMinutes * MINUTE_MS) return 'free';
  if (remaining > 0) return 'late';
  return 'not_allowed';
}

export function canModify(startsAt: Date, now: Date, rules: BookingRules): boolean {
  return classifyCancellation(startsAt, now, rules) === 'free';
}

export function horizonEnd(now: Date, rules: BookingRules): Date {
  return DateTime.fromJSDate(now, { zone: TIME_ZONE }).plus({ days: rules.bookingHorizonDays }).toJSDate();
}

export function isWithinHorizon(startsAt: Date, now: Date, rules: BookingRules): boolean {
  return startsAt.getTime() > now.getTime() && startsAt.getTime() <= horizonEnd(now, rules).getTime();
}
```

Aggiungi a `packages/shared/src/index.ts`:
```ts
export * from './rules.js';
```

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/shared && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): regole di cancellazione, modifica e orizzonte" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Database: Docker, migrazioni, schema di base, harness di test

**Files:**
- Create: `compose.yaml`, `compose.dev.yaml`, `.env.example`
- Create: `apps/backend/package.json`, `apps/backend/tsconfig.json`, `apps/backend/vitest.config.ts`
- Create: `apps/backend/src/config/env.ts`, `apps/backend/src/db/database.ts`, `apps/backend/src/db/connection.ts`, `apps/backend/src/db/migrate.ts`, `apps/backend/src/db/app-role.ts`, `apps/backend/src/db/seed.ts`, `apps/backend/src/db/migrations/0001_core.sql`, `apps/backend/src/cli/migrate.ts`
- Create: `apps/backend/test/global-setup.ts`, `apps/backend/test/helpers/db.ts`, `apps/backend/test/helpers/fixtures.ts`
- Test: `apps/backend/src/db/schema-core.test.ts`

**Interfaces:**
- Consumes: `Sport` (Task 1).
- Produces:
  - `createDb(connectionString: string, options?: { maxConnections?: number }): Kysely<Database>`
  - `migrateToLatest(db: Kysely<any>): Promise<string[]>`
  - `setAppRolePassword(db: Kysely<any>, password: string): Promise<void>`
  - `seedInitialData(db: Kysely<Database>): Promise<void>`, `INITIAL_COURTS`
  - tipi `Database`, `Locale`, `UserRole`, `CustomerStatus`, `CardStatus`, `JsonColumn`
  - helper di test:
    - `useTestDatabase(): () => TestDatabase`, con `TestDatabase { ownerDb; appDb; name; destroy() }`
    - `rome(local: string): Date`
    - `courtByName(db, name: CourtName)`
    - `insertStaff(db, role): Promise<UserActor>`
    - `expectPgError(promise, code)`

- [ ] **Step 1: Docker Compose e variabili d'ambiente**

`compose.yaml`:
```yaml
name: palle-girate

services:
  db:
    image: postgres:18-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-palle_girate}
      POSTGRES_USER: ${POSTGRES_OWNER_USER:-palle_owner}
      POSTGRES_PASSWORD: ${POSTGRES_OWNER_PASSWORD:?Imposta POSTGRES_OWNER_PASSWORD nel file .env}
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 20

volumes:
  pgdata:
```

`compose.dev.yaml`:
```yaml
# Solo sviluppo: espone il DB sulla macchina locale (mai su tutte le interfacce).
services:
  db:
    ports:
      - "127.0.0.1:${POSTGRES_PORT:-5432}:5432"
```

`.env.example`:
```dotenv
# Copia questo file in .env e sostituisci TUTTI i valori. Il file .env non va mai committato.

# --- Database ---
POSTGRES_DB=palle_girate
POSTGRES_OWNER_USER=palle_owner
POSTGRES_OWNER_PASSWORD=sostituisci-con-password-lunga-e-casuale
POSTGRES_PORT=5432
# Password del ruolo applicativo palle_app (permessi minimi), almeno 16 caratteri.
APP_DB_PASSWORD=sostituisci-con-altra-password-lunga
# Connessione usata dalle migrazioni (ruolo proprietario).
DATABASE_URL_OWNER=postgres://palle_owner:sostituisci-con-password-lunga-e-casuale@127.0.0.1:5432/palle_girate

# --- Cifratura dei dati sensibili (AES-256-GCM) ---
# Formato: id:chiaveBase64[,id:chiaveBase64...]  — ogni chiave deve essere di 32 byte.
# Genera una chiave con: node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
# ATTENZIONE: senza questa chiave i dati cifrati nei backup sono illeggibili. Conservala insieme ai backup.
ENCRYPTION_KEYS=1:sostituisci-con-chiave-base64
ENCRYPTION_ACTIVE_KEY_ID=1
```

- [ ] **Step 2: Pacchetto backend**

`apps/backend/package.json`:
```json
{
  "name": "@palle/backend",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "test": "vitest run",
    "db:migrate": "tsx src/cli/migrate.ts"
  },
  "dependencies": {
    "@palle/shared": "*",
    "kysely": "0.29.6",
    "luxon": "3.7.2",
    "pg": "8.23.1",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@testcontainers/postgresql": "12.2.1",
    "@types/luxon": "3.7.6",
    "@types/pg": "8.23.1",
    "tsx": "4.23.15"
  }
}
```

`apps/backend/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": ["src", "test", "vitest.config.ts"]
}
```

`apps/backend/vitest.config.ts`:
```ts
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@palle/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
```

Esegui: `npm install`
Atteso: installazione completata; `node_modules/@palle/shared` è un link al workspace.

- [ ] **Step 3: Migrazione dello schema di base**

`apps/backend/src/db/migrations/0001_core.sql`:
```sql
-- Schema di base: utenti, clienti, tessere, campi, prezzi, impostazioni, storico, outbox.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Ruolo applicativo a privilegi minimi. La password viene impostata dal comando di migrazione.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'palle_app') THEN
    CREATE ROLE palle_app NOLOGIN;
  END IF;
END
$$;

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  role                 text NOT NULL CHECK (role IN ('customer', 'reception', 'admin')),
  login                citext NOT NULL UNIQUE,
  password_hash        text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  locale               text NOT NULL DEFAULT 'it' CHECK (locale IN ('it', 'en', 'de', 'fr')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
-- Un solo amministratore (spec §2.10).
CREATE UNIQUE INDEX users_single_admin ON users ((true)) WHERE role = 'admin';

CREATE TABLE customers (
  user_id               uuid PRIMARY KEY REFERENCES users (id),
  first_name            text NOT NULL,
  last_name             text NOT NULL,
  birth_date            date,
  email                 citext UNIQUE,
  phone_enc             text,
  status                text NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'deletion_pending', 'anonymized')),
  deletion_requested_at timestamptz,
  anonymized_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_personal_data_present CHECK (
    status = 'anonymized'
    OR (birth_date IS NOT NULL AND email IS NOT NULL AND phone_enc IS NOT NULL)
  )
);

CREATE TABLE cards (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id  uuid NOT NULL REFERENCES customers (user_id),
  number       text NOT NULL UNIQUE CHECK (number ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'active', 'blocked', 'replaced', 'deactivated')),
  block_reason text CHECK (block_reason IN ('lost', 'other')),
  block_note   text,
  activated_at timestamptz,
  activated_by uuid REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cards_block_reason_iff_blocked CHECK ((status = 'blocked') = (block_reason IS NOT NULL))
);
-- Una persona, una tessera valida.
CREATE UNIQUE INDEX cards_one_valid_per_customer ON cards (customer_id)
  WHERE status IN ('pending', 'active', 'blocked');

CREATE TABLE courts (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  sport        text NOT NULL CHECK (sport IN ('calcio', 'tennis', 'canestro', 'bocce')),
  name         text NOT NULL UNIQUE,
  slot_minutes integer NOT NULL,
  active       boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 0,
  -- Durate fisse: 90 minuti per il calcio, 60 per gli altri (spec §2.1).
  CONSTRAINT courts_fixed_duration CHECK (
    (sport = 'calcio' AND slot_minutes = 90) OR (sport <> 'calcio' AND slot_minutes = 60)
  )
);

CREATE TABLE court_prices (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id    uuid NOT NULL REFERENCES courts (id),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 1000000),
  valid_from  timestamptz NOT NULL,
  created_by  uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX court_prices_lookup ON court_prices (court_id, valid_from DESC, id DESC);

CREATE TABLE settings (
  id                          boolean PRIMARY KEY DEFAULT true CHECK (id),
  open_time                   time NOT NULL DEFAULT '08:00',
  close_time                  time NOT NULL DEFAULT '23:00',
  cancellation_window_minutes integer NOT NULL DEFAULT 120 CHECK (cancellation_window_minutes BETWEEN 1 AND 2880),
  booking_horizon_days        integer NOT NULL DEFAULT 14 CHECK (booking_horizon_days BETWEEN 1 AND 60),
  max_active_bookings         integer NOT NULL DEFAULT 3 CHECK (max_active_bookings BETWEEN 1 AND 20),
  strike_block_threshold      integer NOT NULL DEFAULT 2 CHECK (strike_block_threshold BETWEEN 1 AND 10),
  facility_info               jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by                  uuid REFERENCES users (id),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT settings_hours_order CHECK (open_time < close_time)
);
INSERT INTO settings DEFAULT VALUES;

CREATE TABLE audit_log (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  at          timestamptz NOT NULL,
  actor_type  text NOT NULL CHECK (actor_type IN ('user', 'system', 'cli')),
  actor_id    uuid REFERENCES users (id),
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   uuid,
  reason      text,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id);
CREATE INDEX audit_log_at ON audit_log (at DESC);

CREATE TABLE notification_outbox (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  channel       text NOT NULL CHECK (channel IN ('customer', 'staff')),
  user_id       uuid REFERENCES users (id),
  template      text NOT NULL,
  params        jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key    text UNIQUE,
  scheduled_for timestamptz NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  last_error    text,
  sent_at       timestamptz,
  failed_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbox_customer_has_user CHECK (channel = 'staff' OR user_id IS NOT NULL)
);
CREATE INDEX notification_outbox_pending ON notification_outbox (scheduled_for)
  WHERE sent_at IS NULL AND failed_at IS NULL;

-- Privilegi minimi per l'applicazione: nessun DELETE, storico append-only.
GRANT USAGE ON SCHEMA public TO palle_app;
GRANT SELECT, INSERT ON users TO palle_app;
GRANT UPDATE (login, password_hash, must_change_password, status, locale, updated_at) ON users TO palle_app;
GRANT SELECT, INSERT ON customers TO palle_app;
GRANT UPDATE (first_name, last_name, birth_date, email, phone_enc, status, deletion_requested_at, anonymized_at)
  ON customers TO palle_app;
GRANT SELECT, INSERT ON cards TO palle_app;
GRANT UPDATE (status, block_reason, block_note, activated_at, activated_by) ON cards TO palle_app;
GRANT SELECT ON courts TO palle_app;
GRANT UPDATE (name, active, sort_order) ON courts TO palle_app;
GRANT SELECT, INSERT ON court_prices TO palle_app;
GRANT SELECT ON settings TO palle_app;
GRANT UPDATE (open_time, close_time, cancellation_window_minutes, booking_horizon_days, max_active_bookings,
              strike_block_threshold, facility_info, updated_by, updated_at) ON settings TO palle_app;
GRANT SELECT, INSERT ON audit_log TO palle_app;
GRANT SELECT, INSERT ON notification_outbox TO palle_app;
GRANT UPDATE (scheduled_for, attempts, last_error, sent_at, failed_at) ON notification_outbox TO palle_app;
```

- [ ] **Step 4: Tipi, connessione, runner delle migrazioni, seed, CLI**

`apps/backend/src/db/database.ts`:
```ts
import type { Sport } from '@palle/shared';
import type { ColumnType, Generated } from 'kysely';

export type Locale = 'it' | 'en' | 'de' | 'fr';
export type UserRole = 'customer' | 'reception' | 'admin';
export type CustomerStatus = 'active' | 'deletion_pending' | 'anonymized';
export type CardStatus = 'pending' | 'active' | 'blocked' | 'replaced' | 'deactivated';

/** jsonb: letto come oggetto, scritto come stringa JSON (evita la conversione degli array di pg). */
export type JsonColumn = ColumnType<Record<string, unknown>, string | undefined, string>;

export interface UsersTable {
  id: Generated<string>;
  role: UserRole;
  login: string;
  password_hash: string;
  must_change_password: Generated<boolean>;
  status: Generated<'active' | 'disabled'>;
  locale: Generated<Locale>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CustomersTable {
  user_id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  email: string | null;
  phone_enc: string | null;
  status: Generated<CustomerStatus>;
  deletion_requested_at: Date | null;
  anonymized_at: Date | null;
  created_at: Generated<Date>;
}

export interface CardsTable {
  id: Generated<string>;
  customer_id: string;
  number: string;
  status: Generated<CardStatus>;
  block_reason: 'lost' | 'other' | null;
  block_note: string | null;
  activated_at: Date | null;
  activated_by: string | null;
  created_at: Generated<Date>;
}

export interface CourtsTable {
  id: Generated<string>;
  sport: Sport;
  name: string;
  slot_minutes: number;
  active: Generated<boolean>;
  sort_order: Generated<number>;
}

export interface CourtPricesTable {
  id: Generated<string>;
  court_id: string;
  price_cents: number;
  valid_from: Date;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SettingsTable {
  id: Generated<boolean>;
  open_time: Generated<string>;
  close_time: Generated<string>;
  cancellation_window_minutes: Generated<number>;
  booking_horizon_days: Generated<number>;
  max_active_bookings: Generated<number>;
  strike_block_threshold: Generated<number>;
  facility_info: JsonColumn;
  updated_by: string | null;
  updated_at: Generated<Date>;
}

export interface AuditLogTable {
  id: Generated<string>;
  at: Date;
  actor_type: 'user' | 'system' | 'cli';
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  details: JsonColumn;
}

export interface NotificationOutboxTable {
  id: Generated<string>;
  channel: 'customer' | 'staff';
  user_id: string | null;
  template: string;
  params: JsonColumn;
  dedupe_key: string | null;
  scheduled_for: Date;
  attempts: Generated<number>;
  last_error: string | null;
  sent_at: Date | null;
  failed_at: Date | null;
  created_at: Generated<Date>;
}

export interface Database {
  users: UsersTable;
  customers: CustomersTable;
  cards: CardsTable;
  courts: CourtsTable;
  court_prices: CourtPricesTable;
  settings: SettingsTable;
  audit_log: AuditLogTable;
  notification_outbox: NotificationOutboxTable;
}
```

`apps/backend/src/db/connection.ts`:
```ts
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './database.js';

// Le colonne DATE restano stringhe 'YYYY-MM-DD': la conversione di pg in Date userebbe il fuso del server.
const DATE_OID = 1082;
pg.types.setTypeParser(DATE_OID, (value) => value);

export interface DbOptions {
  maxConnections?: number;
}

export function createDb(connectionString: string, options: DbOptions = {}): Kysely<Database> {
  const pool = new pg.Pool({ connectionString, max: options.maxConnections ?? 10 });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
```

`apps/backend/src/db/migrate.ts`:
```ts
import { readdir, readFile } from 'node:fs/promises';
import { Migrator, sql, type Kysely, type Migration, type MigrationProvider } from 'kysely';

const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

/** Ogni file .sql è una migrazione; l'ordine è quello alfabetico del nome (0001_, 0002_, ...). */
class SqlFileMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- cartella costante del pacchetto
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    const migrations: Record<string, Migration> = {};
    for (const file of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- file della cartella costante
      const text = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
      migrations[file.replace(/\.sql$/, '')] = {
        async up(db) {
          await sql.raw(text).execute(db);
        },
      };
    }
    return migrations;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- il migratore lavora su qualsiasi schema
export async function migrateToLatest(db: Kysely<any>): Promise<string[]> {
  const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider() });
  const { error, results } = await migrator.migrateToLatest();
  if (error) throw error instanceof Error ? error : new Error(String(error));
  return (results ?? []).map((r) => r.migrationName);
}
```

`apps/backend/src/db/app-role.ts`:
```ts
import { sql, type Kysely } from 'kysely';

/** Abilita il login del ruolo palle_app con la password del .env (quotata lato server con %L). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- non dipende dallo schema
export async function setAppRolePassword(db: Kysely<any>, password: string): Promise<void> {
  const { rows } = await sql<{ stmt: string }>`
    SELECT format('ALTER ROLE palle_app WITH LOGIN PASSWORD %L', ${password}::text) AS stmt
  `.execute(db);
  const stmt = rows[0]?.stmt;
  if (!stmt) throw new Error('Impossibile preparare la password del ruolo palle_app');
  await sql.raw(stmt).execute(db);
}
```

`apps/backend/src/db/seed.ts`:
```ts
import type { Sport } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from './database.js';

export const INITIAL_COURTS: ReadonlyArray<{
  name: string;
  sport: Sport;
  slotMinutes: 60 | 90;
  priceCents: number;
}> = [
  { name: 'Calcio', sport: 'calcio', slotMinutes: 90, priceCents: 6000 },
  { name: 'Tennis 1', sport: 'tennis', slotMinutes: 60, priceCents: 1800 },
  { name: 'Tennis 2', sport: 'tennis', slotMinutes: 60, priceCents: 1800 },
  { name: 'Canestro', sport: 'canestro', slotMinutes: 60, priceCents: 2500 },
  { name: 'Bocce', sport: 'bocce', slotMinutes: 60, priceCents: 1000 },
];

const INITIAL_PRICE_FROM = new Date('2000-01-01T00:00:00Z');

/** Idempotente: inserisce campi e prezzi solo se non esiste ancora nessun campo. */
export async function seedInitialData(db: Kysely<Database>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const existing = await trx.selectFrom('courts').select('id').limit(1).executeTakeFirst();
    if (existing) return;
    for (const [index, court] of INITIAL_COURTS.entries()) {
      const { id } = await trx
        .insertInto('courts')
        .values({ name: court.name, sport: court.sport, slot_minutes: court.slotMinutes, sort_order: index + 1 })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('court_prices')
        .values({ court_id: id, price_cents: court.priceCents, valid_from: INITIAL_PRICE_FROM })
        .execute();
    }
  });
}
```

`apps/backend/src/config/env.ts`:
```ts
import { z } from 'zod';

const migrateEnvSchema = z.object({
  DATABASE_URL_OWNER: z.string().regex(/^postgres(ql)?:\/\//, 'Deve essere un URL postgres://'),
  APP_DB_PASSWORD: z.string().min(16, 'APP_DB_PASSWORD deve avere almeno 16 caratteri'),
});

export type MigrateEnv = z.infer<typeof migrateEnvSchema>;

export function parseMigrateEnv(env: NodeJS.ProcessEnv = process.env): MigrateEnv {
  return migrateEnvSchema.parse(env);
}

/** Carica il .env della radice del repository se presente (sviluppo locale); in Docker le variabili arrivano da Compose. */
export function loadRootDotEnv(): void {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
```

`apps/backend/src/cli/migrate.ts`:
```ts
import { loadRootDotEnv, parseMigrateEnv } from '../config/env.js';
import { setAppRolePassword } from '../db/app-role.js';
import { createDb } from '../db/connection.js';
import { migrateToLatest } from '../db/migrate.js';
import { seedInitialData } from '../db/seed.js';

loadRootDotEnv();
const env = parseMigrateEnv();
const db = createDb(env.DATABASE_URL_OWNER, { maxConnections: 1 });
try {
  const applied = await migrateToLatest(db);
  await setAppRolePassword(db, env.APP_DB_PASSWORD);
  await seedInitialData(db);
  console.log(applied.length > 0 ? `Migrazioni applicate: ${applied.join(', ')}` : 'Database già aggiornato.');
} finally {
  await db.destroy();
}
```

> Nota: `process.loadEnvFile` accetta anche un `URL`. Se la versione dei tipi lo rifiuta, passa `fileURLToPath(url)`.

- [ ] **Step 5: Harness di test con PostgreSQL reale**

`apps/backend/test/global-setup.ts`:
```ts
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { setAppRolePassword } from '../src/db/app-role.js';
import { createDb } from '../src/db/connection.js';
import { migrateToLatest } from '../src/db/migrate.js';
import { seedInitialData } from '../src/db/seed.js';

export interface PgTestConfig {
  host: string;
  port: number;
  ownerUser: string;
  ownerPassword: string;
  appPassword: string;
  templateDb: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    pg: PgTestConfig;
  }
}

let container: StartedPostgreSqlContainer | undefined;

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const config = { ownerUser: 'palle_owner', ownerPassword: 'owner-test-pw', appPassword: 'app-test-password-123', templateDb: 'palle_template' };
  container = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase(config.templateDb)
    .withUsername(config.ownerUser)
    .withPassword(config.ownerPassword)
    .withCommand(['postgres', '-c', 'max_connections=500', '-c', 'fsync=off', '-c', 'synchronous_commit=off'])
    .start();

  const db = createDb(container.getConnectionUri(), { maxConnections: 1 });
  await migrateToLatest(db);
  await setAppRolePassword(db, config.appPassword);
  await seedInitialData(db);
  await db.destroy();

  project.provide('pg', { ...config, host: container.getHost(), port: container.getPort() });
  return async () => {
    await container?.stop();
  };
}
```

`apps/backend/test/helpers/db.ts`:
```ts
import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import pg from 'pg';
import { afterEach, beforeEach, inject } from 'vitest';
import { createDb } from '../../src/db/connection.js';
import type { Database } from '../../src/db/database.js';

export interface TestDatabase {
  name: string;
  /** Proprietario (superutente nel container): per fixture e ispezioni. */
  ownerDb: Kysely<Database>;
  /** Ruolo applicativo a privilegi minimi: usato dai servizi sotto test. */
  appDb: Kysely<Database>;
  destroy(): Promise<void>;
}

async function adminQuery(text: string): Promise<void> {
  const cfg = inject('pg');
  const client = new pg.Client({ host: cfg.host, port: cfg.port, user: cfg.ownerUser, password: cfg.ownerPassword, database: 'postgres' });
  await client.connect();
  try {
    await client.query(text);
  } finally {
    await client.end();
  }
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const cfg = inject('pg');
  const name = `t_${randomUUID().replaceAll('-', '')}`;
  await adminQuery(`CREATE DATABASE ${name} TEMPLATE ${cfg.templateDb}`);
  const base = `postgres://%USER%@${cfg.host}:${cfg.port}/${name}`;
  const ownerDb = createDb(base.replace('%USER%', `${cfg.ownerUser}:${cfg.ownerPassword}`), { maxConnections: 5 });
  const appDb = createDb(base.replace('%USER%', `palle_app:${cfg.appPassword}`), { maxConnections: 30 });
  return {
    name,
    ownerDb,
    appDb,
    async destroy() {
      await appDb.destroy();
      await ownerDb.destroy();
      await adminQuery(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

/** Un database nuovo (copia del template migrato) per ogni test. */
export function useTestDatabase(): () => TestDatabase {
  let current: TestDatabase | undefined;
  beforeEach(async () => {
    current = await createTestDatabase();
  });
  afterEach(async () => {
    await current?.destroy();
    current = undefined;
  });
  return () => {
    if (!current) throw new Error('Database di test non inizializzato');
    return current;
  };
}
```

`apps/backend/test/helpers/fixtures.ts`:
```ts
import { TIME_ZONE } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import { expect } from 'vitest';
import type { Database } from '../../src/db/database.js';

export type CourtName = 'Calcio' | 'Tennis 1' | 'Tennis 2' | 'Canestro' | 'Bocce';

/** Istante a partire da un orario locale di Roma, es. rome('2026-11-03T18:00'). */
export function rome(local: string): Date {
  const dt = DateTime.fromISO(local, { zone: TIME_ZONE });
  if (!dt.isValid) throw new Error(`Data locale non valida: ${local}`);
  return dt.toJSDate();
}

export async function courtByName(db: Kysely<Database>, name: CourtName) {
  return db.selectFrom('courts').selectAll().where('name', '=', name).executeTakeFirstOrThrow();
}

export interface StaffActor {
  type: 'user';
  id: string;
  role: 'reception' | 'admin';
}

/** Crea un utente staff. Per 'admin' riusa l'unico admin se esiste già. */
export async function insertStaff(db: Kysely<Database>, role: 'reception' | 'admin'): Promise<StaffActor> {
  if (role === 'admin') {
    const existing = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
    if (existing) return { type: 'user', id: existing.id, role };
  }
  const { id } = await db
    .insertInto('users')
    .values({ role, login: `${role}-${crypto.randomUUID().slice(0, 8)}`, password_hash: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { type: 'user', id, role };
}

export async function expectPgError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}
```

- [ ] **Step 6: Scrivi il test dello schema di base (deve fallire)**

`apps/backend/src/db/schema-core.test.ts`:
```ts
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { courtByName, expectPgError, insertStaff } from '../../test/helpers/fixtures.js';

const db = useTestDatabase();

describe('schema di base', () => {
  it('il seed crea 5 campi con i prezzi iniziali', async () => {
    const rows = await db()
      .ownerDb.selectFrom('courts')
      .innerJoin('court_prices', 'court_prices.court_id', 'courts.id')
      .select(['courts.name', 'courts.slot_minutes', 'court_prices.price_cents'])
      .orderBy('courts.sort_order')
      .execute();
    expect(rows).toEqual([
      { name: 'Calcio', slot_minutes: 90, price_cents: 6000 },
      { name: 'Tennis 1', slot_minutes: 60, price_cents: 1800 },
      { name: 'Tennis 2', slot_minutes: 60, price_cents: 1800 },
      { name: 'Canestro', slot_minutes: 60, price_cents: 2500 },
      { name: 'Bocce', slot_minutes: 60, price_cents: 1000 },
    ]);
  });

  it('impostazioni di default e una sola riga', async () => {
    const s = await db().ownerDb.selectFrom('settings').selectAll().executeTakeFirstOrThrow();
    expect([s.open_time, s.close_time, s.cancellation_window_minutes, s.booking_horizon_days, s.max_active_bookings, s.strike_block_threshold])
      .toEqual(['08:00:00', '23:00:00', 120, 14, 3, 2]);
    await expectPgError(sql`INSERT INTO settings DEFAULT VALUES`.execute(db().ownerDb), '23505');
  });

  it('esiste un solo amministratore', async () => {
    await insertStaff(db().ownerDb, 'admin');
    await expectPgError(
      db().ownerDb.insertInto('users').values({ role: 'admin', login: 'secondo-admin', password_hash: 'x' }).execute(),
      '23505',
    );
  });

  it('la durata delle fasce è vincolata allo sport', async () => {
    await expectPgError(
      db().ownerDb.insertInto('courts').values({ name: 'Calcio 2', sport: 'calcio', slot_minutes: 60 }).execute(),
      '23514',
    );
  });

  it('il ruolo applicativo non può cambiare la durata né cancellare utenti', async () => {
    const calcio = await courtByName(db().ownerDb, 'Calcio');
    await expectPgError(
      db().appDb.updateTable('courts').set({ slot_minutes: 60 }).where('id', '=', calcio.id).execute(),
      '42501',
    );
    await expectPgError(db().appDb.deleteFrom('users').execute(), '42501');
  });

  it('lo storico è append-only per il ruolo applicativo', async () => {
    const { id } = await db()
      .appDb.insertInto('audit_log')
      .values({ at: new Date(), actor_type: 'system', action: 'test', entity_type: 'test' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await expectPgError(db().appDb.updateTable('audit_log').set({ action: 'x' }).where('id', '=', id).execute(), '42501');
    await expectPgError(db().appDb.deleteFrom('audit_log').where('id', '=', id).execute(), '42501');
  });

  it('il numero tessera deve rispettare l\'alfabeto Crockford', async () => {
    const { id } = await db()
      .ownerDb.insertInto('users')
      .values({ role: 'customer', login: 'a@b.it', password_hash: 'x' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db()
      .ownerDb.insertInto('customers')
      .values({ user_id: id, first_name: 'A', last_name: 'B', birth_date: '1990-01-01', email: 'a@b.it', phone_enc: 'v1:a:b:c' })
      .execute();
    await expectPgError(
      db().ownerDb.insertInto('cards').values({ customer_id: id, number: 'ILOU000000' }).execute(),
      '23514',
    );
  });
});
```

- [ ] **Step 7: Esegui i test**

Prerequisito: Docker Desktop in esecuzione.
Esegui: `npm test -w @palle/backend`
Atteso: PASS. Il primo avvio scarica `postgres:18-alpine` e può richiedere qualche minuto.

Se un test fallisce, la causa va cercata e corretta nel codice di questo task. **Non** si indeboliscono i test.

Esegui: `npm run typecheck && npm run lint`
Atteso: nessun errore.

- [ ] **Step 8: Verifica manuale del CLI di migrazione su Docker Compose**

```bash
cp .env.example .env   # poi sostituisci i valori con password casuali e una chiave base64 di 32 byte
docker compose -f compose.yaml -f compose.dev.yaml up -d db
npm run db:migrate -w @palle/backend
npm run db:migrate -w @palle/backend
```
Atteso: la prima esecuzione stampa `Migrazioni applicate: 0001_core`, la seconda `Database già aggiornato.`

- [ ] **Step 9: Commit**

```bash
git add compose.yaml compose.dev.yaml .env.example apps/backend package.json package-lock.json
git commit -m "feat(db): schema di base, migrazioni SQL, seed e harness di test PostgreSQL" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Cifratura dei campi sensibili (AES-256-GCM)

**Files:**
- Create: `apps/backend/src/security/field-cipher.ts`
- Test: `apps/backend/src/security/field-cipher.test.ts`

**Interfaces:**
- Produces:
  - `type KeyRing = ReadonlyMap<string, Buffer>`
  - `parseKeyRing(spec: string): KeyRing` (formato `id:base64[,id:base64]`, 32 byte per chiave)
  - `interface FieldCipher { encrypt(plain: string, context: string): string; decrypt(payload: string, context: string): string; isCurrent(payload: string): boolean }`
  - `createFieldCipher(ring: KeyRing, activeKeyId: string): FieldCipher`

- [ ] **Step 1: Scrivi il test (deve fallire)**

`apps/backend/src/security/field-cipher.test.ts`:
```ts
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
```

- [ ] **Step 2: Esegui il test per verificare che fallisca**

Esegui: `npx vitest run src/security -w @palle/backend` (oppure `cd apps/backend && npx vitest run src/security`)
Atteso: FAIL, `Failed to resolve import "./field-cipher.js"`.

- [ ] **Step 3: Implementa**

`apps/backend/src/security/field-cipher.ts`:
```ts
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;
const KEY_ID_RE = /^[A-Za-z0-9]{1,16}$/;

export type KeyRing = ReadonlyMap<string, Buffer>;

export function parseKeyRing(spec: string): KeyRing {
  const ring = new Map<string, Buffer>();
  const entries = spec.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  for (const entry of entries) {
    const sep = entry.indexOf(':');
    if (sep <= 0) throw new Error('ENCRYPTION_KEYS: formato atteso "id:chiaveBase64[,id:chiaveBase64]"');
    const id = entry.slice(0, sep);
    const key = Buffer.from(entry.slice(sep + 1), 'base64');
    if (!KEY_ID_RE.test(id)) throw new Error(`ENCRYPTION_KEYS: id chiave non valido "${id}"`);
    if (key.length !== KEY_BYTES) throw new Error(`ENCRYPTION_KEYS: la chiave "${id}" deve essere di 32 byte`);
    if (ring.has(id)) throw new Error(`ENCRYPTION_KEYS: id chiave duplicato "${id}"`);
    ring.set(id, key);
  }
  if (ring.size === 0) throw new Error('ENCRYPTION_KEYS: nessuna chiave configurata');
  return ring;
}

export interface FieldCipher {
  encrypt(plain: string, context: string): string;
  decrypt(payload: string, context: string): string;
  /** true se il dato è cifrato con la chiave attiva (serve alla rotazione). */
  isCurrent(payload: string): boolean;
}

export function createFieldCipher(ring: KeyRing, activeKeyId: string): FieldCipher {
  const activeKey = ring.get(activeKeyId);
  if (!activeKey) throw new Error(`ENCRYPTION_ACTIVE_KEY_ID "${activeKeyId}" non presente in ENCRYPTION_KEYS`);

  return {
    encrypt(plain, context) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, activeKey, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(Buffer.from(context, 'utf8'));
      const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return [`v${activeKeyId}`, iv.toString('base64'), ciphertext.toString('base64'), cipher.getAuthTag().toString('base64')].join(':');
    },

    decrypt(payload, context) {
      const parts = payload.split(':');
      const [version, ivB64, ctB64, tagB64] = parts;
      if (parts.length !== 4 || !version?.startsWith('v') || ivB64 === undefined || ctB64 === undefined || tagB64 === undefined) {
        throw new Error('Dato cifrato malformato');
      }
      const keyId = version.slice(1);
      const key = ring.get(keyId);
      if (!key) throw new Error(`Chiave di cifratura "${keyId}" non disponibile`);
      const tag = Buffer.from(tagB64, 'base64');
      if (tag.length !== TAG_BYTES) throw new Error('Tag di autenticazione non valido');
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'), { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(context, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
    },

    isCurrent(payload) {
      return payload.startsWith(`v${activeKeyId}:`);
    },
  };
}
```

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add apps/backend/src/security
git commit -m "feat(security): cifratura AES-256-GCM dei campi con key ring e rotazione" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 5: Schema delle prenotazioni e vincoli anti-conflitto

**Files:**
- Create: `apps/backend/src/db/migrations/0002_bookings.sql`
- Modify: `apps/backend/src/db/database.ts` (nuove tabelle e interfaccia `Database`)
- Modify: `apps/backend/test/helpers/fixtures.ts` (fixture di clienti, prenotazioni e strike)
- Test: `apps/backend/src/db/schema-bookings.test.ts`

**Interfaces:**
- Consumes: harness e fixture del Task 3.
- Produces:
  - tipi `BookingState = 'active' | 'cancelled' | 'late_cancelled' | 'closure_cancelled'`, `PaymentState = 'due' | 'paid' | 'unpaid_strike' | 'waived' | 'none'`, `BookingKind = 'standard' | 'special'`
  - tabelle Kysely: `bookings`, `booking_series`, `court_closures`, `payments`, `strikes`
  - nomi dei vincoli: `bookings_court_no_overlap`, `bookings_customer_no_overlap`
  - fixture:
    - `insertCustomer(db, { cardStatus?, status? }): Promise<string>`
    - `insertBookingRow(db, BookingRowOptions): Promise<string>`
    - `insertStrikeRow(db, customerId, { bookingId?, cleared? }): Promise<string>`

- [ ] **Step 1: Scrivi la migrazione**

`apps/backend/src/db/migrations/0002_bookings.sql`:
```sql
-- Prenotazioni, serie ricorrenti, chiusure, pagamenti e strike.

CREATE TABLE booking_series (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id         uuid NOT NULL REFERENCES courts (id),
  customer_id      uuid REFERENCES customers (user_id),
  label            text CHECK (char_length(label) BETWEEN 1 AND 120),
  weekday          smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  slot_start_local time NOT NULL,
  slot_count       smallint NOT NULL CHECK (slot_count BETWEEN 1 AND 20),
  date_from        date NOT NULL,
  date_to          date NOT NULL,
  created_by       uuid NOT NULL REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_series_dates CHECK (date_to >= date_from),
  CONSTRAINT booking_series_owner CHECK (customer_id IS NOT NULL OR label IS NOT NULL)
);

CREATE TABLE bookings (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id         uuid NOT NULL REFERENCES courts (id),
  customer_id      uuid REFERENCES customers (user_id),
  label            text CHECK (char_length(label) BETWEEN 1 AND 120),
  kind             text NOT NULL CHECK (kind IN ('standard', 'special')),
  series_id        uuid REFERENCES booking_series (id),
  rescheduled_from uuid REFERENCES bookings (id),
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  price_cents      integer NOT NULL CHECK (price_cents BETWEEN 0 AND 10000000),
  price_note       text,
  state            text NOT NULL DEFAULT 'active'
                   CHECK (state IN ('active', 'cancelled', 'late_cancelled', 'closure_cancelled')),
  payment_state    text NOT NULL DEFAULT 'due'
                   CHECK (payment_state IN ('due', 'paid', 'unpaid_strike', 'waived', 'none')),
  created_by       uuid REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  cancelled_by     uuid REFERENCES users (id),
  cancel_reason    text,
  reminder_sent_at timestamptz,
  CONSTRAINT bookings_valid_period CHECK (ends_at > starts_at),
  CONSTRAINT bookings_owner CHECK (
    (kind = 'standard' AND customer_id IS NOT NULL)
    OR (kind = 'special' AND (customer_id IS NOT NULL OR label IS NOT NULL))
  ),
  -- Combinazioni ammesse di stato e pagamento (spec §5.2).
  CONSTRAINT bookings_state_payment CHECK (
    (state = 'active' AND payment_state IN ('due', 'paid', 'unpaid_strike', 'waived'))
    OR (state = 'cancelled' AND payment_state = 'none')
    OR (state = 'late_cancelled' AND payment_state IN ('due', 'paid', 'unpaid_strike', 'waived'))
    OR (state = 'closure_cancelled' AND payment_state IN ('none', 'paid'))
  ),
  -- PRIORITÀ 1: nessuna doppia prenotazione dello stesso campo, garantita dal database.
  CONSTRAINT bookings_court_no_overlap EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (state = 'active'),
  -- Nessuna fascia sovrapposta per lo stesso cliente (solo prenotazioni standard).
  CONSTRAINT bookings_customer_no_overlap EXCLUDE USING gist (
    customer_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (state = 'active' AND kind = 'standard')
);
CREATE INDEX bookings_customer_active ON bookings (customer_id, starts_at) WHERE state = 'active';
CREATE INDEX bookings_due_by_end ON bookings (ends_at) WHERE payment_state = 'due';
CREATE INDEX bookings_court_start ON bookings (court_id, starts_at);

CREATE TABLE court_closures (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  court_id   uuid NOT NULL REFERENCES courts (id),
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz NOT NULL,
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT court_closures_period CHECK (ends_at > starts_at)
);
CREATE INDEX court_closures_lookup ON court_closures USING gist (court_id, tstzrange(starts_at, ends_at, '[)'));

CREATE TABLE payments (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_id   uuid NOT NULL REFERENCES bookings (id),
  kind         text NOT NULL CHECK (kind IN ('payment', 'refund')),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 0 AND 10000000),
  received_by  uuid NOT NULL REFERENCES users (id),
  received_at  timestamptz NOT NULL,
  note         text,
  voided_at    timestamptz,
  voided_by    uuid REFERENCES users (id),
  void_reason  text,
  CONSTRAINT payments_void_complete CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)
  )
);
CREATE INDEX payments_booking ON payments (booking_id);
CREATE INDEX payments_received_at ON payments (received_at);

CREATE TABLE strikes (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id  uuid NOT NULL REFERENCES customers (user_id),
  booking_id   uuid REFERENCES bookings (id),
  kind         text NOT NULL CHECK (kind IN ('automatic', 'manual')),
  reason       text,
  created_by   uuid REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  cleared_at   timestamptz,
  cleared_by   uuid REFERENCES users (id),
  clear_reason text CHECK (clear_reason IN ('payment', 'admin_waiver')),
  clear_note   text,
  CONSTRAINT strikes_kind_shape CHECK (
    (kind = 'automatic' AND booking_id IS NOT NULL) OR (kind = 'manual' AND reason IS NOT NULL)
  ),
  CONSTRAINT strikes_clear_complete CHECK ((cleared_at IS NULL) = (clear_reason IS NULL))
);
-- Rete di sicurezza: mai due strike automatici ATTIVI per la stessa prenotazione.
-- (Uno strike azzerato non impedisce un nuovo strike se un pagamento viene poi annullato.)
CREATE UNIQUE INDEX strikes_one_active_automatic_per_booking ON strikes (booking_id)
  WHERE kind = 'automatic' AND cleared_at IS NULL;
CREATE INDEX strikes_active_by_customer ON strikes (customer_id) WHERE cleared_at IS NULL;

GRANT SELECT, INSERT ON booking_series TO palle_app;
GRANT SELECT, INSERT ON bookings TO palle_app;
GRANT UPDATE (state, payment_state, cancelled_at, cancelled_by, cancel_reason, reminder_sent_at) ON bookings TO palle_app;
GRANT SELECT, INSERT ON court_closures TO palle_app;
GRANT SELECT, INSERT ON payments TO palle_app;
GRANT UPDATE (voided_at, voided_by, void_reason) ON payments TO palle_app;
GRANT SELECT, INSERT ON strikes TO palle_app;
GRANT UPDATE (cleared_at, cleared_by, clear_reason, clear_note) ON strikes TO palle_app;
```

- [ ] **Step 2: Aggiorna i tipi Kysely**

In `apps/backend/src/db/database.ts` aggiungi, prima di `export interface Database`:
```ts
export type BookingState = 'active' | 'cancelled' | 'late_cancelled' | 'closure_cancelled';
export type PaymentState = 'due' | 'paid' | 'unpaid_strike' | 'waived' | 'none';
export type BookingKind = 'standard' | 'special';

export interface BookingSeriesTable {
  id: Generated<string>;
  court_id: string;
  customer_id: string | null;
  label: string | null;
  weekday: number;
  slot_start_local: string;
  slot_count: number;
  date_from: string;
  date_to: string;
  created_by: string;
  created_at: Generated<Date>;
}

export interface BookingsTable {
  id: Generated<string>;
  court_id: string;
  customer_id: string | null;
  label: string | null;
  kind: BookingKind;
  series_id: string | null;
  rescheduled_from: string | null;
  starts_at: Date;
  ends_at: Date;
  price_cents: number;
  price_note: string | null;
  state: Generated<BookingState>;
  payment_state: Generated<PaymentState>;
  created_by: string | null;
  created_at: Generated<Date>;
  cancelled_at: Date | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  reminder_sent_at: Date | null;
}

export interface CourtClosuresTable {
  id: Generated<string>;
  court_id: string;
  starts_at: Date;
  ends_at: Date;
  reason: string;
  created_by: string;
  created_at: Generated<Date>;
}

export interface PaymentsTable {
  id: Generated<string>;
  booking_id: string;
  kind: 'payment' | 'refund';
  amount_cents: number;
  received_by: string;
  received_at: Date;
  note: string | null;
  voided_at: Date | null;
  voided_by: string | null;
  void_reason: string | null;
}

export interface StrikesTable {
  id: Generated<string>;
  customer_id: string;
  booking_id: string | null;
  kind: 'automatic' | 'manual';
  reason: string | null;
  created_by: string | null;
  created_at: Generated<Date>;
  cleared_at: Date | null;
  cleared_by: string | null;
  clear_reason: 'payment' | 'admin_waiver' | null;
  clear_note: string | null;
}
```

Sostituisci `export interface Database` con:
```ts
export interface Database {
  users: UsersTable;
  customers: CustomersTable;
  cards: CardsTable;
  courts: CourtsTable;
  court_prices: CourtPricesTable;
  settings: SettingsTable;
  audit_log: AuditLogTable;
  notification_outbox: NotificationOutboxTable;
  booking_series: BookingSeriesTable;
  bookings: BookingsTable;
  court_closures: CourtClosuresTable;
  payments: PaymentsTable;
  strikes: StrikesTable;
}
```

- [ ] **Step 3: Aggiungi le fixture**

In fondo a `apps/backend/test/helpers/fixtures.ts`:
```ts
import type { BookingKind, BookingState, PaymentState } from '../../src/db/database.js';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
let customerSeq = 0;

function fixtureCardNumber(): string {
  let out = '';
  for (let i = 0; i < 10; i++) out += CROCKFORD.charAt(Math.floor(Math.random() * CROCKFORD.length));
  return out;
}

export interface CustomerFixtureOptions {
  cardStatus?: 'pending' | 'active' | 'blocked';
  status?: 'active' | 'deletion_pending';
}

/** Inserisce direttamente un cliente con tessera (di default attivo e prenotabile). */
export async function insertCustomer(db: Kysely<Database>, options: CustomerFixtureOptions = {}): Promise<string> {
  customerSeq += 1;
  const email = `cliente${customerSeq}.${crypto.randomUUID().slice(0, 8)}@example.test`;
  const { id } = await db
    .insertInto('users')
    .values({ role: 'customer', login: email, password_hash: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('customers')
    .values({
      user_id: id,
      first_name: 'Mario',
      last_name: `Rossi${customerSeq}`,
      birth_date: '1990-01-01',
      email,
      phone_enc: 'v1:AA==:AA==:AA==',
      status: options.status ?? 'active',
    })
    .execute();
  const cardStatus = options.cardStatus ?? 'active';
  await db
    .insertInto('cards')
    .values({
      customer_id: id,
      number: fixtureCardNumber(),
      status: cardStatus,
      block_reason: cardStatus === 'blocked' ? 'lost' : null,
    })
    .execute();
  return id;
}

export interface BookingRowOptions {
  startsAt: Date;
  courtName?: CourtName;
  customerId?: string | null;
  label?: string | null;
  kind?: BookingKind;
  minutes?: number;
  state?: BookingState;
  paymentState?: PaymentState;
  priceCents?: number;
}

/** Inserisce direttamente una prenotazione, senza le regole dei servizi (per preparare scenari). */
export async function insertBookingRow(db: Kysely<Database>, o: BookingRowOptions): Promise<string> {
  const court = await courtByName(db, o.courtName ?? 'Tennis 1');
  const customerId = o.customerId ?? null;
  const minutes = o.minutes ?? court.slot_minutes;
  const { id } = await db
    .insertInto('bookings')
    .values({
      court_id: court.id,
      customer_id: customerId,
      label: o.label ?? (customerId ? null : 'Evento di prova'),
      kind: o.kind ?? (customerId ? 'standard' : 'special'),
      starts_at: o.startsAt,
      ends_at: new Date(o.startsAt.getTime() + minutes * 60_000),
      price_cents: o.priceCents ?? 1800,
      state: o.state ?? 'active',
      payment_state: o.paymentState ?? 'due',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

export async function insertStrikeRow(
  db: Kysely<Database>,
  customerId: string,
  options: { bookingId?: string; cleared?: boolean } = {},
): Promise<string> {
  const { id } = await db
    .insertInto('strikes')
    .values({
      customer_id: customerId,
      booking_id: options.bookingId ?? null,
      kind: options.bookingId ? 'automatic' : 'manual',
      reason: options.bookingId ? null : 'Strike di prova',
      cleared_at: options.cleared ? new Date() : null,
      clear_reason: options.cleared ? 'admin_waiver' : null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
```
Sposta l'`import type` in cima al file insieme agli altri import.

- [ ] **Step 4: Scrivi il test dei vincoli (deve fallire)**

`apps/backend/src/db/schema-bookings.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { expectPgError, insertBookingRow, insertCustomer, insertStrikeRow, rome } from '../../test/helpers/fixtures.js';

const db = useTestDatabase();

describe('vincoli delle prenotazioni', () => {
  it('stesso campo e fascia sovrapposta: il database rifiuta la seconda', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    const b = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    await expect(
      insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T18:00') }),
    ).rejects.toMatchObject({ code: '23P01', constraint: 'bookings_court_no_overlap' });
  });

  it('fasce adiacenti e prenotazioni non attive non sono in conflitto', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    const b = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    await insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T19:00') });
    await insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T18:00'), state: 'cancelled', paymentState: 'none' });
    await insertBookingRow(ownerDb, { customerId: b, startsAt: rome('2026-11-03T18:00'), state: 'late_cancelled' });
  });

  it('lo stesso cliente non può avere prenotazioni standard sovrapposte su campi diversi', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, courtName: 'Calcio', startsAt: rome('2026-11-03T18:30') });
    await expect(
      insertBookingRow(ownerDb, { customerId: a, courtName: 'Tennis 2', startsAt: rome('2026-11-03T19:00') }),
    ).rejects.toMatchObject({ code: '23P01', constraint: 'bookings_customer_no_overlap' });
  });

  it('le prenotazioni speciali dello stesso cliente possono sovrapporsi', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    await insertBookingRow(ownerDb, { customerId: a, courtName: 'Tennis 1', kind: 'special', startsAt: rome('2026-11-03T18:00') });
    await insertBookingRow(ownerDb, { customerId: a, courtName: 'Tennis 2', kind: 'special', startsAt: rome('2026-11-03T18:00') });
  });

  it('combinazioni di stato non ammesse', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    await expectPgError(
      insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00'), state: 'cancelled', paymentState: 'paid' }),
      '23514',
    );
    await expectPgError(
      insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00'), state: 'closure_cancelled', paymentState: 'due' }),
      '23514',
    );
  });

  it('una prenotazione standard richiede un cliente, una speciale un cliente o un\'etichetta', async () => {
    const { ownerDb } = db();
    await expectPgError(
      insertBookingRow(ownerDb, { kind: 'standard', label: 'x', startsAt: rome('2026-11-03T18:00') }),
      '23514',
    );
    const court = await ownerDb.selectFrom('courts').select('id').limit(1).executeTakeFirstOrThrow();
    await expectPgError(
      ownerDb.insertInto('bookings').values({
        court_id: court.id, kind: 'special', customer_id: null, label: null,
        starts_at: rome('2026-11-03T18:00'), ends_at: rome('2026-11-03T19:00'), price_cents: 0,
      }).execute(),
      '23514',
    );
  });

  it('un solo strike automatico attivo per prenotazione; lo strike manuale richiede un motivo', async () => {
    const { ownerDb } = db();
    const a = await insertCustomer(ownerDb);
    const booking = await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-01T18:00') });
    await insertStrikeRow(ownerDb, a, { bookingId: booking, cleared: true });
    await insertStrikeRow(ownerDb, a, { bookingId: booking });
    await expectPgError(insertStrikeRow(ownerDb, a, { bookingId: booking }), '23505');
    await expectPgError(
      ownerDb.insertInto('strikes').values({ customer_id: a, kind: 'manual', reason: null }).execute(),
      '23514',
    );
  });

  it('il ruolo applicativo non cancella prenotazioni e non altera gli importi pagati', async () => {
    const { ownerDb, appDb } = db();
    const a = await insertCustomer(ownerDb);
    const staff = await ownerDb.insertInto('users').values({ role: 'reception', login: 'rec', password_hash: 'x' }).returning('id').executeTakeFirstOrThrow();
    const booking = await insertBookingRow(ownerDb, { customerId: a, startsAt: rome('2026-11-03T18:00') });
    const payment = await appDb
      .insertInto('payments')
      .values({ booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: staff.id, received_at: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    await expectPgError(appDb.deleteFrom('bookings').where('id', '=', booking).execute(), '42501');
    await expectPgError(appDb.updateTable('payments').set({ amount_cents: 0 }).where('id', '=', payment.id).execute(), '42501');
    await expectPgError(appDb.updateTable('bookings').set({ price_cents: 0 }).where('id', '=', booking).execute(), '42501');
    await appDb
      .updateTable('payments')
      .set({ voided_at: new Date(), voided_by: staff.id, void_reason: 'errore' })
      .where('id', '=', payment.id)
      .execute();
  });
});
```

- [ ] **Step 5: Esegui i test**

Esegui: `npm test -w @palle/backend`
Atteso: FAIL prima della migrazione 0002 (`relation "bookings" does not exist`). Dopo lo Step 1 deve dare PASS: il global setup applica tutte le migrazioni della cartella.

Esegui: `npm run typecheck && npm run lint`
Atteso: nessun errore.

- [ ] **Step 6: Commit**

```bash
git add apps/backend
git commit -m "feat(db): prenotazioni con vincoli di esclusione, pagamenti, strike e chiusure" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Infrastruttura di dominio, clienti, tessere e idoneità

**Files:**
- Create: `packages/shared/src/schemas/customer.ts`, `packages/shared/src/schemas/customer.test.ts`
- Modify: `packages/shared/src/index.ts`
- Create: `apps/backend/src/domain/context.ts`, `apps/backend/src/domain/authz.ts`, `apps/backend/src/domain/errors.ts`, `apps/backend/src/domain/audit.ts`, `apps/backend/src/domain/outbox.ts`
- Create: `apps/backend/src/modules/customers/repository.ts`, `apps/backend/src/modules/customers/eligibility.ts`, `apps/backend/src/modules/customers/service.ts`
- Create: `apps/backend/src/modules/cards/card-number.ts`, `apps/backend/src/modules/cards/service.ts`
- Modify: `apps/backend/test/helpers/fixtures.ts` (`makeCtx`, `testCipher`, `customerActor`, `expectDomainError`, `VALID_PROFILE`)
- Test: `apps/backend/src/modules/cards/card-number.test.ts`, `apps/backend/src/modules/customers/service.test.ts`, `apps/backend/src/modules/cards/service.test.ts`, `apps/backend/src/modules/customers/eligibility.test.ts`

**Interfaces:**
- Consumes: `FieldCipher` (Task 4), `BookingRules`/`DEFAULT_RULES` (Task 2), tabelle (Task 3 e 5).
- Produces:
  - `@palle/shared`: `LOCALES`, `customerProfileSchema`, `type CustomerProfile`, `type CustomerProfileInput`
  - `domain/context.ts`:
    - `UserActor { type: 'user'; id: string; role: UserRole }`
    - `Actor = UserActor | { type: 'system' } | { type: 'cli' }`, `SYSTEM_ACTOR`
    - `ServiceContext { db; now(): Date; cipher }`, `Trx`
    - `actorUserId(actor): string | null`
  - `domain/authz.ts`:
    - `StaffActor`, `isStaff(actor)`
    - `requireStaff(actor)`, `requireAdmin(actor)`, `requireSelfOrStaff(actor, customerId)`
  - `domain/errors.ts`:
    - `DomainError { code: DomainErrorCode; details? }`, `DomainErrorCode`
    - `isPgError(err, code, constraint?)`
  - `domain/audit.ts`: `writeAudit(db, actor, at, { action, entityType, entityId, reason?, details? })`
  - `domain/outbox.ts`:
    - `TEMPLATES`, `TemplateName`, `OutboxParams`
    - `enqueueNotification(db, { channel, userId?, template, params, dedupeKey?, scheduledFor })`
  - `customers/repository.ts`:
    - `lockCustomerOrFail(trx, customerId)`
    - `findCurrentCard(db, customerId)`
    - `countActiveStrikes(db, customerId): Promise<number>`
  - `customers/eligibility.ts`:
    - `checkEligibility(db, customerId, rules): Promise<Eligibility>`
    - `assertEligible(trx, customerId, rules)`
  - `customers/service.ts`:
    - `registerCustomerOnline(ctx, input: NewCustomerInput)`
    - `createCustomerInPresence(ctx, actor, input)`
    - entrambi restituiscono `NewCustomerResult { customerId; cardId; cardNumber }`
    - `PHONE_CONTEXT`
  - `cards/card-number.ts`: `generateCardNumber(): string`, `CARD_NUMBER_RE`
  - `cards/service.ts`:
    - `insertNewCard(trx, customerId, status, activatedBy, now)`
    - `activateCard(ctx, actor, cardId)`
    - `blockCard(ctx, actor, cardId, { reason, note? })`
    - `unblockCard(ctx, actor, cardId, note?)`
    - `replaceCard(ctx, actor, customerId)`

- [ ] **Step 1: Schema del profilo cliente (TDD in shared)**

`packages/shared/src/schemas/customer.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { customerProfileSchema } from './customer.js';

const valid = {
  firstName: ' Giulia ',
  lastName: 'Bianchi',
  birthDate: '1995-04-12',
  email: ' Giulia.Bianchi@Example.test ',
  phone: '+39 333 123-4567',
  locale: 'it',
};

describe('customerProfileSchema', () => {
  it('normalizza nome, email e telefono', () => {
    expect(customerProfileSchema.parse(valid)).toEqual({
      firstName: 'Giulia',
      lastName: 'Bianchi',
      birthDate: '1995-04-12',
      email: 'giulia.bianchi@example.test',
      phone: '+393331234567',
      locale: 'it',
    });
  });

  it('rifiuta dati non validi', () => {
    for (const patch of [
      { firstName: '' },
      { email: 'non-una-email' },
      { phone: '12ab' },
      { birthDate: '2999-01-01' },
      { birthDate: '1990-02-30' },
      { locale: 'es' },
    ]) {
      expect(customerProfileSchema.safeParse({ ...valid, ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
  });
});
```

Esegui: `npm test -w @palle/shared`
Atteso: FAIL, modulo `./customer.js` mancante.

`packages/shared/src/schemas/customer.ts`:
```ts
import { z } from 'zod';

export const LOCALES = ['it', 'en', 'de', 'fr'] as const;

const personName = z.string().trim().min(1).max(100);

export const customerProfileSchema = z.object({
  firstName: personName,
  lastName: personName,
  birthDate: z.iso
    .date()
    .refine((d) => d >= '1900-01-01' && d <= new Date().toISOString().slice(0, 10), 'Data di nascita non valida'),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  phone: z
    .string()
    .transform((s) => s.replace(/[\s.-]/g, ''))
    .pipe(z.string().regex(/^\+?[0-9]{6,15}$/, 'Telefono non valido')),
  locale: z.enum(LOCALES),
});

export type CustomerProfile = z.output<typeof customerProfileSchema>;
export type CustomerProfileInput = z.input<typeof customerProfileSchema>;
```

Aggiungi a `packages/shared/src/index.ts`:
```ts
export * from './schemas/customer.js';
```

Esegui: `npm test -w @palle/shared`
Atteso: PASS.

- [ ] **Step 2: Infrastruttura di dominio**

`apps/backend/src/domain/errors.ts`:
```ts
export type DomainErrorCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'INVALID_STATE'
  | 'EMAIL_TAKEN'
  | 'ACCOUNT_NOT_ACTIVE'
  | 'CARD_NOT_ACTIVE'
  | 'STRIKE_BLOCKED'
  | 'COURT_INACTIVE'
  | 'COURT_CLOSED'
  | 'SLOT_NOT_ON_GRID'
  | 'SLOT_IN_PAST'
  | 'SLOT_OUTSIDE_HORIZON'
  | 'SLOT_TAKEN'
  | 'CUSTOMER_OVERLAP'
  | 'BOOKING_LIMIT_REACHED'
  | 'MODIFY_NOT_ALLOWED'
  | 'CANCEL_NOT_ALLOWED'
  | 'ALREADY_PAID'
  | 'PAYMENT_NOT_DUE'
  | 'SERIES_CONFLICT';

/** Errore di regola di business: l'API (piano 2) lo traduce in una risposta HTTP con messaggio tradotto. */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: DomainErrorCode, message?: string, details?: Record<string, unknown>) {
    super(message ?? code);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export function isPgError(err: unknown, code: string, constraint?: string): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { code?: unknown; constraint?: unknown };
  return e.code === code && (constraint === undefined || e.constraint === constraint);
}
```

`apps/backend/src/domain/context.ts`:
```ts
import type { Kysely, Transaction } from 'kysely';
import type { Database, UserRole } from '../db/database.js';
import type { FieldCipher } from '../security/field-cipher.js';

export interface UserActor {
  type: 'user';
  id: string;
  role: UserRole;
}

export type Actor = UserActor | { type: 'system' } | { type: 'cli' };

export const SYSTEM_ACTOR: Actor = { type: 'system' };

export interface ServiceContext {
  db: Kysely<Database>;
  /** Unica fonte del tempo per la logica di dominio (iniettabile nei test). */
  now: () => Date;
  cipher: FieldCipher;
}

export type Trx = Transaction<Database>;

export function actorUserId(actor: Actor): string | null {
  return actor.type === 'user' ? actor.id : null;
}
```

`apps/backend/src/domain/authz.ts`:
```ts
import type { Actor, UserActor } from './context.js';
import { DomainError } from './errors.js';

export type StaffActor = UserActor & { role: 'reception' | 'admin' };
export type AdminActor = UserActor & { role: 'admin' };

export function isStaff(actor: Actor): actor is StaffActor {
  return actor.type === 'user' && actor.role !== 'customer';
}

export function requireStaff(actor: Actor): asserts actor is StaffActor {
  if (!isStaff(actor)) throw new DomainError('FORBIDDEN');
}

export function requireAdmin(actor: Actor): asserts actor is AdminActor {
  if (actor.type !== 'user' || actor.role !== 'admin') throw new DomainError('FORBIDDEN');
}

/** Il cliente agisce solo per sé stesso; lo staff per qualunque cliente. */
export function requireSelfOrStaff(actor: Actor, customerId: string): asserts actor is UserActor {
  if (actor.type !== 'user') throw new DomainError('FORBIDDEN');
  if (actor.role === 'customer' && actor.id !== customerId) throw new DomainError('FORBIDDEN');
}
```

`apps/backend/src/domain/audit.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { actorUserId, type Actor } from './context.js';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string | null;
  reason?: string | null;
  /** Solo ID e valori non identificativi: niente dati personali in chiaro (spec §5.2). */
  details?: Record<string, unknown>;
}

export async function writeAudit(db: Kysely<Database>, actor: Actor, at: Date, entry: AuditEntry): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({
      at,
      actor_type: actor.type,
      actor_id: actorUserId(actor),
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      reason: entry.reason ?? null,
      details: JSON.stringify(entry.details ?? {}),
    })
    .execute();
}
```

`apps/backend/src/domain/outbox.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';

export const TEMPLATES = {
  bookingConfirmed: 'booking.confirmed',
  bookingRescheduled: 'booking.rescheduled',
  bookingCancelled: 'booking.cancelled',
  bookingLateCancelled: 'booking.late_cancelled',
  bookingClosureCancelled: 'booking.closure_cancelled',
  strikeAssigned: 'strike.assigned',
  strikeBlocked: 'strike.blocked',
  staffBookingCreated: 'staff.booking_created',
  staffBookingRescheduled: 'staff.booking_rescheduled',
  staffBookingCancelled: 'staff.booking_cancelled',
  staffBookingUnpaid: 'staff.booking_unpaid',
  staffSpecialUnpaid: 'staff.special_unpaid',
  staffStrike: 'staff.strike',
  staffClosure: 'staff.closure',
} as const;

export type TemplateName = (typeof TEMPLATES)[keyof typeof TEMPLATES];

/** Solo ID e valori non personali: il testo viene composto al momento dell'invio (piano 3). */
export type OutboxParams = Record<string, string | number | boolean | null>;

export interface OutboxMessage {
  channel: 'customer' | 'staff';
  userId?: string | null;
  template: TemplateName;
  params: OutboxParams;
  dedupeKey?: string;
  scheduledFor: Date;
}

export async function enqueueNotification(db: Kysely<Database>, msg: OutboxMessage): Promise<void> {
  const insert = db.insertInto('notification_outbox').values({
    channel: msg.channel,
    user_id: msg.userId ?? null,
    template: msg.template,
    params: JSON.stringify(msg.params),
    dedupe_key: msg.dedupeKey ?? null,
    scheduled_for: msg.scheduledFor,
  });
  if (msg.dedupeKey) {
    await insert.onConflict((oc) => oc.column('dedupe_key').doNothing()).execute();
  } else {
    await insert.execute();
  }
}
```

- [ ] **Step 3: Numero tessera (TDD)**

`apps/backend/src/modules/cards/card-number.test.ts`:
```ts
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
```

`apps/backend/src/modules/cards/card-number.ts`:
```ts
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
```

- [ ] **Step 4: Aggiungi le fixture di contesto**

In `apps/backend/test/helpers/fixtures.ts` aggiungi gli import e le funzioni seguenti:
```ts
import type { Actor, ServiceContext, UserActor } from '../../src/domain/context.js';
import { createFieldCipher, parseKeyRing } from '../../src/security/field-cipher.js';

export const testCipher = createFieldCipher(parseKeyRing(`1:${Buffer.alloc(32, 7).toString('base64')}`), '1');

export interface TestContext extends ServiceContext {
  setNow(date: Date): void;
}

export function makeCtx(db: Kysely<Database>, now: Date): TestContext {
  let current = now;
  return {
    db,
    cipher: testCipher,
    now: () => current,
    setNow(date) {
      current = date;
    },
  };
}

export function customerActor(id: string): UserActor {
  return { type: 'user', id, role: 'customer' };
}

export async function expectDomainError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'DomainError', code });
}

export const VALID_PROFILE = {
  firstName: 'Giulia',
  lastName: 'Bianchi',
  birthDate: '1995-04-12',
  email: 'Giulia.Bianchi@Example.test',
  phone: '+39 333 123 4567',
  locale: 'it' as const,
};

export type { Actor };
```

- [ ] **Step 5: Scrivi i test di clienti, tessere e idoneità (devono fallire)**

`apps/backend/src/modules/customers/service.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  VALID_PROFILE, customerActor, expectDomainError, insertStaff, makeCtx, rome, testCipher,
} from '../../../test/helpers/fixtures.js';
import { CARD_NUMBER_RE } from '../cards/card-number.js';
import { PHONE_CONTEXT, createCustomerInPresence, registerCustomerOnline } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('registrazione online', () => {
  it('crea account, cliente e tessera in attesa; il telefono è cifrato', async () => {
    const { appDb, ownerDb } = db();
    const result = await registerCustomerOnline(makeCtx(appDb, NOW), { ...VALID_PROFILE, passwordHash: 'hash' });

    expect(result.cardNumber).toMatch(CARD_NUMBER_RE);
    const user = await ownerDb.selectFrom('users').selectAll().where('id', '=', result.customerId).executeTakeFirstOrThrow();
    expect(user).toMatchObject({ role: 'customer', login: 'giulia.bianchi@example.test', must_change_password: false });
    const card = await ownerDb.selectFrom('cards').selectAll().where('id', '=', result.cardId).executeTakeFirstOrThrow();
    expect(card.status).toBe('pending');
    const customer = await ownerDb.selectFrom('customers').selectAll().where('user_id', '=', result.customerId).executeTakeFirstOrThrow();
    expect(customer.phone_enc).not.toContain('333');
    expect(testCipher.decrypt(customer.phone_enc ?? '', PHONE_CONTEXT)).toBe('+393331234567');
    const audit = await ownerDb.selectFrom('audit_log').select(['action', 'actor_id']).execute();
    expect(audit).toEqual([{ action: 'customer.registered', actor_id: result.customerId }]);
  });

  it('email già usata, anche con maiuscole diverse', async () => {
    const ctx = makeCtx(db().appDb, NOW);
    await registerCustomerOnline(ctx, { ...VALID_PROFILE, passwordHash: 'hash' });
    await expectDomainError(
      registerCustomerOnline(ctx, { ...VALID_PROFILE, email: 'GIULIA.BIANCHI@example.test', passwordHash: 'hash' }),
      'EMAIL_TAKEN',
    );
  });

  it('dati non validi', async () => {
    await expectDomainError(
      registerCustomerOnline(makeCtx(db().appDb, NOW), { ...VALID_PROFILE, phone: 'abc', passwordHash: 'hash' }),
      'INVALID_INPUT',
    );
  });
});

describe('creazione in reception', () => {
  it('tessera già attiva e password temporanea da cambiare', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const result = await createCustomerInPresence(makeCtx(appDb, NOW), reception, { ...VALID_PROFILE, passwordHash: 'tmp' });
    const card = await ownerDb.selectFrom('cards').selectAll().where('id', '=', result.cardId).executeTakeFirstOrThrow();
    expect(card).toMatchObject({ status: 'active', activated_by: reception.id });
    expect(card.activated_at?.toISOString()).toBe(NOW.toISOString());
    const user = await ownerDb.selectFrom('users').select('must_change_password').where('id', '=', result.customerId).executeTakeFirstOrThrow();
    expect(user.must_change_password).toBe(true);
  });

  it('un cliente non può creare altri clienti', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const someone = await createCustomerInPresence(makeCtx(appDb, NOW), reception, { ...VALID_PROFILE, passwordHash: 'tmp' });
    await expectDomainError(
      createCustomerInPresence(makeCtx(appDb, NOW), customerActor(someone.customerId), { ...VALID_PROFILE, email: 'altro@example.test', passwordHash: 'x' }),
      'FORBIDDEN',
    );
  });
});
```

`apps/backend/src/modules/cards/service.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { findCurrentCard } from '../customers/repository.js';
import { activateCard, blockCard, replaceCard, unblockCard } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function cardOf(customerId: string) {
  const card = await findCurrentCard(db().ownerDb, customerId);
  if (!card) throw new Error('nessuna tessera');
  return card;
}

describe('tessere', () => {
  it('attivazione in presenza, una sola volta', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'pending' });
    const card = await cardOf(customerId);
    await activateCard(makeCtx(appDb, NOW), reception, card.id);
    expect(await cardOf(customerId)).toMatchObject({ status: 'active', activated_by: reception.id });
    await expectDomainError(activateCard(makeCtx(appDb, NOW), reception, card.id), 'INVALID_STATE');
  });

  it('il cliente non può attivare la propria tessera', async () => {
    const { appDb, ownerDb } = db();
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'pending' });
    const card = await cardOf(customerId);
    await expectDomainError(activateCard(makeCtx(appDb, NOW), customerActor(customerId), card.id), 'FORBIDDEN');
  });

  it('blocco e riattivazione per motivi non legati agli strike', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb);
    const card = await cardOf(customerId);
    await blockCard(makeCtx(appDb, NOW), reception, card.id, { reason: 'lost', note: 'Smarrita' });
    expect(await cardOf(customerId)).toMatchObject({ status: 'blocked', block_reason: 'lost', block_note: 'Smarrita' });
    await expectDomainError(blockCard(makeCtx(appDb, NOW), reception, card.id, { reason: 'other' }), 'INVALID_STATE');
    await unblockCard(makeCtx(appDb, NOW), reception, card.id);
    expect(await cardOf(customerId)).toMatchObject({ status: 'active', block_reason: null });
  });

  it('sostituzione: nuovo numero attivo, la vecchia tessera passa a replaced', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const customerId = await insertCustomer(ownerDb, { cardStatus: 'blocked' });
    const old = await cardOf(customerId);
    const fresh = await replaceCard(makeCtx(appDb, NOW), reception, customerId);
    expect(fresh.cardNumber).not.toBe(old.number);
    const all = await ownerDb.selectFrom('cards').select(['id', 'status']).where('customer_id', '=', customerId).orderBy('created_at').execute();
    expect(all).toEqual([{ id: old.id, status: 'replaced' }, { id: fresh.cardId, status: 'active' }]);
  });
});
```

`apps/backend/src/modules/customers/eligibility.test.ts`:
```ts
import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { replaceCard } from '../cards/service.js';
import { checkEligibility } from './eligibility.js';

const db = useTestDatabase();

describe('idoneità a prenotare', () => {
  it('cliente attivo con tessera attiva e meno di 2 strike', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb);
    await insertStrikeRow(ownerDb, id);
    await insertStrikeRow(ownerDb, id, { cleared: true });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES)).toEqual({ eligible: true });
  });

  it('tessera in attesa o bloccata', async () => {
    const { ownerDb, appDb } = db();
    expect(await checkEligibility(appDb, await insertCustomer(ownerDb, { cardStatus: 'pending' }), DEFAULT_RULES))
      .toEqual({ eligible: false, reason: 'CARD_NOT_ACTIVE' });
    expect(await checkEligibility(appDb, await insertCustomer(ownerDb, { cardStatus: 'blocked' }), DEFAULT_RULES))
      .toEqual({ eligible: false, reason: 'CARD_NOT_ACTIVE' });
  });

  it('due strike attivi bloccano', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb);
    await insertStrikeRow(ownerDb, id);
    await insertStrikeRow(ownerDb, id);
    expect(await checkEligibility(appDb, id, DEFAULT_RULES)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
  });

  it('account in attesa di cancellazione', async () => {
    const { ownerDb, appDb } = db();
    const id = await insertCustomer(ownerDb, { status: 'deletion_pending' });
    expect(await checkEligibility(appDb, id, DEFAULT_RULES)).toEqual({ eligible: false, reason: 'ACCOUNT_NOT_ACTIVE' });
  });

  it('dopo la sostituzione della tessera il cliente resta idoneo (Review Focus 4)', async () => {
    const { ownerDb, appDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const id = await insertCustomer(ownerDb);
    await replaceCard(makeCtx(appDb, rome('2026-11-02T10:00')), reception, id);
    expect(await checkEligibility(appDb, id, DEFAULT_RULES)).toEqual({ eligible: true });
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL per moduli mancanti (`./service.js`, `./eligibility.js`, `../customers/repository.js`).

- [ ] **Step 6: Implementa clienti, tessere e idoneità**

`apps/backend/src/modules/customers/repository.ts`:
```ts
import type { Kysely, Selectable } from 'kysely';
import type { CardsTable, Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';

/** Lock di riga del cliente: serializza prenotazioni, strike, pagamenti e blocchi dello stesso cliente. */
export async function lockCustomerOrFail(trx: Kysely<Database>, customerId: string): Promise<void> {
  const row = await trx
    .selectFrom('customers')
    .select('user_id')
    .where('user_id', '=', customerId)
    .forUpdate()
    .executeTakeFirst();
  if (!row) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
}

/** La tessera valida (non sostituita né disattivata) del cliente, se esiste. */
export async function findCurrentCard(db: Kysely<Database>, customerId: string): Promise<Selectable<CardsTable> | undefined> {
  return db
    .selectFrom('cards')
    .selectAll()
    .where('customer_id', '=', customerId)
    .where('status', 'in', ['pending', 'active', 'blocked'])
    .executeTakeFirst();
}

export async function countActiveStrikes(db: Kysely<Database>, customerId: string): Promise<number> {
  const row = await db
    .selectFrom('strikes')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('customer_id', '=', customerId)
    .where('cleared_at', 'is', null)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}
```

`apps/backend/src/modules/customers/eligibility.ts`:
```ts
import type { BookingRules } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import { countActiveStrikes, findCurrentCard } from './repository.js';

export type IneligibilityReason = 'ACCOUNT_NOT_ACTIVE' | 'CARD_NOT_ACTIVE' | 'STRIKE_BLOCKED';
export type Eligibility = { eligible: true } | { eligible: false; reason: IneligibilityReason };

export async function checkEligibility(db: Kysely<Database>, customerId: string, rules: BookingRules): Promise<Eligibility> {
  const customer = await db.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirst();
  if (!customer) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
  if (customer.status !== 'active') return { eligible: false, reason: 'ACCOUNT_NOT_ACTIVE' };
  const card = await findCurrentCard(db, customerId);
  if (card?.status !== 'active') return { eligible: false, reason: 'CARD_NOT_ACTIVE' };
  if ((await countActiveStrikes(db, customerId)) >= rules.strikeBlockThreshold) {
    return { eligible: false, reason: 'STRIKE_BLOCKED' };
  }
  return { eligible: true };
}

/** Da chiamare DOPO lockCustomerOrFail, nella stessa transazione. */
export async function assertEligible(trx: Kysely<Database>, customerId: string, rules: BookingRules): Promise<void> {
  const result = await checkEligibility(trx, customerId, rules);
  if (!result.eligible) throw new DomainError(result.reason);
}
```

`apps/backend/src/modules/cards/service.ts`:
```ts
import type { Kysely, Selectable } from 'kysely';
import type { CardsTable, Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext, Trx } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { findCurrentCard, lockCustomerOrFail } from '../customers/repository.js';
import { generateCardNumber } from './card-number.js';

export type CardBlockReason = 'lost' | 'other';

export async function insertNewCard(
  trx: Kysely<Database>,
  customerId: string,
  status: 'pending' | 'active',
  activatedBy: string | null,
  now: Date,
): Promise<{ id: string; number: string }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await trx
      .insertInto('cards')
      .values({
        customer_id: customerId,
        number: generateCardNumber(),
        status,
        activated_at: status === 'active' ? now : null,
        activated_by: status === 'active' ? activatedBy : null,
      })
      .onConflict((oc) => oc.column('number').doNothing())
      .returning(['id', 'number'])
      .executeTakeFirst();
    if (row) return row;
  }
  throw new Error('Impossibile generare un numero tessera univoco');
}

async function withLockedCard<T>(
  ctx: ServiceContext,
  cardId: string,
  fn: (trx: Trx, card: Selectable<CardsTable>) => Promise<T>,
): Promise<T> {
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('cards').select('customer_id').where('id', '=', cardId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Tessera inesistente');
    await lockCustomerOrFail(trx, head.customer_id);
    const card = await trx.selectFrom('cards').selectAll().where('id', '=', cardId).forUpdate().executeTakeFirstOrThrow();
    return fn(trx, card);
  });
}

export async function activateCard(ctx: ServiceContext, actor: Actor, cardId: string): Promise<void> {
  requireStaff(actor);
  const now = ctx.now();
  await withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'pending') throw new DomainError('INVALID_STATE', 'La tessera non è in attesa di attivazione');
    await trx.updateTable('cards').set({ status: 'active', activated_at: now, activated_by: actor.id }).where('id', '=', cardId).execute();
    await writeAudit(trx, actor, now, { action: 'card.activated', entityType: 'card', entityId: cardId });
  });
}

/** Blocco per motivi NON legati agli strike (D7): il blocco da strike è derivato e non passa da qui. */
export async function blockCard(
  ctx: ServiceContext,
  actor: Actor,
  cardId: string,
  input: { reason: CardBlockReason; note?: string | null },
): Promise<void> {
  requireStaff(actor);
  const now = ctx.now();
  await withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'active') throw new DomainError('INVALID_STATE', 'Si possono bloccare solo tessere attive');
    await trx
      .updateTable('cards')
      .set({ status: 'blocked', block_reason: input.reason, block_note: input.note ?? null })
      .where('id', '=', cardId)
      .execute();
    await writeAudit(trx, actor, now, {
      action: 'card.blocked', entityType: 'card', entityId: cardId, reason: input.note ?? null, details: { reason: input.reason },
    });
  });
}

export async function unblockCard(ctx: ServiceContext, actor: Actor, cardId: string, note?: string | null): Promise<void> {
  requireStaff(actor);
  const now = ctx.now();
  await withLockedCard(ctx, cardId, async (trx, card) => {
    if (card.status !== 'blocked') throw new DomainError('INVALID_STATE', 'La tessera non è bloccata');
    await trx.updateTable('cards').set({ status: 'active', block_reason: null, block_note: null }).where('id', '=', cardId).execute();
    await writeAudit(trx, actor, now, { action: 'card.unblocked', entityType: 'card', entityId: cardId, reason: note ?? null });
  });
}

export async function replaceCard(ctx: ServiceContext, actor: Actor, customerId: string): Promise<{ cardId: string; cardNumber: string }> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const current = await findCurrentCard(trx, customerId);
    if (!current) throw new DomainError('INVALID_STATE', 'Il cliente non ha una tessera da sostituire');
    await trx
      .updateTable('cards')
      .set({ status: 'replaced', block_reason: null, block_note: null })
      .where('id', '=', current.id)
      .execute();
    const fresh = await insertNewCard(trx, customerId, 'active', actor.id, now);
    await writeAudit(trx, actor, now, {
      action: 'card.replaced', entityType: 'card', entityId: fresh.id,
      details: { previousCardId: current.id, previousStatus: current.status },
    });
    return { cardId: fresh.id, cardNumber: fresh.number };
  });
}
```

`apps/backend/src/modules/customers/service.ts`:
```ts
import { customerProfileSchema, type CustomerProfile, type CustomerProfileInput } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import type { FieldCipher } from '../../security/field-cipher.js';
import { insertNewCard } from '../cards/service.js';

export const PHONE_CONTEXT = 'customers.phone_enc';

export interface NewCustomerInput extends CustomerProfileInput {
  /** Hash Argon2id già calcolato dal livello di autenticazione (piano 2). */
  passwordHash: string;
}

export interface NewCustomerResult {
  customerId: string;
  cardId: string;
  cardNumber: string;
}

function parseProfile(input: CustomerProfileInput): CustomerProfile {
  const result = customerProfileSchema.safeParse(input);
  if (!result.success) {
    throw new DomainError('INVALID_INPUT', 'Dati del cliente non validi', {
      fields: result.error.issues.map((i) => i.path.join('.')),
    });
  }
  return result.data;
}

async function insertCustomer(
  trx: Kysely<Database>,
  cipher: FieldCipher,
  profile: CustomerProfile,
  passwordHash: string,
  options: { mustChangePassword: boolean; cardStatus: 'pending' | 'active'; activatedBy: string | null; now: Date },
): Promise<NewCustomerResult> {
  const user = await trx
    .insertInto('users')
    .values({
      role: 'customer',
      login: profile.email,
      password_hash: passwordHash,
      must_change_password: options.mustChangePassword,
      locale: profile.locale,
    })
    .onConflict((oc) => oc.column('login').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (!user) throw new DomainError('EMAIL_TAKEN');

  await trx
    .insertInto('customers')
    .values({
      user_id: user.id,
      first_name: profile.firstName,
      last_name: profile.lastName,
      birth_date: profile.birthDate,
      email: profile.email,
      phone_enc: cipher.encrypt(profile.phone, PHONE_CONTEXT),
    })
    .execute();

  const card = await insertNewCard(trx, user.id, options.cardStatus, options.activatedBy, options.now);
  return { customerId: user.id, cardId: card.id, cardNumber: card.number };
}

/** Registrazione dal sito: tessera in attesa finché la reception non la attiva in presenza (D2). */
export async function registerCustomerOnline(ctx: ServiceContext, input: NewCustomerInput): Promise<NewCustomerResult> {
  const profile = parseProfile(input);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const result = await insertCustomer(trx, ctx.cipher, profile, input.passwordHash, {
      mustChangePassword: false, cardStatus: 'pending', activatedBy: null, now,
    });
    await writeAudit(trx, { type: 'user', id: result.customerId, role: 'customer' }, now, {
      action: 'customer.registered', entityType: 'customer', entityId: result.customerId,
    });
    return result;
  });
}

/** Creazione in reception (documento verificato): tessera subito attiva, password temporanea. */
export async function createCustomerInPresence(ctx: ServiceContext, actor: Actor, input: NewCustomerInput): Promise<NewCustomerResult> {
  requireStaff(actor);
  const profile = parseProfile(input);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const result = await insertCustomer(trx, ctx.cipher, profile, input.passwordHash, {
      mustChangePassword: true, cardStatus: 'active', activatedBy: actor.id, now,
    });
    await writeAudit(trx, actor, now, {
      action: 'customer.created_in_presence', entityType: 'customer', entityId: result.customerId,
      details: { cardId: result.cardId },
    });
    return result;
  });
}
```

- [ ] **Step 7: Esegui i test per verificare che passino**

Esegui: `npm test && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 8: Commit**

```bash
git add packages/shared apps/backend
git commit -m "feat(customers): registrazione, tessere, attivazione in presenza e idoneità" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Prezzi e impostazioni

**Files:**
- Create: `apps/backend/src/modules/courts/repository.ts`, `apps/backend/src/modules/courts/settings.ts`, `apps/backend/src/modules/courts/pricing.ts`
- Test: `apps/backend/src/modules/courts/pricing.test.ts`, `apps/backend/src/modules/courts/settings.test.ts`

**Interfaces:**
- Consumes: `OpeningHours`, `BookingRules`, `assertValidOpeningHours` (Task 1–2), infrastruttura di dominio (Task 6).
- Produces:
  - `courts/repository.ts`:
    - `type CourtRow = { id; name; sport; slot_minutes; active }`
    - `lockCourtShared(trx, courtId): Promise<CourtRow | undefined>`
    - `lockCourtExclusive(trx, courtId): Promise<CourtRow | undefined>`
  - `courts/settings.ts`:
    - `interface FacilitySettings { hours: OpeningHours; rules: BookingRules }`
    - `getSettings(db): Promise<FacilitySettings>`
    - `updateSettings(ctx, actor, patch: SettingsPatch): Promise<{ settings: FacilitySettings; bookingsOutsideHours: string[] }>`
  - `courts/pricing.ts`:
    - `getCurrentPriceCents(db, courtId, at): Promise<number>`
    - `setCourtPrice(ctx, actor, courtId, priceCents): Promise<void>`
    - `listCurrentPrices(db, at): Promise<CourtPrice[]>`

- [ ] **Step 1: Scrivi i test (devono fallire)**

`apps/backend/src/modules/courts/pricing.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, expectDomainError, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { getCurrentPriceCents, listCurrentPrices, setCourtPrice } from './pricing.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('prezzi', () => {
  it('prezzi iniziali per tutti i campi', async () => {
    const prices = await listCurrentPrices(db().appDb, NOW);
    expect(prices.map((p) => [p.name, p.priceCents])).toEqual([
      ['Calcio', 6000], ['Tennis 1', 1800], ['Tennis 2', 1800], ['Canestro', 2500], ['Bocce', 1000],
    ]);
  });

  it('il nuovo prezzo vale da adesso; il passato resta invariato; i due campi da tennis sono separati', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');
    const tennis2 = await courtByName(ownerDb, 'Tennis 2');
    await setCourtPrice(makeCtx(appDb, NOW), admin, tennis1.id, 2200);
    expect(await getCurrentPriceCents(appDb, tennis1.id, NOW)).toBe(2200);
    expect(await getCurrentPriceCents(appDb, tennis1.id, new Date(NOW.getTime() - 1))).toBe(1800);
    expect(await getCurrentPriceCents(appDb, tennis2.id, NOW)).toBe(1800);
    const audit = await ownerDb.selectFrom('audit_log').select(['action', 'details']).execute();
    expect(audit).toEqual([{ action: 'court.price_changed', details: { courtId: tennis1.id, fromCents: 1800, toCents: 2200 } }]);
  });

  it('due modifiche nello stesso istante: vale l\'ultima', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const bocce = await courtByName(ownerDb, 'Bocce');
    await setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, 1100);
    await setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, 1200);
    expect(await getCurrentPriceCents(appDb, bocce.id, NOW)).toBe(1200);
  });

  it('solo l\'admin; importi interi non negativi', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const admin = await insertStaff(ownerDb, 'admin');
    const bocce = await courtByName(ownerDb, 'Bocce');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), reception, bocce.id, 1200), 'FORBIDDEN');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, -1), 'INVALID_INPUT');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), admin, bocce.id, 12.5), 'INVALID_INPUT');
    await expectDomainError(setCourtPrice(makeCtx(appDb, NOW), admin, crypto.randomUUID(), 100), 'NOT_FOUND');
  });
});
```

`apps/backend/src/modules/courts/settings.test.ts`:
```ts
import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { getSettings, updateSettings } from './settings.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('impostazioni', () => {
  it('valori di default', async () => {
    expect(await getSettings(db().appDb)).toEqual({ hours: { open: '08:00', close: '23:00' }, rules: DEFAULT_RULES });
  });

  it('l\'admin cambia orari e regole e vede le prenotazioni future fuori orario', async () => {
    const { appDb, ownerDb } = db();
    const admin = await insertStaff(ownerDb, 'admin');
    const customer = await insertCustomer(ownerDb);
    const late = await insertBookingRow(ownerDb, { customerId: customer, startsAt: rome('2026-11-03T22:00') });
    await insertBookingRow(ownerDb, { customerId: customer, startsAt: rome('2026-11-04T18:00') });
    await insertBookingRow(ownerDb, { customerId: customer, startsAt: rome('2026-11-01T22:00') }); // passata: ignorata

    const result = await updateSettings(makeCtx(appDb, NOW), admin, {
      hours: { open: '09:00', close: '22:00' },
      rules: { maxActiveBookings: 4 },
    });
    expect(result.settings).toEqual({ hours: { open: '09:00', close: '22:00' }, rules: { ...DEFAULT_RULES, maxActiveBookings: 4 } });
    expect(result.bookingsOutsideHours).toEqual([late]);
  });

  it('solo l\'admin; valori non validi rifiutati', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const admin = await insertStaff(ownerDb, 'admin');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), reception, { rules: { maxActiveBookings: 5 } }), 'FORBIDDEN');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { hours: { open: '22:00', close: '09:00' } }), 'INVALID_INPUT');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { rules: { maxActiveBookings: 0 } }), 'INVALID_INPUT');
    await expectDomainError(updateSettings(makeCtx(appDb, NOW), admin, { rules: { bookingHorizonDays: 1.5 } }), 'INVALID_INPUT');
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, moduli `./pricing.js` e `./settings.js` mancanti.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/courts/repository.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';

const COURT_COLUMNS = ['id', 'name', 'sport', 'slot_minutes', 'active'] as const;

export type CourtRow = Awaited<ReturnType<typeof lockCourtShared>> & object;

/** FOR SHARE: le prenotazioni concorrenti non si bloccano tra loro, ma attendono una chiusura in corso. */
export async function lockCourtShared(trx: Kysely<Database>, courtId: string) {
  return trx.selectFrom('courts').select(COURT_COLUMNS).where('id', '=', courtId).forShare().executeTakeFirst();
}

/** FOR UPDATE: usato dalle chiusure per attendere le prenotazioni in corso di inserimento. */
export async function lockCourtExclusive(trx: Kysely<Database>, courtId: string) {
  return trx.selectFrom('courts').select(COURT_COLUMNS).where('id', '=', courtId).forUpdate().executeTakeFirst();
}
```

`apps/backend/src/modules/courts/settings.ts`:
```ts
import { assertValidOpeningHours, TIME_ZONE, type BookingRules, type OpeningHours } from '@palle/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError, isPgError } from '../../domain/errors.js';

export interface FacilitySettings {
  hours: OpeningHours;
  rules: BookingRules;
}

export interface SettingsPatch {
  hours?: OpeningHours;
  rules?: Partial<BookingRules>;
}

export async function getSettings(db: Kysely<Database>): Promise<FacilitySettings> {
  const s = await db.selectFrom('settings').selectAll().executeTakeFirstOrThrow();
  return {
    hours: { open: s.open_time.slice(0, 5), close: s.close_time.slice(0, 5) },
    rules: {
      cancellationWindowMinutes: s.cancellation_window_minutes,
      bookingHorizonDays: s.booking_horizon_days,
      maxActiveBookings: s.max_active_bookings,
      strikeBlockThreshold: s.strike_block_threshold,
    },
  };
}

function validatePatch(patch: SettingsPatch): void {
  if (patch.hours) {
    try {
      assertValidOpeningHours(patch.hours);
    } catch {
      throw new DomainError('INVALID_INPUT', 'Orari di apertura non validi');
    }
  }
  for (const value of Object.values(patch.rules ?? {})) {
    if (!Number.isInteger(value)) throw new DomainError('INVALID_INPUT', 'Le regole devono essere numeri interi');
  }
}

export async function updateSettings(
  ctx: ServiceContext,
  actor: Actor,
  patch: SettingsPatch,
): Promise<{ settings: FacilitySettings; bookingsOutsideHours: string[] }> {
  requireAdmin(actor);
  validatePatch(patch);
  const now = ctx.now();
  try {
    return await ctx.db.transaction().execute(async (trx) => {
      const before = await getSettings(trx);
      const r = patch.rules ?? {};
      await trx
        .updateTable('settings')
        .set({
          open_time: patch.hours?.open ?? before.hours.open,
          close_time: patch.hours?.close ?? before.hours.close,
          cancellation_window_minutes: r.cancellationWindowMinutes ?? before.rules.cancellationWindowMinutes,
          booking_horizon_days: r.bookingHorizonDays ?? before.rules.bookingHorizonDays,
          max_active_bookings: r.maxActiveBookings ?? before.rules.maxActiveBookings,
          strike_block_threshold: r.strikeBlockThreshold ?? before.rules.strikeBlockThreshold,
          updated_by: actor.id,
          updated_at: now,
        })
        .execute();
      const settings = await getSettings(trx);
      // Le prenotazioni esistenti non vengono toccate: le segnaliamo soltanto (spec §2.1).
      const outside = await trx
        .selectFrom('bookings')
        .select('id')
        .where('state', '=', 'active')
        .where('starts_at', '>', now)
        .where(sql<boolean>`(
          (starts_at AT TIME ZONE ${TIME_ZONE})::time < ${settings.hours.open}::time
          OR (ends_at AT TIME ZONE ${TIME_ZONE})::time > ${settings.hours.close}::time
        )`)
        .orderBy('starts_at')
        .execute();
      await writeAudit(trx, actor, now, {
        action: 'settings.updated', entityType: 'settings', entityId: null,
        details: { before: { ...before }, after: { ...settings } },
      });
      return { settings, bookingsOutsideHours: outside.map((b) => b.id) };
    });
  } catch (error) {
    if (isPgError(error, '23514')) throw new DomainError('INVALID_INPUT', 'Valori fuori dai limiti consentiti');
    throw error;
  }
}
```

`apps/backend/src/modules/courts/pricing.ts`:
```ts
import type { Sport } from '@palle/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';

export interface CourtPrice {
  courtId: string;
  name: string;
  sport: Sport;
  slotMinutes: number;
  active: boolean;
  priceCents: number;
}

export async function getCurrentPriceCents(db: Kysely<Database>, courtId: string, at: Date): Promise<number> {
  const row = await db
    .selectFrom('court_prices')
    .select('price_cents')
    .where('court_id', '=', courtId)
    .where('valid_from', '<=', at)
    .orderBy('valid_from', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!row) throw new DomainError('NOT_FOUND', 'Prezzo non configurato per il campo');
  return row.price_cents;
}

export async function listCurrentPrices(db: Kysely<Database>, at: Date): Promise<CourtPrice[]> {
  const rows = await db
    .selectFrom('courts')
    .select(['courts.id', 'courts.name', 'courts.sport', 'courts.slot_minutes', 'courts.active'])
    .select(
      sql<number>`(
        SELECT p.price_cents FROM court_prices p
        WHERE p.court_id = courts.id AND p.valid_from <= ${at}
        ORDER BY p.valid_from DESC, p.id DESC LIMIT 1
      )`.as('price_cents'),
    )
    .orderBy('courts.sort_order')
    .execute();
  return rows.map((r) => ({
    courtId: r.id, name: r.name, sport: r.sport, slotMinutes: r.slot_minutes, active: r.active, priceCents: r.price_cents,
  }));
}

export async function setCourtPrice(ctx: ServiceContext, actor: Actor, courtId: string, priceCents: number): Promise<void> {
  requireAdmin(actor);
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 1_000_000) {
    throw new DomainError('INVALID_INPUT', 'Prezzo non valido');
  }
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const court = await trx.selectFrom('courts').select('id').where('id', '=', courtId).executeTakeFirst();
    if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
    const fromCents = await getCurrentPriceCents(trx, courtId, now);
    await trx.insertInto('court_prices').values({ court_id: courtId, price_cents: priceCents, valid_from: now, created_by: actor.id }).execute();
    await writeAudit(trx, actor, now, {
      action: 'court.price_changed', entityType: 'court', entityId: courtId,
      details: { courtId, fromCents, toCents: priceCents },
    });
  });
}
```

> Nota su `uuidv7()`: gli ID generati nello stesso millisecondo sono crescenti, quindi l'ordinamento `valid_from DESC, id DESC` restituisce l'ultima modifica inserita. Lo verifica il test «due modifiche nello stesso istante».

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(courts): prezzi storicizzati per campo e impostazioni modificabili dall'admin" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Prenotazione standard

**Files:**
- Create: `apps/backend/src/modules/bookings/repository.ts`, `apps/backend/src/modules/bookings/constraints.ts`, `apps/backend/src/modules/bookings/standard.ts`
- Test: `apps/backend/src/modules/bookings/standard.test.ts`

**Interfaces:**
- Consumes:
  - `lockCourtShared`, `getSettings`, `getCurrentPriceCents` (Task 7)
  - `lockCustomerOrFail`, `assertEligible` (Task 6)
  - `findSlot`, `isWithinHorizon`, `horizonEnd` (Task 1–2)
  - `writeAudit`, `enqueueNotification`, `TEMPLATES`, `requireSelfOrStaff` (Task 6)
- Produces:
  - `bookings/repository.ts`:
    - `type Booking = Selectable<BookingsTable>`
    - `lockBooking(trx, id): Promise<Booking | undefined>`
    - `insertBooking(trx, values): Promise<Booking>`
    - `hasOverlappingClosure(trx, courtId, startsAt, endsAt): Promise<boolean>`
    - `countActiveStandardBookings(trx, customerId, from, to): Promise<number>`
  - `bookings/constraints.ts`: `withBookingConstraints<T>(fn: () => Promise<T>): Promise<T>`
  - `bookings/standard.ts`:
    - `interface PreparedSlot { court: CourtRow; slot: Slot; settings: FacilitySettings }`
    - `prepareStandardSlot(trx, courtId, startsAt, now): Promise<PreparedSlot>`
    - `assertStandardBookable(trx, customerId, prepared, now): Promise<void>`
    - `createStandardBooking(ctx, actor, { customerId, courtId, startsAt }): Promise<Booking>`

- [ ] **Step 1: Scrivi il test (deve fallire)**

`apps/backend/src/modules/bookings/standard.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { setCourtPrice } from '../courts/pricing.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00'); // lunedì

async function setup(options: Parameters<typeof insertCustomer>[1] = {}) {
  const t = db();
  const customerId = await insertCustomer(t.ownerDb, options);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  return { t, ctx: makeCtx(t.appDb, NOW), customerId, actor: customerActor(customerId), tennis1 };
}

describe('createStandardBooking', () => {
  it('prenota una fascia libera: stato, prezzo, fine, audit e notifiche', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const booking = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    expect(booking).toMatchObject({
      state: 'active', payment_state: 'due', kind: 'standard', price_cents: 1800, customer_id: customerId, created_by: customerId,
    });
    expect(booking.ends_at.toISOString()).toBe(rome('2026-11-03T19:00').toISOString());
    const audit = await t.ownerDb.selectFrom('audit_log').select('action').where('entity_id', '=', booking.id).execute();
    expect(audit).toEqual([{ action: 'booking.created' }]);
    const outbox = await t.ownerDb.selectFrom('notification_outbox').select(['channel', 'template', 'user_id', 'params']).orderBy('channel').execute();
    expect(outbox).toEqual([
      { channel: 'customer', template: 'booking.confirmed', user_id: customerId, params: { bookingId: booking.id } },
      { channel: 'staff', template: 'staff.booking_created', user_id: null, params: { bookingId: booking.id } },
    ]);
  });

  it('conserva il prezzo della conferma anche se il prezzo cambia dopo (priorità 3)', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const first = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    const admin = await insertStaff(t.ownerDb, 'admin');
    ctx.setNow(new Date(NOW.getTime() + 60_000));
    await setCourtPrice(ctx, admin, tennis1.id, 2500);
    const second = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T18:00') });
    const reread = await t.ownerDb.selectFrom('bookings').select('price_cents').where('id', '=', first.id).executeTakeFirstOrThrow();
    expect([reread.price_cents, second.price_cents]).toEqual([1800, 2500]);
  });

  it('tessera non attivata, tessera bloccata, 2 strike, account in cancellazione (priorità 4)', async () => {
    const cases: Array<[Parameters<typeof insertCustomer>[1], string]> = [
      [{ cardStatus: 'pending' }, 'CARD_NOT_ACTIVE'],
      [{ cardStatus: 'blocked' }, 'CARD_NOT_ACTIVE'],
      [{ status: 'deletion_pending' }, 'ACCOUNT_NOT_ACTIVE'],
    ];
    for (const [options, code] of cases) {
      const { ctx, customerId, actor, tennis1 } = await setup(options);
      await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), code);
    }
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    await insertStrikeRow(t.ownerDb, customerId);
    await insertStrikeRow(t.ownerDb, customerId);
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'STRIKE_BLOCKED');
    const count = await t.ownerDb.selectFrom('bookings').select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow();
    expect(count.n).toBe('0');
  });

  it('solo fasce sulla griglia; l\'ultima fascia termina alle 23:00', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    for (const [courtId, local] of [
      [tennis1.id, '2026-11-03T18:30'], [tennis1.id, '2026-11-03T23:00'], [tennis1.id, '2026-11-03T07:00'], [calcio.id, '2026-11-03T22:00'],
    ] as const) {
      await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId, startsAt: rome(local) }), 'SLOT_NOT_ON_GRID');
    }
    const last = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T22:00') });
    expect(last.ends_at.toISOString()).toBe(rome('2026-11-03T23:00').toISOString());
  });

  it('niente passato; orizzonte di 14 giorni con limite incluso', async () => {
    const { ctx, customerId, actor, tennis1 } = await setup();
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-02T09:00') }), 'SLOT_IN_PAST');
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-02T10:00') }), 'SLOT_IN_PAST');
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-16T10:00') });
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-16T11:00') }), 'SLOT_OUTSIDE_HORIZON');
  });

  it('limite 3 in 14 giorni: contano solo le attive future standard', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00') }); // giocata
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00'), state: 'late_cancelled' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-06T18:00'), state: 'cancelled', paymentState: 'none' });
    await insertBookingRow(t.ownerDb, { customerId, kind: 'special', startsAt: rome('2026-11-07T18:00') });
    for (const day of ['03', '04', '05']) {
      await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${day}T20:00`) });
    }
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-06T20:00') }), 'BOOKING_LIMIT_REACHED');
  });

  it('fascia già presa da altri; fascia sovrapposta dello stesso cliente su altro sport', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'SLOT_TAKEN');
    const calcio = await courtByName(t.ownerDb, 'Calcio');
    await createStandardBooking(ctx, actor, { customerId, courtId: calcio.id, startsAt: rome('2026-11-04T18:30') });
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'CUSTOMER_OVERLAP');
  });

  it('campo disattivato o chiuso', async () => {
    const { t, ctx, customerId, actor, tennis1 } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    await t.ownerDb.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-03T14:00'), ends_at: rome('2026-11-03T18:30'), reason: 'Manutenzione', created_by: admin.id,
    }).execute();
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'COURT_CLOSED');
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T19:00') });
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    await t.ownerDb.updateTable('courts').set({ active: false }).where('id', '=', bocce.id).execute();
    await expectDomainError(createStandardBooking(ctx, actor, { customerId, courtId: bocce.id, startsAt: rome('2026-11-04T18:00') }), 'COURT_INACTIVE');
  });

  it('il cliente prenota solo per sé; la reception per conto di un cliente', async () => {
    const { t, ctx, customerId, tennis1 } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(createStandardBooking(ctx, customerActor(other), { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') }), 'FORBIDDEN');
    const reception = await insertStaff(t.ownerDb, 'reception');
    const booking = await createStandardBooking(ctx, reception, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
    expect(booking.created_by).toBe(reception.id);
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, modulo `./standard.js` mancante.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/bookings/repository.ts`:
```ts
import type { Insertable, Kysely, Selectable } from 'kysely';
import type { BookingsTable, Database } from '../../db/database.js';

export type Booking = Selectable<BookingsTable>;

export async function lockBooking(trx: Kysely<Database>, bookingId: string): Promise<Booking | undefined> {
  return trx.selectFrom('bookings').selectAll().where('id', '=', bookingId).forUpdate().executeTakeFirst();
}

export async function insertBooking(trx: Kysely<Database>, values: Insertable<BookingsTable>): Promise<Booking> {
  return trx.insertInto('bookings').values(values).returningAll().executeTakeFirstOrThrow();
}

export async function hasOverlappingClosure(trx: Kysely<Database>, courtId: string, startsAt: Date, endsAt: Date): Promise<boolean> {
  const row = await trx
    .selectFrom('court_closures')
    .select('id')
    .where('court_id', '=', courtId)
    .where('starts_at', '<', endsAt)
    .where('ends_at', '>', startsAt)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

/** Prenotazioni standard attive con inizio in [from, to] (D3). */
export async function countActiveStandardBookings(trx: Kysely<Database>, customerId: string, from: Date, to: Date): Promise<number> {
  const row = await trx
    .selectFrom('bookings')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('customer_id', '=', customerId)
    .where('kind', '=', 'standard')
    .where('state', '=', 'active')
    .where('starts_at', '>=', from)
    .where('starts_at', '<=', to)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}
```

`apps/backend/src/modules/bookings/constraints.ts`:
```ts
import { DomainError, isPgError } from '../../domain/errors.js';

/** Traduce le violazioni dei vincoli EXCLUDE (SQLSTATE 23P01) in errori di dominio. */
export async function withBookingConstraints<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isPgError(error, '23P01', 'bookings_court_no_overlap')) throw new DomainError('SLOT_TAKEN');
    if (isPgError(error, '23P01', 'bookings_customer_no_overlap')) throw new DomainError('CUSTOMER_OVERLAP');
    throw error;
  }
}
```

`apps/backend/src/modules/bookings/standard.ts`:
```ts
import { findSlot, horizonEnd, isWithinHorizon, type Slot } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireSelfOrStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockCourtShared, type CourtRow } from '../courts/repository.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { getSettings, type FacilitySettings } from '../courts/settings.js';
import { assertEligible } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { countActiveStandardBookings, hasOverlappingClosure, insertBooking, type Booking } from './repository.js';

export interface StandardBookingInput {
  customerId: string;
  courtId: string;
  startsAt: Date;
}

export interface PreparedSlot {
  court: CourtRow;
  slot: Slot;
  settings: FacilitySettings;
}

/** Ordine dei lock: prima il campo (FOR SHARE), poi il cliente (FOR UPDATE). */
export async function prepareStandardSlot(trx: Kysely<Database>, courtId: string, startsAt: Date, now: Date): Promise<PreparedSlot> {
  const court = await lockCourtShared(trx, courtId);
  if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
  if (!court.active) throw new DomainError('COURT_INACTIVE');
  const settings = await getSettings(trx);
  const slot = findSlot(startsAt, court.slot_minutes, settings.hours);
  if (!slot) throw new DomainError('SLOT_NOT_ON_GRID');
  if (slot.startsAt.getTime() <= now.getTime()) throw new DomainError('SLOT_IN_PAST');
  if (!isWithinHorizon(slot.startsAt, now, settings.rules)) throw new DomainError('SLOT_OUTSIDE_HORIZON');
  return { court, slot, settings };
}

/** Da chiamare con il cliente già bloccato (lockCustomerOrFail). */
export async function assertStandardBookable(trx: Kysely<Database>, customerId: string, prepared: PreparedSlot, now: Date): Promise<void> {
  const { court, slot, settings } = prepared;
  await assertEligible(trx, customerId, settings.rules);
  if (await hasOverlappingClosure(trx, court.id, slot.startsAt, slot.endsAt)) throw new DomainError('COURT_CLOSED');
  const active = await countActiveStandardBookings(trx, customerId, now, horizonEnd(now, settings.rules));
  if (active >= settings.rules.maxActiveBookings) throw new DomainError('BOOKING_LIMIT_REACHED');
}

export async function notifyBookingCreated(trx: Kysely<Database>, booking: Booking, now: Date): Promise<void> {
  if (booking.customer_id) {
    await enqueueNotification(trx, {
      channel: 'customer', userId: booking.customer_id, template: TEMPLATES.bookingConfirmed,
      params: { bookingId: booking.id }, scheduledFor: now,
    });
  }
  await enqueueNotification(trx, {
    channel: 'staff', template: TEMPLATES.staffBookingCreated, params: { bookingId: booking.id }, scheduledFor: now,
  });
}

export async function createStandardBooking(ctx: ServiceContext, actor: Actor, input: StandardBookingInput): Promise<Booking> {
  requireSelfOrStaff(actor, input.customerId);
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const prepared = await prepareStandardSlot(trx, input.courtId, input.startsAt, now);
      await lockCustomerOrFail(trx, input.customerId);
      await assertStandardBookable(trx, input.customerId, prepared, now);
      const priceCents = await getCurrentPriceCents(trx, prepared.court.id, now);
      const booking = await insertBooking(trx, {
        court_id: prepared.court.id,
        customer_id: input.customerId,
        kind: 'standard',
        starts_at: prepared.slot.startsAt,
        ends_at: prepared.slot.endsAt,
        price_cents: priceCents,
        created_by: actor.id,
        created_at: now,
      });
      await writeAudit(trx, actor, now, {
        action: 'booking.created', entityType: 'booking', entityId: booking.id,
        details: { courtId: booking.court_id, startsAt: booking.starts_at.toISOString(), priceCents },
      });
      await notifyBookingCreated(trx, booking, now);
      return booking;
    }),
  );
}
```

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(bookings): prenotazione standard con idoneità, limite 3/14, chiusure e prezzo memorizzato" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 9: Test di concorrenza sulle prenotazioni

Questo task dimostra le priorità 1, 2 e 4 sotto carico concorrente reale. Non aggiunge codice di produzione: se un test fallisce, il difetto va corretto nei Task 6–8 indagando la causa (`superpowers:systematic-debugging`), mai indebolendo il test.

**Files:**
- Create: `apps/backend/test/helpers/locks.ts`
- Test: `apps/backend/test/concurrency/booking-race.test.ts`

**Interfaces:**
- Consumes: `createStandardBooking` (Task 8), fixture (Task 3, 5, 6).
- Produces: `waitForLockWaiters(db: Kysely<Database>, count?: number, timeoutMs?: number): Promise<void>`. Attende che almeno `count` sessioni del database di test siano in attesa di un lock; serve a costruire interleaving deterministici.

- [ ] **Step 1: Helper per gli interleaving**

`apps/backend/test/helpers/locks.ts`:
```ts
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../src/db/database.js';

/** Attende che `count` sessioni del database corrente siano bloccate in attesa di un lock di riga. */
export async function waitForLockWaiters(db: Kysely<Database>, count = 1, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `.execute(db);
    if ((rows[0]?.n ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Nessuna sessione in attesa di lock entro ${timeoutMs} ms`);
}
```

- [ ] **Step 2: Scrivi i test di concorrenza**

`apps/backend/test/concurrency/booking-race.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import type { DomainError } from '../../src/domain/errors.js';
import { createStandardBooking } from '../../src/modules/bookings/standard.js';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStrikeRow, makeCtx, rome, type CourtName } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function codesOf(results: PromiseSettledResult<unknown>[]): string[] {
  return results
    .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    .map((r) => (r.reason as DomainError).code)
    .sort();
}

describe('concorrenza: doppie prenotazioni (priorità 1)', () => {
  it('20 clienti sulla stessa fascia: ne vince esattamente uno (5 round)', async () => {
    const { ownerDb, appDb } = db();
    const ctx = makeCtx(appDb, NOW);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');
    for (const hour of ['10', '11', '12', '13', '14']) {
      const customers = await Promise.all(Array.from({ length: 20 }, () => insertCustomer(ownerDb)));
      const startsAt = rome(`2026-11-03T${hour}:00`);
      const results = await Promise.allSettled(
        customers.map((id) => createStandardBooking(ctx, customerActor(id), { customerId: id, courtId: tennis1.id, startsAt })),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(codesOf(results)).toEqual(Array<string>(19).fill('SLOT_TAKEN'));
    }
    const active = await ownerDb.selectFrom('bookings').select('id').where('court_id', '=', tennis1.id).where('state', '=', 'active').execute();
    expect(active).toHaveLength(5);
  });
});

describe('concorrenza: limiti per cliente (priorità 2)', () => {
  it('6 richieste parallele dello stesso cliente: ne passano esattamente 3', async () => {
    const { ownerDb, appDb } = db();
    const ctx = makeCtx(appDb, NOW);
    const customerId = await insertCustomer(ownerDb);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');
    const days = ['03', '04', '05', '06', '07', '08'];
    const results = await Promise.allSettled(
      days.map((d) => createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${d}T18:00`) })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(codesOf(results)).toEqual(['BOOKING_LIMIT_REACHED', 'BOOKING_LIMIT_REACHED', 'BOOKING_LIMIT_REACHED']);
  });

  it('stessa ora su 4 campi diversi in parallelo: ne passa una sola', async () => {
    const { ownerDb, appDb } = db();
    const ctx = makeCtx(appDb, NOW);
    const customerId = await insertCustomer(ownerDb);
    const names: CourtName[] = ['Tennis 1', 'Tennis 2', 'Canestro', 'Bocce'];
    const courts = await Promise.all(names.map((n) => courtByName(ownerDb, n)));
    const results = await Promise.allSettled(
      courts.map((c) => createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: c.id, startsAt: rome('2026-11-03T18:00') })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(codesOf(results)).toEqual(['CUSTOMER_OVERLAP', 'CUSTOMER_OVERLAP', 'CUSTOMER_OVERLAP']);
  });
});

describe('concorrenza: blocco durante la prenotazione (priorità 4)', () => {
  it('il secondo strike viene confermato mentre la prenotazione attende: prenotazione rifiutata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    await insertStrikeRow(ownerDb, customerId);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
    await trx.insertInto('strikes').values({ customer_id: customerId, kind: 'manual', reason: 'concorrenza' }).execute();

    const pending = createStandardBooking(makeCtx(appDb, NOW), customerActor(customerId), {
      customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00'),
    });
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    await expectDomainError(pending, 'STRIKE_BLOCKED');
  });

  it('la tessera viene bloccata mentre la prenotazione attende: prenotazione rifiutata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
    await trx.updateTable('cards').set({ status: 'blocked', block_reason: 'lost' }).where('customer_id', '=', customerId).execute();

    const pending = createStandardBooking(makeCtx(appDb, NOW), customerActor(customerId), {
      customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00'),
    });
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    await expectDomainError(pending, 'CARD_NOT_ACTIVE');
  });
});
```

> Nota: `startTransaction()` (transazione controllata) è disponibile da Kysely 0.28. Se la 0.29.6 avesse un'API diversa, consulta `node_modules/kysely/dist/esm/kysely.d.ts` e adatta solo l'apertura e il commit, senza cambiare lo scenario.

- [ ] **Step 3: Esegui i test**

Esegui: `npm test -w @palle/backend`
Atteso: PASS. Ripeti 3 volte di fila (`for i in 1 2 3; do npm test -w @palle/backend || break; done`) per escludere esiti instabili.

Esegui: `npm run typecheck && npm run lint`
Atteso: nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend/test
git commit -m "test(bookings): concorrenza su doppie prenotazioni, limiti e blocchi" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Pagamenti, saldo dei debiti e azzeramento degli strike

**Files:**
- Create: `apps/backend/src/modules/payments/service.ts`
- Test: `apps/backend/src/modules/payments/service.test.ts`

**Interfaces:**
- Consumes:
  - `lockCustomerOrFail`, `checkEligibility` (Task 6)
  - `lockBooking`, `Booking` (Task 8)
  - `requireStaff`, `requireAdmin`, `writeAudit` (Task 6)
- Produces:
  - `registerPayment(ctx, actor, { bookingId, note? }): Promise<{ paymentId: string; strikesCleared: number }>`
  - `settleAllDebts(ctx, actor, customerId): Promise<{ paymentIds: string[]; totalCents: number; strikesCleared: number }>`
  - `voidPayment(ctx, actor, { paymentId, reason }): Promise<void>`
  - `getOpenDebt(db, customerId): Promise<OpenDebt>`, con `OpenDebt { fineCents; lateCancellationCents; totalCents; bookingIds: string[] }`
  - `recordRefund(trx, actor: StaffActor, booking: Booking, now: Date, note: string): Promise<string>` (inserisce solo la riga `refund`; lo stato della prenotazione lo aggiorna il chiamante)

- [ ] **Step 1: Scrivi il test (deve fallire)**

`apps/backend/src/modules/payments/service.test.ts`:
```ts
import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { checkEligibility } from '../customers/eligibility.js';
import { getOpenDebt, registerPayment, settleAllDebts, voidPayment } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  return { t, ctx: makeCtx(t.appDb, NOW), reception: await insertStaff(t.ownerDb, 'reception'), customerId: await insertCustomer(t.ownerDb) };
}

describe('registerPayment', () => {
  it('registra l\'importo intero memorizzato, collegato a prenotazione e operatore', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), priceCents: 1800 });
    const result = await registerPayment(ctx, reception, { bookingId: booking, note: 'contanti' });
    expect(result.strikesCleared).toBe(0);
    const payment = await t.ownerDb.selectFrom('payments').selectAll().where('id', '=', result.paymentId).executeTakeFirstOrThrow();
    expect(payment).toMatchObject({ booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: reception.id, note: 'contanti' });
    expect(payment.received_at.toISOString()).toBe(NOW.toISOString());
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('paid');
  });

  it('non si paga due volte, né una prenotazione cancellata; il cliente non registra pagamenti', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    await registerPayment(ctx, reception, { bookingId: booking });
    await expectDomainError(registerPayment(ctx, reception, { bookingId: booking }), 'PAYMENT_NOT_DUE');
    const cancelled = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-04T18:00'), state: 'cancelled', paymentState: 'none' });
    await expectDomainError(registerPayment(ctx, reception, { bookingId: cancelled }), 'PAYMENT_NOT_DUE');
    const other = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(registerPayment(ctx, customerActor(customerId), { bookingId: other }), 'FORBIDDEN');
  });

  it('saldare l\'ultima multa azzera TUTTI gli strike, anche quelli manuali (D6, D18)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: unpaid });
    await insertStrikeRow(t.ownerDb, customerId);
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });

    const result = await registerPayment(ctx, reception, { bookingId: unpaid });
    expect(result.strikesCleared).toBe(2);
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES)).toEqual({ eligible: true });
    const strikes = await t.ownerDb.selectFrom('strikes').select(['clear_reason', 'cleared_by']).execute();
    expect(strikes).toEqual([
      { clear_reason: 'payment', cleared_by: reception.id },
      { clear_reason: 'payment', cleared_by: reception.id },
    ]);
  });

  it('pagare una prenotazione normale non azzera gli strike manuali (D18)', async () => {
    const { t, ctx, reception, customerId } = await setup();
    await insertStrikeRow(t.ownerDb, customerId);
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const result = await registerPayment(ctx, reception, { bookingId: future });
    expect(result.strikesCleared).toBe(0);
    const active = await t.ownerDb.selectFrom('strikes').select('id').where('cleared_at', 'is', null).execute();
    expect(active).toHaveLength(1);
  });

  it('con due multe, il primo pagamento non azzera; il secondo sì', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    const b = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-31T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: a });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: b });
    expect((await registerPayment(ctx, reception, { bookingId: a })).strikesCleared).toBe(0);
    expect((await registerPayment(ctx, reception, { bookingId: b })).strikesCleared).toBe(2);
  });
});

describe('settleAllDebts e getOpenDebt', () => {
  it('salda multe e cancellazioni tardive in un\'unica operazione', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const a = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike', priceCents: 1800 });
    await insertBookingRow(t.ownerDb, { customerId, courtName: 'Calcio', startsAt: rome('2026-10-31T18:30'), paymentState: 'unpaid_strike', priceCents: 6000 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T11:00'), state: 'late_cancelled', priceCents: 1000 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') }); // futura: non è un debito
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: a });
    await insertStrikeRow(t.ownerDb, customerId);

    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ fineCents: 7800, lateCancellationCents: 1000, totalCents: 8800 });
    const result = await settleAllDebts(ctx, reception, customerId);
    expect(result).toMatchObject({ totalCents: 8800, strikesCleared: 2 });
    expect(result.paymentIds).toHaveLength(3);
    expect(await getOpenDebt(t.appDb, customerId)).toEqual({ fineCents: 0, lateCancellationCents: 0, totalCents: 0, bookingIds: [] });
  });

  it('senza debiti non registra nulla', async () => {
    const { ctx, reception, customerId } = await setup();
    expect(await settleAllDebts(ctx, reception, customerId)).toEqual({ paymentIds: [], totalCents: 0, strikesCleared: 0 });
  });
});

describe('voidPayment', () => {
  it('solo l\'admin annulla un pagamento errato, con motivazione; la prenotazione torna dovuta', async () => {
    const { t, ctx, reception, customerId } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const { paymentId } = await registerPayment(ctx, reception, { bookingId: booking });
    await expectDomainError(voidPayment(ctx, reception, { paymentId, reason: 'errore' }), 'FORBIDDEN');
    await expectDomainError(voidPayment(ctx, admin, { paymentId, reason: '  ' }), 'INVALID_INPUT');
    await voidPayment(ctx, admin, { paymentId, reason: 'Registrato sulla prenotazione sbagliata' });
    const p = await t.ownerDb.selectFrom('payments').selectAll().where('id', '=', paymentId).executeTakeFirstOrThrow();
    expect(p).toMatchObject({ voided_by: admin.id, void_reason: 'Registrato sulla prenotazione sbagliata' });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('due');
    await expectDomainError(voidPayment(ctx, admin, { paymentId, reason: 'di nuovo' }), 'INVALID_STATE');
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, modulo `./service.js` mancante.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/payments/service.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff, type StaffActor } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockBooking, type Booking } from '../bookings/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';

export interface OpenDebt {
  fineCents: number;
  lateCancellationCents: number;
  totalCents: number;
  bookingIds: string[];
}

const PAYABLE_STATES = new Set(['active', 'late_cancelled']);
const PAYABLE_PAYMENT_STATES = new Set(['due', 'unpaid_strike']);

async function payBooking(trx: Kysely<Database>, actor: StaffActor, booking: Booking, now: Date, note: string | null) {
  if (!PAYABLE_STATES.has(booking.state) || !PAYABLE_PAYMENT_STATES.has(booking.payment_state)) {
    throw new DomainError('PAYMENT_NOT_DUE');
  }
  const { id } = await trx
    .insertInto('payments')
    .values({ booking_id: booking.id, kind: 'payment', amount_cents: booking.price_cents, received_by: actor.id, received_at: now, note })
    .returning('id')
    .executeTakeFirstOrThrow();
  await trx.updateTable('bookings').set({ payment_state: 'paid' }).where('id', '=', booking.id).execute();
  const wasFine = booking.payment_state === 'unpaid_strike';
  await writeAudit(trx, actor, now, {
    action: 'payment.registered', entityType: 'booking', entityId: booking.id,
    details: { paymentId: id, amountCents: booking.price_cents, wasFine },
  });
  return { paymentId: id, wasFine };
}

/** D6/D18: se non restano multe, azzera TUTTI gli strike attivi (anche manuali). */
async function clearStrikesIfNoFines(trx: Kysely<Database>, actor: StaffActor, customerId: string, now: Date): Promise<number> {
  const remaining = await trx
    .selectFrom('bookings')
    .select('id')
    .where('customer_id', '=', customerId)
    .where('payment_state', '=', 'unpaid_strike')
    .limit(1)
    .executeTakeFirst();
  if (remaining) return 0;
  const cleared = await trx
    .updateTable('strikes')
    .set({ cleared_at: now, cleared_by: actor.id, clear_reason: 'payment' })
    .where('customer_id', '=', customerId)
    .where('cleared_at', 'is', null)
    .returning('id')
    .execute();
  if (cleared.length > 0) {
    await writeAudit(trx, actor, now, {
      action: 'strikes.cleared_by_payment', entityType: 'customer', entityId: customerId, details: { count: cleared.length },
    });
  }
  return cleared.length;
}

export async function registerPayment(
  ctx: ServiceContext,
  actor: Actor,
  input: { bookingId: string; note?: string | null },
): Promise<{ paymentId: string; strikesCleared: number }> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, input.bookingId);
    if (!booking) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    const { paymentId, wasFine } = await payBooking(trx, actor, booking, now, input.note ?? null);
    const strikesCleared = head.customer_id && wasFine ? await clearStrikesIfNoFines(trx, actor, head.customer_id, now) : 0;
    return { paymentId, strikesCleared };
  });
}

export async function settleAllDebts(
  ctx: ServiceContext,
  actor: Actor,
  customerId: string,
): Promise<{ paymentIds: string[]; totalCents: number; strikesCleared: number }> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const debts = await trx
      .selectFrom('bookings')
      .selectAll()
      .where('customer_id', '=', customerId)
      .where((eb) =>
        eb.or([
          eb('payment_state', '=', 'unpaid_strike'),
          eb.and([eb('state', '=', 'late_cancelled'), eb('payment_state', '=', 'due')]),
        ]),
      )
      .orderBy('starts_at')
      .forUpdate()
      .execute();
    const paymentIds: string[] = [];
    let totalCents = 0;
    let anyFine = false;
    for (const booking of debts) {
      const { paymentId, wasFine } = await payBooking(trx, actor, booking, now, 'Saldo complessivo');
      paymentIds.push(paymentId);
      totalCents += booking.price_cents;
      anyFine ||= wasFine;
    }
    const strikesCleared = anyFine ? await clearStrikesIfNoFines(trx, actor, customerId, now) : 0;
    return { paymentIds, totalCents, strikesCleared };
  });
}

export async function getOpenDebt(db: Kysely<Database>, customerId: string): Promise<OpenDebt> {
  const rows = await db
    .selectFrom('bookings')
    .select(['id', 'price_cents', 'payment_state'])
    .where('customer_id', '=', customerId)
    .where((eb) =>
      eb.or([
        eb('payment_state', '=', 'unpaid_strike'),
        eb.and([eb('state', '=', 'late_cancelled'), eb('payment_state', '=', 'due')]),
      ]),
    )
    .orderBy('starts_at')
    .execute();
  const fineCents = rows.filter((r) => r.payment_state === 'unpaid_strike').reduce((s, r) => s + r.price_cents, 0);
  const lateCancellationCents = rows.filter((r) => r.payment_state === 'due').reduce((s, r) => s + r.price_cents, 0);
  return { fineCents, lateCancellationCents, totalCents: fineCents + lateCancellationCents, bookingIds: rows.map((r) => r.id) };
}

export async function voidPayment(ctx: ServiceContext, actor: Actor, input: { paymentId: string; reason: string }): Promise<void> {
  requireAdmin(actor);
  const reason = input.reason.trim();
  if (reason.length === 0) throw new DomainError('INVALID_INPUT', 'Motivazione obbligatoria');
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const payment = await trx.selectFrom('payments').selectAll().where('id', '=', input.paymentId).executeTakeFirst();
    if (!payment) throw new DomainError('NOT_FOUND', 'Pagamento inesistente');
    const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', payment.booking_id).executeTakeFirstOrThrow();
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const locked = await trx.selectFrom('payments').selectAll().where('id', '=', input.paymentId).forUpdate().executeTakeFirstOrThrow();
    const booking = await lockBooking(trx, payment.booking_id);
    if (!booking || locked.kind !== 'payment' || locked.voided_at !== null || booking.payment_state !== 'paid') {
      throw new DomainError('INVALID_STATE', 'Il pagamento non può essere annullato');
    }
    await trx.updateTable('payments').set({ voided_at: now, voided_by: actor.id, void_reason: reason }).where('id', '=', locked.id).execute();
    // Torna "dovuta"; se la fascia è già finita, il job di fine fascia applicherà la regola dello strike.
    const paymentState = booking.state === 'closure_cancelled' ? 'none' : 'due';
    await trx.updateTable('bookings').set({ payment_state: paymentState }).where('id', '=', booking.id).execute();
    await writeAudit(trx, actor, now, {
      action: 'payment.voided', entityType: 'booking', entityId: booking.id, reason, details: { paymentId: locked.id },
    });
  });
}

/** Registra la restituzione in contanti; lo stato della prenotazione lo aggiorna il chiamante. */
export async function recordRefund(trx: Kysely<Database>, actor: StaffActor, booking: Booking, now: Date, note: string): Promise<string> {
  const { id } = await trx
    .insertInto('payments')
    .values({ booking_id: booking.id, kind: 'refund', amount_cents: booking.price_cents, received_by: actor.id, received_at: now, note })
    .returning('id')
    .executeTakeFirstOrThrow();
  await writeAudit(trx, actor, now, {
    action: 'payment.refunded', entityType: 'booking', entityId: booking.id, details: { refundId: id, amountCents: booking.price_cents },
  });
  return id;
}
```

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(payments): pagamenti in contanti, saldo debiti, azzeramento strike (D18), storni" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Cancellazione e modifica atomica

**Files:**
- Create: `apps/backend/src/modules/bookings/cancel.ts`, `apps/backend/src/modules/bookings/modify.ts`
- Test: `apps/backend/src/modules/bookings/cancel.test.ts`, `apps/backend/src/modules/bookings/modify.test.ts`

**Interfaces:**
- Consumes:
  - `classifyCancellation`, `canModify` (Task 2)
  - `prepareStandardSlot`, `assertStandardBookable`, `withBookingConstraints`, `insertBooking`, `lockBooking` (Task 8)
  - `recordRefund` (Task 10)
- Produces:
  - `cancelBooking(ctx, actor, bookingId): Promise<{ booking: Booking; kind: 'free' | 'late'; refundId: string | null }>`
  - `modifyBooking(ctx, actor, { bookingId, courtId, startsAt }): Promise<Booking>`

- [ ] **Step 1: Scrivi i test (devono fallire)**

`apps/backend/src/modules/bookings/cancel.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { registerPayment } from '../payments/service.js';
import { cancelBooking } from './cancel.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const START = rome('2026-11-03T18:00');
const before = (minutes: number) => new Date(START.getTime() - minutes * 60_000);

async function bookedAt(now: Date) {
  const t = db();
  const ctx = makeCtx(t.appDb, rome('2026-11-02T10:00'));
  const customerId = await insertCustomer(t.ownerDb);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  const booking = await createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: START });
  ctx.setNow(now);
  return { t, ctx, customerId, tennis1, booking, actor: customerActor(customerId) };
}

describe('cancelBooking', () => {
  it('esattamente 2 ore prima: gratuita e il campo torna libero', async () => {
    const { t, ctx, tennis1, booking, actor } = await bookedAt(before(120));
    const result = await cancelBooking(ctx, actor, booking.id);
    expect(result.kind).toBe('free');
    expect(result.booking).toMatchObject({ state: 'cancelled', payment_state: 'none', cancel_reason: 'cancelled' });
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: START });
  });

  it('meno di 2 ore prima: tardiva, importo dovuto, campo libero, non conta più nel limite', async () => {
    const { t, ctx, customerId, tennis1, booking, actor } = await bookedAt(before(119));
    const result = await cancelBooking(ctx, actor, booking.id);
    expect(result.kind).toBe('late');
    expect(result.booking).toMatchObject({ state: 'late_cancelled', payment_state: 'due' });
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis1.id, startsAt: START });
    for (const day of ['04', '05', '06']) {
      await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${day}T18:00`) });
    }
    const templates = await t.ownerDb.selectFrom('notification_outbox').select('template').where('user_id', '=', customerId).execute();
    expect(templates.map((r) => r.template)).toContain('booking.late_cancelled');
  });

  it('dopo l\'inizio non si cancella; una prenotazione cancellata non si ricancella', async () => {
    const started = await bookedAt(START);
    await expectDomainError(cancelBooking(started.ctx, started.actor, started.booking.id), 'CANCEL_NOT_ALLOWED');
    const fresh = await bookedAt(before(300));
    await cancelBooking(fresh.ctx, fresh.actor, fresh.booking.id);
    await expectDomainError(cancelBooking(fresh.ctx, fresh.actor, fresh.booking.id), 'INVALID_STATE');
  });

  it('un cliente non cancella prenotazioni altrui', async () => {
    const { t, ctx, booking } = await bookedAt(before(300));
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(cancelBooking(ctx, customerActor(other), booking.id), 'FORBIDDEN');
  });

  it('prenotazione pagata: il cliente no; la reception rimborsa se gratuita, non rimborsa se tardiva (A1)', async () => {
    const free = await bookedAt(before(300));
    const reception = await insertStaff(free.t.ownerDb, 'reception');
    await registerPayment(free.ctx, reception, { bookingId: free.booking.id });
    await expectDomainError(cancelBooking(free.ctx, free.actor, free.booking.id), 'ALREADY_PAID');
    const refunded = await cancelBooking(free.ctx, reception, free.booking.id);
    expect(refunded.booking).toMatchObject({ state: 'cancelled', payment_state: 'none' });
    expect(refunded.refundId).not.toBeNull();
    const refund = await free.t.ownerDb.selectFrom('payments').selectAll().where('id', '=', refunded.refundId ?? '').executeTakeFirstOrThrow();
    expect(refund).toMatchObject({ kind: 'refund', amount_cents: 1800, received_by: reception.id });

    const late = await bookedAt(before(60));
    const reception2 = await insertStaff(late.t.ownerDb, 'reception');
    await registerPayment(late.ctx, reception2, { bookingId: late.booking.id });
    const kept = await cancelBooking(late.ctx, reception2, late.booking.id);
    expect(kept.booking).toMatchObject({ state: 'late_cancelled', payment_state: 'paid' });
    expect(kept.refundId).toBeNull();
  });
});
```

`apps/backend/src/modules/bookings/modify.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { setCourtPrice } from '../courts/pricing.js';
import { registerPayment } from '../payments/service.js';
import { modifyBooking } from './modify.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const ctx = makeCtx(t.appDb, NOW);
  const customerId = await insertCustomer(t.ownerDb);
  const actor = customerActor(customerId);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
  const booking = await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00') });
  return { t, ctx, customerId, actor, tennis1, tennis2, booking };
}

async function stateOf(t: ReturnType<typeof db>, id: string) {
  return t.ownerDb.selectFrom('bookings').select(['state', 'payment_state', 'cancel_reason']).where('id', '=', id).executeTakeFirstOrThrow();
}

describe('modifyBooking', () => {
  it('sposta atomicamente con il prezzo attuale (D12)', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    const admin = await insertStaff(t.ownerDb, 'admin');
    await setCourtPrice(ctx, admin, tennis2.id, 2000);
    const moved = await modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') });
    expect(moved).toMatchObject({ state: 'active', court_id: tennis2.id, price_cents: 2000, rescheduled_from: booking.id });
    expect(await stateOf(t, booking.id)).toEqual({ state: 'cancelled', payment_state: 'none', cancel_reason: 'rescheduled' });
  });

  it('se la nuova fascia è occupata resta la vecchia prenotazione', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await createStandardBooking(ctx, customerActor(other), { customerId: other, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') });
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'SLOT_TAKEN');
    expect(await stateOf(t, booking.id)).toEqual({ state: 'active', payment_state: 'due', cancel_reason: null });
  });

  it('se la nuova fascia si sovrappone a un\'altra prenotazione del cliente resta la vecchia', async () => {
    const { t, ctx, customerId, actor, tennis1, tennis2, booking } = await setup();
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-05T18:00') }), 'CUSTOMER_OVERLAP');
    expect((await stateOf(t, booking.id)).state).toBe('active');
  });

  it('con 3 prenotazioni attive si può comunque spostarne una', async () => {
    const { ctx, customerId, actor, tennis1, booking } = await setup();
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T18:00') });
    await createStandardBooking(ctx, actor, { customerId, courtId: tennis1.id, startsAt: rome('2026-11-05T18:00') });
    const moved = await modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis1.id, startsAt: rome('2026-11-06T18:00') });
    expect(moved.state).toBe('active');
  });

  it('sotto le 2 ore o se già pagata non si modifica', async () => {
    const { t, ctx, actor, tennis2, booking } = await setup();
    ctx.setNow(rome('2026-11-03T16:01'));
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'MODIFY_NOT_ALLOWED');
    ctx.setNow(NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    await registerPayment(ctx, reception, { bookingId: booking.id });
    await expectDomainError(modifyBooking(ctx, actor, { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'ALREADY_PAID');
  });

  it('un cliente non modifica prenotazioni altrui', async () => {
    const { t, ctx, tennis2, booking } = await setup();
    const other = await insertCustomer(t.ownerDb);
    await expectDomainError(modifyBooking(ctx, customerActor(other), { bookingId: booking.id, courtId: tennis2.id, startsAt: rome('2026-11-04T19:00') }), 'FORBIDDEN');
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, moduli `./cancel.js` e `./modify.js` mancanti.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/bookings/cancel.ts`:
```ts
import { classifyCancellation } from '@palle/shared';
import type { BookingState, PaymentState } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { isStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { getSettings } from '../courts/settings.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { recordRefund } from '../payments/service.js';
import { lockBooking, type Booking } from './repository.js';

export interface CancelResult {
  booking: Booking;
  kind: 'free' | 'late';
  refundId: string | null;
}

export async function cancelBooking(ctx: ServiceContext, actor: Actor, bookingId: string): Promise<CancelResult> {
  if (actor.type !== 'user') throw new DomainError('FORBIDDEN');
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select(['customer_id', 'kind']).where('id', '=', bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (actor.role === 'customer' && (head.customer_id !== actor.id || head.kind !== 'standard')) {
      throw new DomainError('FORBIDDEN');
    }
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, bookingId);
    if (booking?.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');

    const { rules } = await getSettings(trx);
    const kind = classifyCancellation(booking.starts_at, now, rules);
    if (kind === 'not_allowed') throw new DomainError('CANCEL_NOT_ALLOWED');

    let next: { state: BookingState; paymentState: PaymentState };
    let refundId: string | null = null;
    if (booking.payment_state === 'paid') {
      // A1: le prenotazioni pagate le cancella solo la reception (restituzione dei contanti).
      if (!isStaff(actor)) throw new DomainError('ALREADY_PAID');
      if (kind === 'free') {
        refundId = await recordRefund(trx, actor, booking, now, 'Cancellazione gratuita con rimborso');
        next = { state: 'cancelled', paymentState: 'none' };
      } else {
        next = { state: 'late_cancelled', paymentState: 'paid' };
      }
    } else if (booking.payment_state === 'due') {
      next = kind === 'free' ? { state: 'cancelled', paymentState: 'none' } : { state: 'late_cancelled', paymentState: 'due' };
    } else {
      throw new DomainError('INVALID_STATE');
    }

    const updated = await trx
      .updateTable('bookings')
      .set({
        state: next.state,
        payment_state: next.paymentState,
        cancelled_at: now,
        cancelled_by: actor.id,
        cancel_reason: kind === 'free' ? 'cancelled' : 'late_cancelled',
      })
      .where('id', '=', bookingId)
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAudit(trx, actor, now, {
      action: 'booking.cancelled', entityType: 'booking', entityId: bookingId, details: { kind, refundId },
    });
    if (updated.customer_id) {
      await enqueueNotification(trx, {
        channel: 'customer', userId: updated.customer_id,
        template: kind === 'free' ? TEMPLATES.bookingCancelled : TEMPLATES.bookingLateCancelled,
        params: { bookingId }, scheduledFor: now,
      });
    }
    await enqueueNotification(trx, { channel: 'staff', template: TEMPLATES.staffBookingCancelled, params: { bookingId, kind }, scheduledFor: now });
    return { booking: updated, kind, refundId };
  });
}
```

`apps/backend/src/modules/bookings/modify.ts`:
```ts
import { canModify } from '@palle/shared';
import { writeAudit } from '../../domain/audit.js';
import { requireSelfOrStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { insertBooking, lockBooking, type Booking } from './repository.js';
import { assertStandardBookable, prepareStandardSlot } from './standard.js';

export interface ModifyBookingInput {
  bookingId: string;
  courtId: string;
  startsAt: Date;
}

/** D12: spostamento atomico. Qualsiasi errore annulla tutto e lascia la vecchia prenotazione. */
export async function modifyBooking(ctx: ServiceContext, actor: Actor, input: ModifyBookingInput): Promise<Booking> {
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const head = await trx.selectFrom('bookings').select(['customer_id', 'kind']).where('id', '=', input.bookingId).executeTakeFirst();
      if (!head?.customer_id || head.kind !== 'standard') throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
      const customerId = head.customer_id;
      requireSelfOrStaff(actor, customerId);

      const prepared = await prepareStandardSlot(trx, input.courtId, input.startsAt, now);
      await lockCustomerOrFail(trx, customerId);
      const old = await lockBooking(trx, input.bookingId);
      if (old?.state !== 'active') throw new DomainError('INVALID_STATE', 'La prenotazione non è attiva');
      if (old.payment_state === 'paid') throw new DomainError('ALREADY_PAID');
      if (old.payment_state !== 'due') throw new DomainError('INVALID_STATE');
      if (!canModify(old.starts_at, now, prepared.settings.rules)) throw new DomainError('MODIFY_NOT_ALLOWED');

      await trx
        .updateTable('bookings')
        .set({ state: 'cancelled', payment_state: 'none', cancelled_at: now, cancelled_by: actor.id, cancel_reason: 'rescheduled' })
        .where('id', '=', old.id)
        .execute();
      await assertStandardBookable(trx, customerId, prepared, now);
      const priceCents = await getCurrentPriceCents(trx, prepared.court.id, now);
      const booking = await insertBooking(trx, {
        court_id: prepared.court.id,
        customer_id: customerId,
        kind: 'standard',
        rescheduled_from: old.id,
        starts_at: prepared.slot.startsAt,
        ends_at: prepared.slot.endsAt,
        price_cents: priceCents,
        created_by: actor.id,
        created_at: now,
      });
      await writeAudit(trx, actor, now, {
        action: 'booking.rescheduled', entityType: 'booking', entityId: booking.id,
        details: { previousBookingId: old.id, courtId: booking.court_id, startsAt: booking.starts_at.toISOString(), priceCents },
      });
      await enqueueNotification(trx, {
        channel: 'customer', userId: customerId, template: TEMPLATES.bookingRescheduled,
        params: { bookingId: booking.id, previousBookingId: old.id }, scheduledFor: now,
      });
      await enqueueNotification(trx, {
        channel: 'staff', template: TEMPLATES.staffBookingRescheduled,
        params: { bookingId: booking.id, previousBookingId: old.id }, scheduledFor: now,
      });
      return booking;
    }),
  );
}
```

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(bookings): cancellazione gratuita/tardiva e modifica atomica (D4, D12, A1)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Chiusure dei campi e rimborsi

**Files:**
- Create: `apps/backend/src/modules/closures/service.ts`
- Test: `apps/backend/src/modules/closures/service.test.ts`, `apps/backend/test/concurrency/closure-race.test.ts`

**Interfaces:**
- Consumes:
  - `lockCourtExclusive` (Task 7)
  - `recordRefund` (Task 10)
  - `createStandardBooking` (Task 8, nei test)
  - `waitForLockWaiters` (Task 9)
- Produces:
  - `createClosure(ctx, actor, { courtId, startsAt, endsAt, reason }): Promise<{ closureId: string; cancelledBookingIds: string[]; refundsDue: string[] }>`
  - `listRefundsDue(db): Promise<Array<{ bookingId: string; customerId: string | null; priceCents: number; startsAt: Date }>>`
  - `refundClosedBooking(ctx, actor, { bookingId, note? }): Promise<string>` (restituisce l'id del rimborso)

- [ ] **Step 1: Scrivi i test (devono fallire)**

`apps/backend/src/modules/closures/service.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { createStandardBooking } from '../bookings/standard.js';
import { createClosure, listRefundsDue, refundClosedBooking } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  return {
    t,
    ctx: makeCtx(t.appDb, NOW),
    reception: await insertStaff(t.ownerDb, 'reception'),
    tennis1: await courtByName(t.ownerDb, 'Tennis 1'),
    customerId: await insertCustomer(t.ownerDb),
  };
}

describe('createClosure', () => {
  it('annulla solo le prenotazioni attive sovrapposte, senza debiti, e notifica', async () => {
    const { t, ctx, reception, tennis1, customerId } = await setup();
    const inRange = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T15:00') });
    const paid = await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), startsAt: rome('2026-11-03T16:00'), paymentState: 'paid' });
    const outside = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T19:00') });
    const cancelled = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T17:00'), state: 'cancelled', paymentState: 'none' });
    const otherCourt = await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), courtName: 'Tennis 2', startsAt: rome('2026-11-03T15:00') });

    const result = await createClosure(ctx, reception, {
      courtId: tennis1.id, startsAt: rome('2026-11-03T14:30'), endsAt: rome('2026-11-03T18:00'), reason: 'Rete rotta',
    });
    expect(result.cancelledBookingIds.sort()).toEqual([inRange, paid].sort());
    expect(result.refundsDue).toEqual([paid]);

    const states = await t.ownerDb.selectFrom('bookings').select(['id', 'state', 'payment_state']).execute();
    const byId = new Map(states.map((s) => [s.id, [s.state, s.payment_state]]));
    expect(byId.get(inRange)).toEqual(['closure_cancelled', 'none']);
    expect(byId.get(paid)).toEqual(['closure_cancelled', 'paid']);
    expect(byId.get(outside)).toEqual(['active', 'due']);
    expect(byId.get(cancelled)).toEqual(['cancelled', 'none']);
    expect(byId.get(otherCourt)).toEqual(['active', 'due']);

    const outbox = await t.ownerDb.selectFrom('notification_outbox').select(['channel', 'template']).orderBy('channel').execute();
    expect(outbox).toEqual([
      { channel: 'customer', template: 'booking.closure_cancelled' },
      { channel: 'customer', template: 'booking.closure_cancelled' },
      { channel: 'staff', template: 'staff.closure' },
    ]);
  });

  it('dopo la chiusura le nuove prenotazioni nell\'intervallo sono rifiutate', async () => {
    const { ctx, reception, tennis1, customerId } = await setup();
    await createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T14:00'), endsAt: rome('2026-11-04T08:00'), reason: 'Lavori' });
    await expectDomainError(
      createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T20:00') }),
      'COURT_CLOSED',
    );
    await createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome('2026-11-04T08:00') });
  });

  it('validazioni e permessi', async () => {
    const { ctx, reception, tennis1, customerId } = await setup();
    await expectDomainError(
      createClosure(ctx, customerActor(customerId), { courtId: tennis1.id, startsAt: rome('2026-11-03T14:00'), endsAt: rome('2026-11-03T15:00'), reason: 'x' }),
      'FORBIDDEN',
    );
    await expectDomainError(
      createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T15:00'), endsAt: rome('2026-11-03T15:00'), reason: 'x' }),
      'INVALID_INPUT',
    );
    await expectDomainError(
      createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-01T08:00'), endsAt: rome('2026-11-02T09:00'), reason: 'x' }),
      'INVALID_INPUT',
    );
    await expectDomainError(
      createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T14:00'), endsAt: rome('2026-11-03T15:00'), reason: '   ' }),
      'INVALID_INPUT',
    );
  });
});

describe('rimborsi dopo una chiusura', () => {
  it('elenco dei rimborsi da effettuare e registrazione del rimborso', async () => {
    const { t, ctx, reception, tennis1, customerId } = await setup();
    const paid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T16:00'), paymentState: 'paid', priceCents: 1800 });
    await createClosure(ctx, reception, { courtId: tennis1.id, startsAt: rome('2026-11-03T08:00'), endsAt: rome('2026-11-03T23:00'), reason: 'Allagamento' });
    expect(await listRefundsDue(t.appDb)).toEqual([{ bookingId: paid, customerId, priceCents: 1800, startsAt: rome('2026-11-03T16:00') }]);
    const refundId = await refundClosedBooking(ctx, reception, { bookingId: paid });
    const refund = await t.ownerDb.selectFrom('payments').selectAll().where('id', '=', refundId).executeTakeFirstOrThrow();
    expect(refund).toMatchObject({ kind: 'refund', amount_cents: 1800 });
    expect(await listRefundsDue(t.appDb)).toEqual([]);
    await expectDomainError(refundClosedBooking(ctx, reception, { bookingId: paid }), 'INVALID_STATE');
  });
});
```

`apps/backend/test/concurrency/closure-race.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { createStandardBooking } from '../../src/modules/bookings/standard.js';
import { createClosure } from '../../src/modules/closures/service.js';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('concorrenza: chiusure contro prenotazioni', () => {
  it('prenotazione in attesa mentre si registra una chiusura: viene rifiutata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const admin = await insertStaff(ownerDb, 'admin');
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('courts').select('id').where('id', '=', tennis1.id).forUpdate().execute();
    await trx.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-03T08:00'), ends_at: rome('2026-11-03T23:00'), reason: 'Lavori', created_by: admin.id,
    }).execute();

    const pending = createStandardBooking(makeCtx(appDb, NOW), customerActor(customerId), {
      customerId, courtId: tennis1.id, startsAt: rome('2026-11-03T18:00'),
    });
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    await expectDomainError(pending, 'COURT_CLOSED');
  });

  it('chiusura in attesa mentre si inserisce una prenotazione: la prenotazione viene annullata', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const reception = await insertStaff(ownerDb, 'reception');
    const tennis1 = await courtByName(ownerDb, 'Tennis 1');

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('courts').select('id').where('id', '=', tennis1.id).forShare().execute();
    const { id } = await trx.insertInto('bookings').values({
      court_id: tennis1.id, customer_id: customerId, kind: 'standard',
      starts_at: rome('2026-11-03T18:00'), ends_at: rome('2026-11-03T19:00'), price_cents: 1800,
    }).returning('id').executeTakeFirstOrThrow();

    const pending = createClosure(makeCtx(appDb, NOW), reception, {
      courtId: tennis1.id, startsAt: rome('2026-11-03T08:00'), endsAt: rome('2026-11-03T23:00'), reason: 'Lavori',
    });
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    const result = await pending;
    expect(result.cancelledBookingIds).toEqual([id]);
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, modulo `closures/service.js` mancante.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/closures/service.ts`:
```ts
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockBooking } from '../bookings/repository.js';
import { lockCourtExclusive } from '../courts/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { recordRefund } from '../payments/service.js';

export interface ClosureInput {
  courtId: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
}

export async function createClosure(
  ctx: ServiceContext,
  actor: Actor,
  input: ClosureInput,
): Promise<{ closureId: string; cancelledBookingIds: string[]; refundsDue: string[] }> {
  requireStaff(actor);
  const now = ctx.now();
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > 500) throw new DomainError('INVALID_INPUT', 'Motivo obbligatorio (max 500 caratteri)');
  if (input.endsAt.getTime() <= input.startsAt.getTime()) throw new DomainError('INVALID_INPUT', 'La fine deve seguire l\'inizio');
  if (input.endsAt.getTime() <= now.getTime()) throw new DomainError('INVALID_INPUT', 'La chiusura non può essere nel passato');

  return ctx.db.transaction().execute(async (trx) => {
    const court = await lockCourtExclusive(trx, input.courtId);
    if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
    const { id: closureId } = await trx
      .insertInto('court_closures')
      .values({ court_id: court.id, starts_at: input.startsAt, ends_at: input.endsAt, reason, created_by: actor.id })
      .returning('id')
      .executeTakeFirstOrThrow();

    const affected = await trx
      .updateTable('bookings')
      .set({
        state: 'closure_cancelled',
        payment_state: sql<'paid' | 'none'>`CASE WHEN payment_state = 'paid' THEN 'paid' ELSE 'none' END`,
        cancelled_at: now,
        cancelled_by: actor.id,
        cancel_reason: 'closure',
      })
      .where('court_id', '=', court.id)
      .where('state', '=', 'active')
      .where('starts_at', '<', input.endsAt)
      .where('ends_at', '>', input.startsAt)
      .where('ends_at', '>', now)
      .returning(['id', 'customer_id', 'payment_state'])
      .execute();

    for (const b of affected) {
      if (b.customer_id) {
        await enqueueNotification(trx, {
          channel: 'customer', userId: b.customer_id, template: TEMPLATES.bookingClosureCancelled,
          params: { bookingId: b.id, closureId }, scheduledFor: now,
        });
      }
    }
    await enqueueNotification(trx, {
      channel: 'staff', template: TEMPLATES.staffClosure,
      params: { closureId, courtId: court.id, cancelledCount: affected.length }, scheduledFor: now,
    });
    await writeAudit(trx, actor, now, {
      action: 'closure.created', entityType: 'court_closure', entityId: closureId, reason,
      details: { courtId: court.id, startsAt: input.startsAt.toISOString(), endsAt: input.endsAt.toISOString(), cancelledBookingIds: affected.map((b) => b.id) },
    });
    return {
      closureId,
      cancelledBookingIds: affected.map((b) => b.id),
      refundsDue: affected.filter((b) => b.payment_state === 'paid').map((b) => b.id),
    };
  });
}

export async function listRefundsDue(db: Kysely<Database>) {
  const rows = await db
    .selectFrom('bookings')
    .select(['id', 'customer_id', 'price_cents', 'starts_at'])
    .where('state', '=', 'closure_cancelled')
    .where('payment_state', '=', 'paid')
    .orderBy('starts_at')
    .execute();
  return rows.map((r) => ({ bookingId: r.id, customerId: r.customer_id, priceCents: r.price_cents, startsAt: r.starts_at }));
}

export async function refundClosedBooking(ctx: ServiceContext, actor: Actor, input: { bookingId: string; note?: string | null }): Promise<string> {
  requireStaff(actor);
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, input.bookingId);
    if (booking?.state !== 'closure_cancelled' || booking.payment_state !== 'paid') {
      throw new DomainError('INVALID_STATE', 'Nessun rimborso dovuto per questa prenotazione');
    }
    const refundId = await recordRefund(trx, actor, booking, now, input.note ?? 'Rimborso per chiusura del campo');
    await trx.updateTable('bookings').set({ payment_state: 'none' }).where('id', '=', booking.id).execute();
    return refundId;
  });
}
```

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(closures): chiusure dei campi con annullamento, notifiche e rimborsi" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 13: Strike manuali, condoni e job di fine fascia

**Files:**
- Create: `apps/backend/src/modules/strikes/service.ts`, `apps/backend/src/modules/strikes/end-of-slot.ts`
- Test: `apps/backend/src/modules/strikes/service.test.ts`, `apps/backend/src/modules/strikes/end-of-slot.test.ts`, `apps/backend/test/concurrency/strike-race.test.ts`

**Interfaces:**
- Consumes:
  - `lockCustomerOrFail`, `countActiveStrikes`, `checkEligibility` (Task 6)
  - `getSettings` (Task 7)
  - `lockBooking` (Task 8)
  - `getOpenDebt`, `registerPayment` (Task 10)
- Produces:
  - `assignManualStrike(ctx, actor, { customerId, reason }): Promise<{ strikeId: string; activeStrikes: number; blocked: boolean }>`
  - `removeStrike(ctx, actor, { strikeId, note }): Promise<void>` (solo admin)
  - `waiveBookingDebt(ctx, actor, { bookingId, note }): Promise<{ strikesCleared: number }>` (solo admin)
  - `processEndedSlots(ctx): Promise<{ strikesAssigned: number; unpaidSpecialAlerts: number }>`. Lo scheduler del piano 3 lo chiama ogni minuto dentro `pg_try_advisory_lock`; resta corretto anche se due esecuzioni si sovrappongono.

- [ ] **Step 1: Scrivi i test (devono fallire)**

`apps/backend/src/modules/strikes/end-of-slot.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { getOpenDebt } from '../payments/service.js';
import { processEndedSlots } from './end-of-slot.js';

const db = useTestDatabase();

async function outboxTemplates(t: ReturnType<typeof db>) {
  const rows = await t.ownerDb.selectFrom('notification_outbox').select('template').execute();
  return rows.map((r) => r.template).sort();
}

describe('processEndedSlots', () => {
  it('fascia terminata senza pagamento: strike, multa e notifiche', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const booking = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const result = await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T19:00')));
    expect(result).toEqual({ strikesAssigned: 1, unpaidSpecialAlerts: 0 });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', booking).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('unpaid_strike');
    const strikes = await t.ownerDb.selectFrom('strikes').select(['kind', 'booking_id', 'created_by']).execute();
    expect(strikes).toEqual([{ kind: 'automatic', booking_id: booking, created_by: null }]);
    expect(await getOpenDebt(t.appDb, customerId)).toMatchObject({ fineCents: 1800 });
    expect(await outboxTemplates(t)).toEqual(['staff.booking_unpaid', 'staff.strike', 'strike.assigned']);
  });

  it('pagata o non ancora terminata: nessuno strike', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T17:00'), paymentState: 'paid' });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    expect(await processEndedSlots(makeCtx(t.appDb, new Date(rome('2026-11-03T19:00').getTime() - 1))))
      .toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0 });
  });

  it('cancellazione tardiva non pagata: strike solo alla fine della fascia originale (D4)', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00'), state: 'late_cancelled' });
    expect((await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T18:30')))).strikesAssigned).toBe(0);
    expect((await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T19:00')))).strikesAssigned).toBe(1);
  });

  it('speciale con sola etichetta: nessuno strike, un solo avviso allo staff', async () => {
    const t = db();
    await insertBookingRow(t.ownerDb, { label: 'Evento scuola', startsAt: rome('2026-11-03T18:00') });
    const ctx = makeCtx(t.appDb, rome('2026-11-03T20:00'));
    expect(await processEndedSlots(ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 1 });
    expect(await processEndedSlots(ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0 });
    expect(await outboxTemplates(t)).toEqual(['staff.special_unpaid']);
  });

  it('idempotente anche con due esecuzioni parallele', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });
    const ctx = makeCtx(t.appDb, rome('2026-11-03T19:05'));
    const [a, b] = await Promise.all([processEndedSlots(ctx), processEndedSlots(ctx)]);
    expect(a.strikesAssigned + b.strikesAssigned).toBe(1);
    expect((await processEndedSlots(ctx)).strikesAssigned).toBe(0);
    expect(await t.ownerDb.selectFrom('strikes').select('id').execute()).toHaveLength(1);
  });

  it('dopo ore di fermo recupera tutto e notifica il blocco una sola volta (Review Focus 5)', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    for (const day of ['2026-10-30', '2026-10-31', '2026-11-01']) {
      await insertBookingRow(t.ownerDb, { customerId, startsAt: rome(`${day}T18:00`) });
    }
    const result = await processEndedSlots(makeCtx(t.appDb, rome('2026-11-03T09:00')));
    expect(result.strikesAssigned).toBe(3);
    const templates = await outboxTemplates(t);
    expect(templates.filter((x) => x === 'strike.blocked')).toHaveLength(1);
    expect(templates.filter((x) => x === 'strike.assigned')).toHaveLength(3);
  });
});
```

`apps/backend/src/modules/strikes/service.test.ts`:
```ts
import { DEFAULT_RULES } from '@palle/shared';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { checkEligibility } from '../customers/eligibility.js';
import { assignManualStrike, removeStrike, waiveBookingDebt } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('strike manuali', () => {
  it('la reception assegna strike; al secondo la tessera è bloccata e il cliente avvisato una volta', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    expect(await assignManualStrike(ctx, reception, { customerId, reason: 'Comportamento scorretto' }))
      .toMatchObject({ activeStrikes: 1, blocked: false });
    expect(await assignManualStrike(ctx, reception, { customerId, reason: 'Danni al campo' }))
      .toMatchObject({ activeStrikes: 2, blocked: true });
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
    const blocked = await t.ownerDb.selectFrom('notification_outbox').select('id').where('template', '=', 'strike.blocked').execute();
    expect(blocked).toHaveLength(1);
  });

  it('permessi e motivo obbligatorio', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const customerId = await insertCustomer(t.ownerDb);
    await expectDomainError(assignManualStrike(ctx, customerActor(customerId), { customerId, reason: 'x' }), 'FORBIDDEN');
    await expectDomainError(assignManualStrike(ctx, reception, { customerId, reason: '  ' }), 'INVALID_INPUT');
  });
});

describe('condoni (solo admin, D7)', () => {
  it('rimuovere uno strike richiede l\'admin e una nota', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const s1 = await insertStrikeRow(t.ownerDb, customerId);
    await insertStrikeRow(t.ownerDb, customerId);
    await expectDomainError(removeStrike(ctx, reception, { strikeId: s1, note: 'x' }), 'FORBIDDEN');
    await expectDomainError(removeStrike(ctx, admin, { strikeId: s1, note: '' }), 'INVALID_INPUT');
    await removeStrike(ctx, admin, { strikeId: s1, note: 'Contestazione accolta' });
    expect(await checkEligibility(t.appDb, customerId, DEFAULT_RULES)).toEqual({ eligible: true });
    const s = await t.ownerDb.selectFrom('strikes').selectAll().where('id', '=', s1).executeTakeFirstOrThrow();
    expect(s).toMatchObject({ clear_reason: 'admin_waiver', cleared_by: admin.id, clear_note: 'Contestazione accolta' });
    await expectDomainError(removeStrike(ctx, admin, { strikeId: s1, note: 'di nuovo' }), 'INVALID_STATE');
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'reason']).where('action', '=', 'strike.removed').execute();
    expect(audit).toEqual([{ action: 'strike.removed', reason: 'Contestazione accolta' }]);
  });

  it('condonare il debito di una prenotazione azzera il suo strike', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const unpaid = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: unpaid });
    await expectDomainError(waiveBookingDebt(ctx, reception, { bookingId: unpaid, note: 'x' }), 'FORBIDDEN');
    expect(await waiveBookingDebt(ctx, admin, { bookingId: unpaid, note: 'Errore di registrazione' })).toEqual({ strikesCleared: 1 });
    const b = await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', unpaid).executeTakeFirstOrThrow();
    expect(b.payment_state).toBe('waived');
    const future = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-05T18:00') });
    await expectDomainError(waiveBookingDebt(ctx, admin, { bookingId: future, note: 'x' }), 'INVALID_STATE');
  });
});
```

`apps/backend/test/concurrency/strike-race.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { processEndedSlots } from '../../src/modules/strikes/end-of-slot.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../helpers/fixtures.js';
import { waitForLockWaiters } from '../helpers/locks.js';

const db = useTestDatabase();

describe('concorrenza: pagamento contro job di fine fascia', () => {
  it('pagamento confermato mentre il job attende il lock del cliente: nessuno strike', async () => {
    const { ownerDb, appDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const reception = await insertStaff(ownerDb, 'reception');
    const booking = await insertBookingRow(ownerDb, { customerId, startsAt: rome('2026-11-03T18:00') });

    const trx = await ownerDb.startTransaction().execute();
    await trx.selectFrom('customers').select('user_id').where('user_id', '=', customerId).forUpdate().execute();
    await trx.insertInto('payments').values({
      booking_id: booking, kind: 'payment', amount_cents: 1800, received_by: reception.id, received_at: rome('2026-11-03T18:59'),
    }).execute();
    await trx.updateTable('bookings').set({ payment_state: 'paid' }).where('id', '=', booking).execute();

    const pending = processEndedSlots(makeCtx(appDb, rome('2026-11-03T19:00')));
    await waitForLockWaiters(ownerDb);
    await trx.commit().execute();
    expect(await pending).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0 });
    expect(await ownerDb.selectFrom('strikes').select('id').execute()).toHaveLength(0);
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, moduli `./service.js` e `./end-of-slot.js` mancanti.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/strikes/service.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockBooking } from '../bookings/repository.js';
import { getSettings } from '../courts/settings.js';
import { countActiveStrikes, lockCustomerOrFail } from '../customers/repository.js';

function requiredText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 500) throw new DomainError('INVALID_INPUT', `${field} obbligatorio (max 500 caratteri)`);
  return trimmed;
}

/** Conteggio e notifiche dopo un nuovo strike (manuale o automatico). Il cliente deve essere già bloccato. */
export async function afterStrikeAdded(
  trx: Kysely<Database>,
  customerId: string,
  strikeId: string,
  bookingId: string | null,
  now: Date,
): Promise<{ activeStrikes: number; blocked: boolean }> {
  const { rules } = await getSettings(trx);
  const activeStrikes = await countActiveStrikes(trx, customerId);
  await enqueueNotification(trx, {
    channel: 'customer', userId: customerId, template: TEMPLATES.strikeAssigned,
    params: { strikeId, bookingId }, dedupeKey: `strike:${strikeId}`, scheduledFor: now,
  });
  if (activeStrikes === rules.strikeBlockThreshold) {
    await enqueueNotification(trx, {
      channel: 'customer', userId: customerId, template: TEMPLATES.strikeBlocked,
      params: { strikeId }, dedupeKey: `blocked:${strikeId}`, scheduledFor: now,
    });
  }
  await enqueueNotification(trx, {
    channel: 'staff', template: TEMPLATES.staffStrike, params: { strikeId, customerId, activeStrikes }, scheduledFor: now,
  });
  return { activeStrikes, blocked: activeStrikes >= rules.strikeBlockThreshold };
}

export async function assignManualStrike(
  ctx: ServiceContext,
  actor: Actor,
  input: { customerId: string; reason: string },
): Promise<{ strikeId: string; activeStrikes: number; blocked: boolean }> {
  requireStaff(actor);
  const reason = requiredText(input.reason, 'Motivo');
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, input.customerId);
    const { id } = await trx
      .insertInto('strikes')
      .values({ customer_id: input.customerId, kind: 'manual', reason, created_by: actor.id, created_at: now })
      .returning('id')
      .executeTakeFirstOrThrow();
    const outcome = await afterStrikeAdded(trx, input.customerId, id, null, now);
    await writeAudit(trx, actor, now, { action: 'strike.assigned', entityType: 'customer', entityId: input.customerId, reason, details: { strikeId: id } });
    return { strikeId: id, ...outcome };
  });
}

export async function removeStrike(ctx: ServiceContext, actor: Actor, input: { strikeId: string; note: string }): Promise<void> {
  requireAdmin(actor);
  const note = requiredText(input.note, 'Motivazione');
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('strikes').select('customer_id').where('id', '=', input.strikeId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Strike inesistente');
    await lockCustomerOrFail(trx, head.customer_id);
    const strike = await trx.selectFrom('strikes').selectAll().where('id', '=', input.strikeId).forUpdate().executeTakeFirstOrThrow();
    if (strike.cleared_at !== null) throw new DomainError('INVALID_STATE', 'Lo strike è già stato rimosso');
    await trx
      .updateTable('strikes')
      .set({ cleared_at: now, cleared_by: actor.id, clear_reason: 'admin_waiver', clear_note: note })
      .where('id', '=', strike.id)
      .execute();
    await writeAudit(trx, actor, now, { action: 'strike.removed', entityType: 'customer', entityId: head.customer_id, reason: note, details: { strikeId: strike.id } });
  });
}

export async function waiveBookingDebt(
  ctx: ServiceContext,
  actor: Actor,
  input: { bookingId: string; note: string },
): Promise<{ strikesCleared: number }> {
  requireAdmin(actor);
  const note = requiredText(input.note, 'Motivazione');
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const head = await trx.selectFrom('bookings').select('customer_id').where('id', '=', input.bookingId).executeTakeFirst();
    if (!head) throw new DomainError('NOT_FOUND', 'Prenotazione inesistente');
    if (head.customer_id) await lockCustomerOrFail(trx, head.customer_id);
    const booking = await lockBooking(trx, input.bookingId);
    const waivable = booking !== undefined &&
      (booking.payment_state === 'unpaid_strike' || (booking.state === 'late_cancelled' && booking.payment_state === 'due'));
    if (!waivable) throw new DomainError('INVALID_STATE', 'Nessun debito da condonare');
    await trx.updateTable('bookings').set({ payment_state: 'waived' }).where('id', '=', input.bookingId).execute();
    const cleared = await trx
      .updateTable('strikes')
      .set({ cleared_at: now, cleared_by: actor.id, clear_reason: 'admin_waiver', clear_note: note })
      .where('booking_id', '=', input.bookingId)
      .where('kind', '=', 'automatic')
      .where('cleared_at', 'is', null)
      .returning('id')
      .execute();
    await writeAudit(trx, actor, now, {
      action: 'booking.debt_waived', entityType: 'booking', entityId: input.bookingId, reason: note, details: { strikesCleared: cleared.length },
    });
    return { strikesCleared: cleared.length };
  });
}
```

`apps/backend/src/modules/strikes/end-of-slot.ts`:
```ts
import { sql } from 'kysely';
import { writeAudit } from '../../domain/audit.js';
import { SYSTEM_ACTOR, type ServiceContext } from '../../domain/context.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockBooking } from '../bookings/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { afterStrikeAdded } from './service.js';

const BATCH_SIZE = 200;
const MAX_ROUNDS = 50;

export interface EndOfSlotResult {
  strikesAssigned: number;
  unpaidSpecialAlerts: number;
}

/** Ricontrolla tutto sotto lock: se nel frattempo è arrivato un pagamento, non fa nulla. */
async function strikeIfStillUnpaid(ctx: ServiceContext, bookingId: string, customerId: string, now: Date): Promise<boolean> {
  return ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customerId);
    const b = await lockBooking(trx, bookingId);
    const stillDue = b !== undefined && b.payment_state === 'due' &&
      (b.state === 'active' || b.state === 'late_cancelled') && b.ends_at.getTime() <= now.getTime();
    if (!stillDue) return false;
    await trx.updateTable('bookings').set({ payment_state: 'unpaid_strike' }).where('id', '=', bookingId).execute();
    const { id: strikeId } = await trx
      .insertInto('strikes')
      .values({ customer_id: customerId, booking_id: bookingId, kind: 'automatic', created_at: now })
      .returning('id')
      .executeTakeFirstOrThrow();
    await afterStrikeAdded(trx, customerId, strikeId, bookingId, now);
    await enqueueNotification(trx, {
      channel: 'staff', template: TEMPLATES.staffBookingUnpaid, params: { bookingId }, dedupeKey: `unpaid:${bookingId}:${strikeId}`, scheduledFor: now,
    });
    await writeAudit(trx, SYSTEM_ACTOR, now, { action: 'strike.automatic', entityType: 'booking', entityId: bookingId, details: { strikeId } });
    return true;
  });
}

async function alertUnpaidSpecials(ctx: ServiceContext, now: Date): Promise<number> {
  const rows = await ctx.db
    .selectFrom('bookings')
    .select('id')
    .where('ends_at', '<=', now)
    .where('payment_state', '=', 'due')
    .where('state', 'in', ['active', 'late_cancelled'])
    .where('customer_id', 'is', null)
    .where(sql<boolean>`NOT EXISTS (
      SELECT 1 FROM notification_outbox o WHERE o.dedupe_key = 'unpaid_special:' || bookings.id::text
    )`)
    .limit(500)
    .execute();
  for (const row of rows) {
    await enqueueNotification(ctx.db, {
      channel: 'staff', template: TEMPLATES.staffSpecialUnpaid, params: { bookingId: row.id },
      dedupeKey: `unpaid_special:${row.id}`, scheduledFor: now,
    });
  }
  return rows.length;
}

/** Job di fine fascia (spec §6.6): idempotente e recupera gli arretrati dopo un fermo. */
export async function processEndedSlots(ctx: ServiceContext): Promise<EndOfSlotResult> {
  const now = ctx.now();
  let strikesAssigned = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const candidates = await ctx.db
      .selectFrom('bookings')
      .select(['id', 'customer_id'])
      .where('ends_at', '<=', now)
      .where('payment_state', '=', 'due')
      .where('state', 'in', ['active', 'late_cancelled'])
      .where('customer_id', 'is not', null)
      .orderBy('ends_at')
      .orderBy('id')
      .limit(BATCH_SIZE)
      .execute();
    for (const c of candidates) {
      if (c.customer_id && (await strikeIfStillUnpaid(ctx, c.id, c.customer_id, now))) strikesAssigned++;
    }
    if (candidates.length < BATCH_SIZE) break;
  }
  return { strikesAssigned, unpaidSpecialAlerts: await alertUnpaidSpecials(ctx, now) };
}
```

> Nota: nel test parallelo le due esecuzioni possono selezionare la stessa prenotazione. La seconda attende il lock del cliente, ricontrolla, trova `unpaid_strike` e restituisce `false`. L'indice unico parziale sugli strike automatici attivi è l'ultima rete di sicurezza.

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(strikes): strike manuali, condoni admin e job di fine fascia idempotente" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Prenotazioni speciali e serie ricorrenti

**Files:**
- Create: `apps/backend/src/modules/bookings/special.ts`, `apps/backend/src/modules/bookings/series.ts`
- Test: `apps/backend/src/modules/bookings/special.test.ts`, `apps/backend/src/modules/bookings/series.test.ts`

**Interfaces:**
- Consumes:
  - `consecutiveSlots`, `localDateTime`, `TIME_ZONE` (Task 1)
  - `lockCourtShared`, `getSettings`, `getCurrentPriceCents` (Task 7)
  - `lockCustomerOrFail`, `assertEligible` (Task 6)
  - `insertBooking`, `hasOverlappingClosure`, `withBookingConstraints`, `notifyBookingCreated` (Task 8)
- Produces:
  - `createSpecialBooking(ctx, actor, SpecialBookingInput): Promise<Booking>`
    - `SpecialBookingInput = { courtId; startsAt: Date; slotCount: number; customerId?: string | null; label?: string | null; priceCents?: number; priceNote?: string | null }`
  - `SeriesInput = { courtId; weekday: 1..7; startTime: 'HH:MM'; slotCount; dateFrom: 'YYYY-MM-DD'; dateTo; customerId?; label?; skipDates?: string[] }`
  - `seriesOccurrences(input, slotMinutes, hours): SeriesOccurrence[]`, con `SeriesOccurrence = { date: string; startsAt: Date; endsAt: Date }`
  - `previewSeries(ctx, actor, input): Promise<{ occurrences: SeriesOccurrence[]; conflicts: SeriesConflict[] }>`
    - `SeriesConflict = { date: string; reason: 'SLOT_TAKEN' | 'COURT_CLOSED' | 'SLOT_IN_PAST' }`
  - `createSeries(ctx, actor, input): Promise<{ seriesId: string; bookingIds: string[] }>` (lancia `SERIES_CONFLICT` con `details.conflicts`)

- [ ] **Step 1: Scrivi i test (devono fallire)**

`apps/backend/src/modules/bookings/special.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { createSpecialBooking } from './special.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  return { t, ctx: makeCtx(t.appDb, NOW), reception: await insertStaff(t.ownerDb, 'reception'), calcio: await courtByName(t.ownerDb, 'Calcio') };
}

describe('createSpecialBooking', () => {
  it('giornata intera con etichetta: prezzo di default = somma delle fasce', async () => {
    const { ctx, reception, calcio } = await setup();
    const b = await createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 10, label: 'Torneo scuola' });
    expect(b).toMatchObject({ kind: 'special', customer_id: null, label: 'Torneo scuola', price_cents: 60000, payment_state: 'due' });
    expect(b.ends_at.toISOString()).toBe(rome('2026-11-07T23:00').toISOString());
  });

  it('non può sovrapporsi ad altre prenotazioni del campo', async () => {
    const { t, ctx, reception, calcio } = await setup();
    await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), courtName: 'Calcio', startsAt: rome('2026-11-07T14:00') });
    await expectDomainError(
      createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 10, label: 'Evento' }),
      'SLOT_TAKEN',
    );
  });

  it('prezzo diverso solo con nota', async () => {
    const { ctx, reception, calcio } = await setup();
    const input = { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 2, label: 'Evento', priceCents: 5000 };
    await expectDomainError(createSpecialBooking(ctx, reception, input), 'INVALID_INPUT');
    const b = await createSpecialBooking(ctx, reception, { ...input, priceNote: 'Sconto associazione' });
    expect(b).toMatchObject({ price_cents: 5000, price_note: 'Sconto associazione' });
  });

  it('collegata a un cliente: serve idoneità, ma niente limite 3/14, orizzonte o divieto di sovrapposizione', async () => {
    const { t, ctx, reception } = await setup();
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const customerId = await insertCustomer(t.ownerDb);
    for (const day of ['03', '04', '05']) {
      await createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${day}T18:00`) });
    }
    await createSpecialBooking(ctx, reception, { courtId: tennis2.id, startsAt: rome('2026-11-03T18:00'), slotCount: 1, customerId });
    await createSpecialBooking(ctx, reception, { courtId: tennis2.id, startsAt: rome('2026-12-20T18:00'), slotCount: 1, customerId });

    const blocked = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, blocked);
    await insertStrikeRow(t.ownerDb, blocked);
    await expectDomainError(
      createSpecialBooking(ctx, reception, { courtId: tennis2.id, startsAt: rome('2026-11-06T18:00'), slotCount: 1, customerId: blocked }),
      'STRIKE_BLOCKED',
    );
  });

  it('validazioni e permessi', async () => {
    const { t, ctx, reception, calcio } = await setup();
    await expectDomainError(createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T20:00'), slotCount: 3, label: 'X' }), 'SLOT_NOT_ON_GRID');
    await expectDomainError(createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 1 }), 'INVALID_INPUT');
    await expectDomainError(createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-01T08:00'), slotCount: 1, label: 'X' }), 'SLOT_IN_PAST');
    const customerId = await insertCustomer(t.ownerDb);
    await expectDomainError(
      createSpecialBooking(ctx, customerActor(customerId), { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 1, label: 'X' }),
      'FORBIDDEN',
    );
  });
});
```

`apps/backend/src/modules/bookings/series.test.ts`:
```ts
import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { createSeries, previewSeries } from './series.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  return {
    t, ctx: makeCtx(t.appDb, NOW), reception: await insertStaff(t.ownerDb, 'reception'), tennis1,
    base: { courtId: tennis1.id, weekday: 2, startTime: '18:00', slotCount: 1, dateFrom: '2026-11-03', dateTo: '2026-12-22', label: 'Corso tennis' },
  };
}

describe('serie ricorrenti (D9)', () => {
  it('crea tutte le occorrenze del martedì alle 18:00', async () => {
    const { t, ctx, reception, base } = await setup();
    const { seriesId, bookingIds } = await createSeries(ctx, reception, base);
    expect(bookingIds).toHaveLength(8);
    const rows = await t.ownerDb.selectFrom('bookings').select(['starts_at', 'series_id', 'kind']).orderBy('starts_at').execute();
    expect(rows.every((r) => r.series_id === seriesId && r.kind === 'special')).toBe(true);
    expect(rows.map((r) => DateTime.fromJSDate(r.starts_at, { zone: 'Europe/Rome' }).toFormat('ccc HH:mm'))).toEqual(Array<string>(8).fill('Tue 18:00'));
  });

  it('con un conflitto: anteprima lo segnala, la creazione fallisce senza inserire nulla, si può escludere la data', async () => {
    const { t, ctx, reception, base } = await setup();
    await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), startsAt: rome('2026-11-10T18:00') });
    const preview = await previewSeries(ctx, reception, base);
    expect(preview.occurrences).toHaveLength(8);
    expect(preview.conflicts).toEqual([{ date: '2026-11-10', reason: 'SLOT_TAKEN' }]);
    await expect(createSeries(ctx, reception, base)).rejects.toMatchObject({
      code: 'SERIES_CONFLICT', details: { conflicts: [{ date: '2026-11-10', reason: 'SLOT_TAKEN' }] },
    });
    expect(await t.ownerDb.selectFrom('bookings').select('id').execute()).toHaveLength(1);
    const { bookingIds } = await createSeries(ctx, reception, { ...base, skipDates: ['2026-11-10'] });
    expect(bookingIds).toHaveLength(7);
  });

  it('a cavallo del cambio d\'ora resta alle 08:00 locali (Review Focus 2)', async () => {
    const { ctx, reception, tennis1 } = await setup();
    const preview = await previewSeries(ctx, reception, {
      courtId: tennis1.id, weekday: 7, startTime: '08:00', slotCount: 1, dateFrom: '2027-03-21', dateTo: '2027-04-04', label: 'Corso',
    });
    expect(preview.occurrences.map((o) => o.startsAt.toISOString())).toEqual([
      '2027-03-21T07:00:00.000Z', '2027-03-28T06:00:00.000Z', '2027-04-04T06:00:00.000Z',
    ]);
  });

  it('per un cliente ignora il limite 3/14 e l\'orizzonte', async () => {
    const { t, ctx, reception, base } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const { bookingIds } = await createSeries(ctx, reception, { ...base, label: undefined, customerId, dateTo: '2027-03-16' });
    expect(bookingIds).toHaveLength(20);
  });

  it('validazioni e permessi', async () => {
    const { t, ctx, reception, base } = await setup();
    await expectDomainError(createSeries(ctx, reception, { ...base, dateTo: '2028-01-01' }), 'INVALID_INPUT');
    await expectDomainError(createSeries(ctx, reception, { ...base, weekday: 8 }), 'INVALID_INPUT');
    await expectDomainError(createSeries(ctx, reception, { ...base, startTime: '18:30' }), 'SLOT_NOT_ON_GRID');
    const customerId = await insertCustomer(t.ownerDb);
    await expectDomainError(createSeries(ctx, customerActor(customerId), base), 'FORBIDDEN');
  });
});
```

Esegui: `npm test -w @palle/backend`
Atteso: FAIL, moduli `./special.js` e `./series.js` mancanti.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/bookings/special.ts`:
```ts
import { consecutiveSlots } from '@palle/shared';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { lockCourtShared } from '../courts/repository.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';
import { assertEligible } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { hasOverlappingClosure, insertBooking, type Booking } from './repository.js';
import { notifyBookingCreated } from './standard.js';

export interface SpecialBookingInput {
  courtId: string;
  startsAt: Date;
  slotCount: number;
  customerId?: string | null;
  label?: string | null;
  priceCents?: number;
  priceNote?: string | null;
}

export function resolveOwner(input: { customerId?: string | null; label?: string | null }): { customerId: string | null; label: string | null } {
  const trimmed = input.label?.trim();
  const label = trimmed !== undefined && trimmed.length > 0 ? trimmed : null;
  if (label !== null && label.length > 120) throw new DomainError('INVALID_INPUT', 'Etichetta troppo lunga (max 120)');
  const customerId = input.customerId ?? null;
  if (customerId === null && label === null) throw new DomainError('INVALID_INPUT', 'Serve un cliente oppure un\'etichetta');
  return { customerId, label };
}

/** D10: prenotazione della reception, senza limite 3/14 né orizzonte; mai sovrapposta sul campo. */
export async function createSpecialBooking(ctx: ServiceContext, actor: Actor, input: SpecialBookingInput): Promise<Booking> {
  requireStaff(actor);
  const owner = resolveOwner(input);
  if (!Number.isInteger(input.slotCount) || input.slotCount < 1 || input.slotCount > 20) {
    throw new DomainError('INVALID_INPUT', 'Numero di fasce non valido');
  }
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const court = await lockCourtShared(trx, input.courtId);
      if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
      if (!court.active) throw new DomainError('COURT_INACTIVE');
      const settings = await getSettings(trx);
      const span = consecutiveSlots(input.startsAt, court.slot_minutes, settings.hours, input.slotCount);
      if (!span) throw new DomainError('SLOT_NOT_ON_GRID');
      if (span.startsAt.getTime() <= now.getTime()) throw new DomainError('SLOT_IN_PAST');
      if (owner.customerId) {
        await lockCustomerOrFail(trx, owner.customerId);
        await assertEligible(trx, owner.customerId, settings.rules);
      }
      if (await hasOverlappingClosure(trx, court.id, span.startsAt, span.endsAt)) throw new DomainError('COURT_CLOSED');

      const defaultPrice = (await getCurrentPriceCents(trx, court.id, now)) * input.slotCount;
      const priceCents = input.priceCents ?? defaultPrice;
      const priceNote = input.priceNote?.trim() ?? '';
      if (!Number.isInteger(priceCents) || priceCents < 0) throw new DomainError('INVALID_INPUT', 'Prezzo non valido');
      if (priceCents !== defaultPrice && priceNote.length === 0) {
        throw new DomainError('INVALID_INPUT', 'Un prezzo diverso da quello di listino richiede una nota');
      }

      const booking = await insertBooking(trx, {
        court_id: court.id,
        customer_id: owner.customerId,
        label: owner.label,
        kind: 'special',
        starts_at: span.startsAt,
        ends_at: span.endsAt,
        price_cents: priceCents,
        price_note: priceNote.length > 0 ? priceNote : null,
        created_by: actor.id,
        created_at: now,
      });
      await writeAudit(trx, actor, now, {
        action: 'booking.special_created', entityType: 'booking', entityId: booking.id,
        reason: booking.price_note, details: { courtId: court.id, slotCount: input.slotCount, priceCents, defaultPrice },
      });
      await notifyBookingCreated(trx, booking, now);
      return booking;
    }),
  );
}
```

`apps/backend/src/modules/bookings/series.ts`:
```ts
import { consecutiveSlots, localDateTime, TIME_ZONE, type OpeningHours } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import { lockCourtShared } from '../courts/repository.js';
import { getCurrentPriceCents } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';
import { assertEligible } from '../customers/eligibility.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { withBookingConstraints } from './constraints.js';
import { insertBooking } from './repository.js';
import { resolveOwner } from './special.js';

export interface SeriesInput {
  courtId: string;
  /** Giorno ISO: 1 = lunedì … 7 = domenica. */
  weekday: number;
  startTime: string;
  slotCount: number;
  dateFrom: string;
  dateTo: string;
  customerId?: string | null;
  label?: string | null;
  skipDates?: string[];
}

export interface SeriesOccurrence {
  date: string;
  startsAt: Date;
  endsAt: Date;
}

export interface SeriesConflict {
  date: string;
  reason: 'SLOT_TAKEN' | 'COURT_CLOSED' | 'SLOT_IN_PAST';
}

const MAX_RANGE_DAYS = 366;

export function seriesOccurrences(input: SeriesInput, slotMinutes: number, hours: OpeningHours): SeriesOccurrence[] {
  const from = DateTime.fromISO(input.dateFrom, { zone: TIME_ZONE });
  const to = DateTime.fromISO(input.dateTo, { zone: TIME_ZONE });
  if (!from.isValid || !to.isValid || to.toMillis() < from.toMillis()) throw new DomainError('INVALID_INPUT', 'Intervallo di date non valido');
  if (to.diff(from, 'days').days > MAX_RANGE_DAYS) throw new DomainError('INVALID_INPUT', 'Serie più lunga di un anno');
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7) throw new DomainError('INVALID_INPUT', 'Giorno della settimana non valido');
  if (!Number.isInteger(input.slotCount) || input.slotCount < 1 || input.slotCount > 20) throw new DomainError('INVALID_INPUT', 'Numero di fasce non valido');

  const skip = new Set(input.skipDates ?? []);
  const occurrences: SeriesOccurrence[] = [];
  for (let day = from; day.toMillis() <= to.toMillis(); day = day.plus({ days: 1 })) {
    const date = day.toISODate();
    if (day.weekday !== input.weekday || date === null || skip.has(date)) continue;
    let start: Date;
    try {
      start = localDateTime(date, input.startTime);
    } catch {
      throw new DomainError('INVALID_INPUT', 'Orario non valido');
    }
    const span = consecutiveSlots(start, slotMinutes, hours, input.slotCount);
    if (!span) throw new DomainError('SLOT_NOT_ON_GRID');
    occurrences.push({ date, startsAt: span.startsAt, endsAt: span.endsAt });
  }
  if (occurrences.length === 0) throw new DomainError('INVALID_INPUT', 'Nessuna occorrenza nell\'intervallo');
  return occurrences;
}

async function findSeriesConflicts(
  db: Kysely<Database>,
  courtId: string,
  occurrences: SeriesOccurrence[],
  now: Date,
): Promise<SeriesConflict[]> {
  const first = occurrences[0];
  const last = occurrences[occurrences.length - 1];
  if (!first || !last) return [];
  const [bookings, closures] = await Promise.all([
    db.selectFrom('bookings').select(['starts_at', 'ends_at'])
      .where('court_id', '=', courtId).where('state', '=', 'active')
      .where('starts_at', '<', last.endsAt).where('ends_at', '>', first.startsAt).execute(),
    db.selectFrom('court_closures').select(['starts_at', 'ends_at'])
      .where('court_id', '=', courtId)
      .where('starts_at', '<', last.endsAt).where('ends_at', '>', first.startsAt).execute(),
  ]);
  const overlaps = (o: SeriesOccurrence, r: { starts_at: Date; ends_at: Date }) =>
    r.starts_at.getTime() < o.endsAt.getTime() && r.ends_at.getTime() > o.startsAt.getTime();
  return occurrences.flatMap((o): SeriesConflict[] => {
    if (o.startsAt.getTime() <= now.getTime()) return [{ date: o.date, reason: 'SLOT_IN_PAST' }];
    if (closures.some((c) => overlaps(o, c))) return [{ date: o.date, reason: 'COURT_CLOSED' }];
    if (bookings.some((b) => overlaps(o, b))) return [{ date: o.date, reason: 'SLOT_TAKEN' }];
    return [];
  });
}

export async function previewSeries(
  ctx: ServiceContext,
  actor: Actor,
  input: SeriesInput,
): Promise<{ occurrences: SeriesOccurrence[]; conflicts: SeriesConflict[] }> {
  requireStaff(actor);
  resolveOwner(input);
  const court = await ctx.db.selectFrom('courts').select(['id', 'slot_minutes']).where('id', '=', input.courtId).executeTakeFirst();
  if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
  const { hours } = await getSettings(ctx.db);
  const occurrences = seriesOccurrences(input, court.slot_minutes, hours);
  return { occurrences, conflicts: await findSeriesConflicts(ctx.db, court.id, occurrences, ctx.now()) };
}

/** Tutto o niente: se c'è anche un solo conflitto non viene inserito nulla (spec §2.4). */
export async function createSeries(ctx: ServiceContext, actor: Actor, input: SeriesInput): Promise<{ seriesId: string; bookingIds: string[] }> {
  requireStaff(actor);
  const owner = resolveOwner(input);
  const now = ctx.now();
  return withBookingConstraints(() =>
    ctx.db.transaction().execute(async (trx) => {
      const court = await lockCourtShared(trx, input.courtId);
      if (!court) throw new DomainError('NOT_FOUND', 'Campo inesistente');
      if (!court.active) throw new DomainError('COURT_INACTIVE');
      const settings = await getSettings(trx);
      const occurrences = seriesOccurrences(input, court.slot_minutes, settings.hours);
      if (owner.customerId) {
        await lockCustomerOrFail(trx, owner.customerId);
        await assertEligible(trx, owner.customerId, settings.rules);
      }
      const conflicts = await findSeriesConflicts(trx, court.id, occurrences, now);
      if (conflicts.length > 0) throw new DomainError('SERIES_CONFLICT', 'Alcune date non sono disponibili', { conflicts });

      const firstDate = occurrences[0]?.date ?? input.dateFrom;
      const { id: seriesId } = await trx
        .insertInto('booking_series')
        .values({
          court_id: court.id, customer_id: owner.customerId, label: owner.label, weekday: input.weekday,
          slot_start_local: input.startTime, slot_count: input.slotCount, date_from: firstDate, date_to: input.dateTo, created_by: actor.id,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const priceCents = (await getCurrentPriceCents(trx, court.id, now)) * input.slotCount;
      const bookingIds: string[] = [];
      for (const o of occurrences) {
        const booking = await insertBooking(trx, {
          court_id: court.id, customer_id: owner.customerId, label: owner.label, kind: 'special', series_id: seriesId,
          starts_at: o.startsAt, ends_at: o.endsAt, price_cents: priceCents, created_by: actor.id, created_at: now,
        });
        bookingIds.push(booking.id);
      }
      await writeAudit(trx, actor, now, {
        action: 'series.created', entityType: 'booking_series', entityId: seriesId, details: { count: bookingIds.length, priceCents },
      });
      if (owner.customerId) {
        await enqueueNotification(trx, {
          channel: 'customer', userId: owner.customerId, template: TEMPLATES.bookingConfirmed,
          params: { seriesId, count: bookingIds.length }, scheduledFor: now,
        });
      }
      await enqueueNotification(trx, {
        channel: 'staff', template: TEMPLATES.staffBookingCreated, params: { seriesId, count: bookingIds.length }, scheduledFor: now,
      });
      return { seriesId, bookingIds };
    }),
  );
}
```

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `npm test -w @palle/backend && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(bookings): prenotazioni speciali e serie ricorrenti tutto-o-niente (D9, D10)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 15: Verifica completa, scansione dei segreti e README

**Files:**
- Create: `scripts/secrets-scan.mjs`, `.gitleaks.toml`, `README.md`

**Interfaces:**
- Consumes: tutti gli script npm dei task precedenti.
- Produces:
  - `npm run secrets:scan`: gitleaks su tutta la storia git, tramite Docker;
  - `npm run verify`: lint, typecheck, test, `npm audit --audit-level=high` e scansione dei segreti.

- [ ] **Step 1: Scansione dei segreti**

`.gitleaks.toml`:
```toml
title = "Palle Girate"

[extend]
useDefault = true

[allowlist]
description = "Segnaposto documentati (nessun segreto reale)"
paths = ['''(^|/)\.env\.example$''', '''(^|/)package-lock\.json$''']
```

`scripts/secrets-scan.mjs`:
```js
// Scansiona l'intera storia git con gitleaks (in Docker, nessuna installazione locale).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const image = 'zricethezav/gitleaks:v8.30.1';
const command = [
  'git config --global --add safe.directory /repo',
  'gitleaks git /repo --no-banner --redact --config /repo/.gitleaks.toml',
].join(' && ');

const result = spawnSync('docker', ['run', '--rm', '-v', `${repo}:/repo:ro`, '--entrypoint', 'sh', image, '-c', command], {
  stdio: 'inherit',
});
if (result.error) {
  console.error('Impossibile avviare Docker: è in esecuzione?', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
```

Esegui: `npm run secrets:scan`
Atteso: `no leaks found` ed exit code 0.

Verifica che la scansione funzioni davvero:
1. Crea `tmp-leak.txt` con `aws_secret_access_key = AKIAIOSFODNN7EXAMPLEKEYZZZ1234567890abcd` e committalo su un branch temporaneo (`git switch -c tmp-leak`).
2. Esegui `npm run secrets:scan` e verifica che l'exit code sia diverso da 0.
3. Ripulisci: `git switch main && git branch -D tmp-leak && rm -f tmp-leak.txt`.

- [ ] **Step 2: README**

`README.md`:
````markdown
# Palle Girate

Web app per la gestione delle prenotazioni del centro sportivo Palle Girate: campi, tessere, pagamenti in contanti, strike e notifiche.

- Specifica: `docs/superpowers/specs/2026-10-13-palle-girate-design.md`
- Piani di implementazione: `docs/superpowers/plans/`

## Stato

Piano 1 completato: database, regole e servizi di dominio (prenotazioni, chiusure, pagamenti, strike) con test su PostgreSQL reale.
API HTTP, Telegram, frontend e deploy arrivano nei piani 2–5.

## Prerequisiti

- Node.js 24 LTS
- Docker Desktop (o Docker Engine) in esecuzione: serve per il database e per i test

## Avvio in sviluppo

```bash
npm install
cp .env.example .env        # poi sostituisci TUTTI i valori (vedi i commenti nel file)
docker compose -f compose.yaml -f compose.dev.yaml up -d db
npm run db:migrate -w @palle/backend
```

Per arrestare il database: `docker compose down`.
**Non usare `docker compose down -v`**: il flag `-v` cancella il volume e quindi **tutti i dati**.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm test` | Tutti i test (avvia da solo un PostgreSQL 18 temporaneo in Docker) |
| `npm run lint` | ESLint con regole di sicurezza |
| `npm run typecheck` | Controllo dei tipi TypeScript |
| `npm run secrets:scan` | Cerca segreti nella storia git (gitleaks) |
| `npm run verify` | Tutti i controlli: da eseguire prima di ogni commit importante |

## Struttura

- `packages/shared`: regole pure condivise (fasce orarie, finestre temporali, schemi di validazione)
- `apps/backend`: database, migrazioni e servizi di dominio
- `docs/`: specifica e piani
````

- [ ] **Step 3: Verifica completa**

Esegui: `npm run verify`
Atteso:
- lint, typecheck e test passano;
- `npm audit` non riporta vulnerabilità `high` o `critical`;
- `secrets:scan` riporta `no leaks found`.

Se `npm audit` segnala vulnerabilità alte, aggiorna la dipendenza interessata alla prima versione corretta. Se non è possibile, documenta il motivo nel commit **e chiedi conferma** prima di procedere: non disattivare il controllo.

- [ ] **Step 4: Commit**

```bash
git add scripts .gitleaks.toml README.md
git commit -m "chore: verifica completa, scansione segreti con gitleaks e README" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Copertura della spec in questo piano

| Spec | Dove |
|---|---|
| §2.1 campi, griglia, prezzi storicizzati, durate fisse | Task 1, 3, 7 |
| §2.3 tessera, attivazione in presenza, sostituzione, idoneità | Task 6 |
| §2.4 standard, limite 3/14, sovrapposizioni, orizzonte, speciali, serie, modifica, cancellazione | Task 8, 11, 14 |
| §2.5 chiusure e rimborsi | Task 12 |
| §2.6 pagamenti, saldo complessivo, storni, annullamenti | Task 10, 11, 12 |
| §2.7 strike automatici e manuali, blocco, multa, D18, condoni | Task 10, 13 |
| §5 modello dati, vincoli, ruoli DB | Task 3, 5 |
| §6.1–6.6, §6.8 flussi | Task 8–13 |
| §7.4 cifratura con rotazione (libreria) | Task 4 |
| §11 unità, integrazione, concorrenza, statica, audit, segreti | Task 1–15 |

**Rimandato ai piani successivi** (non dimenticato):
- §2.2 API della bacheca, §7 autenticazione e HTTP, comando `keys:rotate`, `admin:create`, reset di emergenza → piano 2.
- §2.8 contestazioni, §2.9 cancellazione dell'account, §2.11 invio delle notifiche e promemoria, §8 Telegram → piano 3.
- §2.12 report ed export, §9 interfaccia, §2.13 lingue → piano 4.
- §10 Docker completo, backup e ripristino, E2E, documentazione operativa, hook pre-commit → piano 5.
