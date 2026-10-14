# Palle Girate — Piano 2: API HTTP e sicurezza

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** esporre i servizi di dominio del piano 1 come API HTTP sicura. Il piano copre:
- autenticazione con sessioni lato server, password Argon2id e password temporanee;
- permessi per ruolo su ogni route, CSRF, rate limit e header di sicurezza;
- bacheca pubblica, area cliente, gestionale reception e admin;
- comandi CLI per l'admin e per la rotazione delle chiavi.

**Architecture:**
- **Composizione:** `buildApp(deps)` crea un'istanza Fastify 5 con dipendenze iniettate (`db`, `cipher`, `now`, `config`). I test usano `app.inject()` contro un PostgreSQL 18 reale.
- **Rotte:** sono sottili. Validano l'input con schemi Zod (condivisi in `@palle/shared` per il frontend), chiamano i servizi del piano 1 e mappano `DomainError` in risposte JSON `{ error: { code, details? } }`.
- **Hook globale di accesso:**
  - risolve la sessione dal cookie;
  - applica il controllo CSRF/Origin sulle richieste che modificano dati;
  - nega ogni route che non dichiara `config.access`.
- **Sessioni:** stanno in PostgreSQL e sono revocabili subito.

**Tech Stack:** Fastify 5.12.7, @fastify/cookie 11.1.3, @fastify/helmet 13.2.0, @fastify/rate-limit 11.2.1, argon2 0.45.1, Zod 4, Kysely 0.29, Vitest 5, Testcontainers.

**Spec:** `docs/superpowers/specs/2026-10-13-palle-girate-design.md` (§2.2, §2.10, §7, §10). Base: piano 1 su `main` (`bf2407a`).

**Fuori da questo piano:**
- Telegram ed email: **eliminati** (D21). Gli eventi restano solo nella `notification_outbox`, senza invio. Lo scheduler dei job → piano 3.
- Contestazioni e cancellazione dell'account → piano 3.
- Report ed export → piano 4.
- Frontend → piano 4.
- Docker per backend e frontend, Caddy, backup → piano 5.

## Global Constraints

**Ambiente e codice**
- Node 24, TypeScript 6.0.3, ESM con import `.js`, versioni esatte (`save-exact`).
- Codice in inglese, commenti e documentazione in italiano.
- Linter rigoroso anche nei test: si adatta solo la sintassi, mai le asserzioni.
- Le regole di business stanno **solo** nei servizi di dominio. Le rotte validano la forma dell'input, identificano l'attore e chiamano i servizi.
- **Tempo:** si usa solo `deps.now()`. `new Date()` è ammesso solo nelle radici di composizione `src/server.ts` e `src/cli/run.ts`.
- **Database:** l'API usa solo il ruolo `palle_app`, via `DATABASE_URL`. Il proprietario serve solo alle migrazioni.

**Password e sessioni**
- **Password:** Argon2id con `memoryCost 19456` KiB, `timeCost 2`, `parallelism 1`. Lunghezza 10–128. Rifiutate quelle comuni e quelle uguali al login o che lo contengono.
- **Password temporanee:** 16 caratteri da CSPRNG, con `must_change_password = true`.
- **Cookie di sessione:**
  - `__Host-pg_session` quando `COOKIE_SECURE=true` (default), altrimenti `pg_session`;
  - flag `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` secondo la config.
- **Token:** 32 byte casuali (base64url, 43 caratteri). Nel DB c'è solo l'hash SHA-256 esadecimale.
- **Durata:** 30 giorni scorrevoli per i clienti, 12 ore scorrevoli per lo staff. La scadenza si rinnova al massimo ogni 5 minuti.
- **Revoca delle sessioni:** al login (sessione precedente), al logout, al cambio password (tutte), alla password temporanea (tutte), alla disattivazione dello staff (tutte), al reset di emergenza (tutte).

**CSRF e protezioni HTTP**
- **Token CSRF:** `base64url(SHA-256("csrf:" + tokenSessione))`, inviato nell'header `x-csrf-token`, obbligatorio su POST, PUT, PATCH e DELETE quando c'è una sessione.
- **Header `Origin`:** se presente deve essere uguale a `APP_ORIGIN`, altrimenti risposta 403 `CSRF_FAILED`.
- **Formato degli errori:** `{ "error": { "code": "<CODICE>", "details"?: {...} } }`.
  - Un cliente che chiede una risorsa altrui riceve `404 NOT_FOUND`, mai `403`, per non rivelare che la risorsa esiste.
- **Limiti:** corpo massimo 32 KiB; campi sconosciuti rifiutati (`.strict()`); ID solo UUID.
- **Login:** rate limit 20 al minuto per IP. Dopo 5 tentativi falliti in 15 minuti l'account è bloccato per 15 minuti (`429 TOO_MANY_ATTEMPTS`). La risposta di errore è identica per utente inesistente, password sbagliata e account disattivato (`401 INVALID_CREDENTIALS`).
- **Header di sicurezza:** CSP `default-src 'self'`, `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`; HSTS solo con `COOKIE_SECURE=true`.

**Struttura delle API**
- **Prefissi:**
  - `/api/public/*` (anonimo);
  - `/api/auth/*`;
  - `/api/me/*` (cliente);
  - `/api/staff/*` (reception e admin);
  - `/api/admin/*` (solo admin).
- **Dichiarazione di accesso:** ogni route dichiara `config.access` ∈ `public | authenticated | customer | staff | admin`.

**Commit:** con la riga `Co-Authored-By` prevista dalle istruzioni di attribuzione di chi scrive il commit.

## Review Focus

1. **Sessione dopo un cambio di password o una disattivazione.** Il vecchio cookie deve smettere di funzionare subito: chi ha cambiato password su un altro dispositivo, o un operatore disattivato, non deve restare dentro. Test nei Task 2, 4 e 9.
2. **Cliente che prova gli ID altrui.** Deve ricevere 404, senza indizi sull'esistenza della risorsa. Test nel Task 6.
3. **Input malformato.** ID non UUID, JSON rotto, campi sconosciuti o corpo troppo grande danno 400 o 413, mai 500. Test nei Task 3 e 10.
4. **Login: utente sconosciuto, password sbagliata o account disattivato** danno la stessa risposta 401. Test nel Task 4.
5. **Orari nelle richieste.** `startsAt` senza fuso orario viene rifiutato con 400 (niente interpretazioni ambigue). Le date della bacheca e dell'agenda sono giorni locali di Roma. Test nei Task 5 e 6.

---

## Mappa dei file

```
packages/shared/src/schemas/api.ts            # schemi Zod delle richieste (condivisi con il frontend)
apps/backend/src/db/migrations/0004_sessions.sql
apps/backend/src/security/password.ts          # Argon2id, politica, password temporanee
apps/backend/src/security/common-passwords.ts
apps/backend/src/security/sessions.ts          # sessioni, cookie, CSRF
apps/backend/src/modules/accounts/service.ts   # login, cambio password, password temporanee, account reception
apps/backend/src/modules/board/service.ts      # disponibilità pubblica
apps/backend/src/modules/customers/queries.ts  # schede cliente, ricerca, prenotazioni del cliente
apps/backend/src/modules/bookings/queries.ts   # agenda, non pagate
apps/backend/src/http/types.ts                 # tipi e augmentation di Fastify
apps/backend/src/http/app.ts                   # buildApp
apps/backend/src/http/hooks.ts                 # sessione, CSRF/Origin, accesso
apps/backend/src/http/errors.ts                # DomainError → HTTP
apps/backend/src/http/validation.ts            # parse() Zod e schemi comuni
apps/backend/src/http/dto.ts                   # serializzazione delle prenotazioni
apps/backend/src/http/routes/{health,auth,public,me,staff-customers,staff-bookings,admin}.ts
apps/backend/src/cli/{io,run,admin-create,admin-emergency-reset,keys-rotate}.ts
apps/backend/src/server.ts                     # avvio del server
apps/backend/test/helpers/http.ts              # makeApp, sessioni di test
apps/backend/test/http/*.test.ts
```

---

### Task 1: Annullo dei pagamenti in sequenza senza conflitti di strike (requisito d'ingresso)

Questo task chiude il residuo del piano 1. Uno strike riattivato può collidere con l'indice unico degli strike automatici attivi, oppure lasciare una multa in stato `due` con uno strike attivo.

**Files:**
- Modify: `apps/backend/src/modules/payments/service.ts` (in `voidPayment`, il blocco che ripristina gli strike)
- Test: `apps/backend/src/modules/payments/service.test.ts`

**Interfaces:**
- Consumes: `voidPayment`, `registerPayment`, `getOpenDebt` (payments), `processEndedSlots` (strikes/end-of-slot), `checkEligibility`.
- Produces: nessuna nuova firma. Nuovo comportamento di `voidPayment`:
  - non ripristina uno strike automatico se la sua prenotazione ne ha già un altro attivo;
  - riporta a `unpaid_strike` ogni prenotazione che ritrova il proprio strike automatico.

- [ ] **Step 1: Scrivi i test (devono fallire)**

Aggiungi in fondo a `apps/backend/src/modules/payments/service.test.ts`. Riusa gli import già presenti e aggiungi quelli mancanti in cima al file: `processEndedSlots` da `../strikes/end-of-slot.js`, `DEFAULT_RULES` da `@palle/shared` e `checkEligibility` da `../customers/eligibility.js`, se non ci sono già.
```ts
describe('annullo di pagamenti in sequenza (requisito d\'ingresso del piano 2)', () => {
  async function twoFinesBothPaid() {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const f1 = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-30T18:00'), paymentState: 'unpaid_strike' });
    const f2 = await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-10-31T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: f1 });
    await insertStrikeRow(t.ownerDb, customerId, { bookingId: f2 });
    const q1 = await registerPayment(ctx, reception, { bookingId: f1 });
    const q2 = await registerPayment(ctx, reception, { bookingId: f2 });
    expect([q1.strikesCleared, q2.strikesCleared]).toEqual([0, 2]);
    const paymentStateOf = async (id: string) =>
      (await t.ownerDb.selectFrom('bookings').select('payment_state').where('id', '=', id).executeTakeFirstOrThrow()).payment_state;
    const activeAutomaticOf = async (id: string) =>
      (await t.ownerDb.selectFrom('strikes').select('id').where('booking_id', '=', id).where('kind', '=', 'automatic').where('cleared_at', 'is', null).execute()).length;
    return { t, ctx, admin, customerId, f1, f2, q1, q2, paymentStateOf, activeAutomaticOf };
  }

  it('senza job in mezzo: annullando Q1 e poi Q2 entrambe tornano multe e il cliente resta bloccato', async () => {
    const s = await twoFinesBothPaid();
    await voidPayment(s.ctx, s.admin, { paymentId: s.q1.paymentId, reason: 'Errore di cassa' });
    expect(await s.paymentStateOf(s.f1)).toBe('due');
    await voidPayment(s.ctx, s.admin, { paymentId: s.q2.paymentId, reason: 'Errore di cassa' });
    expect([await s.paymentStateOf(s.f1), await s.paymentStateOf(s.f2)]).toEqual(['unpaid_strike', 'unpaid_strike']);
    expect(await checkEligibility(s.t.appDb, s.customerId, DEFAULT_RULES)).toEqual({ eligible: false, reason: 'STRIKE_BLOCKED' });
    expect(await getOpenDebt(s.t.appDb, s.customerId)).toMatchObject({ fineCents: 3600 });
    expect((await processEndedSlots(s.ctx)).failedBookingIds).toEqual([]);
  });

  it('con il job in mezzo: nessun errore di indice e un solo strike automatico attivo per multa', async () => {
    const s = await twoFinesBothPaid();
    await voidPayment(s.ctx, s.admin, { paymentId: s.q1.paymentId, reason: 'Errore di cassa' });
    expect((await processEndedSlots(s.ctx)).strikesAssigned).toBe(1);
    await voidPayment(s.ctx, s.admin, { paymentId: s.q2.paymentId, reason: 'Errore di cassa' });
    expect([await s.activeAutomaticOf(s.f1), await s.activeAutomaticOf(s.f2)]).toEqual([1, 1]);
    expect([await s.paymentStateOf(s.f1), await s.paymentStateOf(s.f2)]).toEqual(['unpaid_strike', 'unpaid_strike']);
    expect(await processEndedSlots(s.ctx)).toEqual({ strikesAssigned: 0, unpaidSpecialAlerts: 0, failedBookingIds: [] });
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/modules/payments`
Atteso: FAIL.
- Il primo test fallisce su `['due', 'unpaid_strike']`: F1 resta `due` anche se il suo strike è stato riattivato.
- Il secondo fallisce con `23505` su `strikes_one_active_automatic_per_booking`.

- [ ] **Step 2: Implementa**

In `voidPayment` sostituisci il blocco che inizia con il commento `// D18: ripristina gli strike...` e termina con la query `.returning('id').execute();` di `restored` con:
```ts
    // D18: ripristina gli strike che questo pagamento aveva azzerato (prima di calcolare lo stato della prenotazione).
    // Uno strike automatico NON viene ripristinato se la sua prenotazione ne ha già un altro attivo (indice unico);
    // ogni altra prenotazione che ritrova il proprio strike automatico torna in multa, così D18 e il debito restano coerenti.
    const candidates = await trx
      .selectFrom('strikes')
      .select(['id', 'kind', 'booking_id'])
      .where('cleared_by_payment_id', '=', locked.id)
      .where('clear_reason', '=', 'payment')
      .where('cleared_at', 'is not', null)
      .forUpdate()
      .execute();
    const restoredIds: string[] = [];
    for (const strike of candidates) {
      if (strike.kind === 'automatic' && strike.booking_id !== null) {
        const alreadyActive = await trx
          .selectFrom('strikes')
          .select('id')
          .where('booking_id', '=', strike.booking_id)
          .where('kind', '=', 'automatic')
          .where('cleared_at', 'is', null)
          .limit(1)
          .executeTakeFirst();
        if (alreadyActive) continue;
      }
      await trx
        .updateTable('strikes')
        .set({ cleared_at: null, cleared_by: null, clear_reason: null, clear_note: null, cleared_by_payment_id: null })
        .where('id', '=', strike.id)
        .execute();
      restoredIds.push(strike.id);
      if (strike.kind === 'automatic' && strike.booking_id !== null && strike.booking_id !== booking.id) {
        await trx
          .updateTable('bookings')
          .set({ payment_state: 'unpaid_strike' })
          .where('id', '=', strike.booking_id)
          .where('payment_state', '=', 'due')
          .where('state', 'in', ['active', 'late_cancelled'])
          .execute();
      }
    }
```
Nell'audit `payment.voided` sostituisci `restoredStrikeIds: restored.map((r) => r.id)` con `restoredStrikeIds: restoredIds`.

> Le prenotazioni aggiornate appartengono allo stesso cliente, il cui lock è già preso. Sono multe di fasce già finite, quindi l'aggiornamento non può entrare in conflitto con nuove prenotazioni.

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `cd apps/backend && npx vitest run src/modules/payments src/modules/strikes`, poi `npm test && npm run typecheck && npm run lint` dalla radice.
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend/src/modules/payments
git commit -m "fix(payments): annullo in sequenza senza conflitti di strike automatici"
```

---

### Task 2: Password, sessioni e account

**Files:**
- Create: `apps/backend/src/db/migrations/0004_sessions.sql`
- Modify: `apps/backend/src/db/database.ts` (tabella `sessions`)
- Modify: `apps/backend/src/domain/errors.ts` (nuovi codici)
- Modify: `apps/backend/package.json` (dipendenze HTTP e argon2)
- Create: `apps/backend/src/security/common-passwords.ts`, `apps/backend/src/security/password.ts`, `apps/backend/src/security/sessions.ts`
- Create: `apps/backend/src/modules/accounts/service.ts`
- Test: `apps/backend/src/security/password.test.ts`, `apps/backend/src/security/sessions.test.ts`, `apps/backend/src/modules/accounts/service.test.ts`

**Interfaces:**
- Produces:
  - `DomainErrorCode` aggiunge: `'UNAUTHENTICATED' | 'INVALID_CREDENTIALS' | 'WRONG_PASSWORD' | 'WEAK_PASSWORD' | 'PASSWORD_CHANGE_REQUIRED' | 'CSRF_FAILED' | 'TOO_MANY_ATTEMPTS' | 'LOGIN_TAKEN'`
  - `security/password.ts`:
    - `hashPassword(plain): Promise<string>`, `verifyPassword(hash, plain): Promise<boolean>`
    - `checkPasswordPolicy(plain, login?): PasswordProblem | null`, con `PasswordProblem = 'TOO_SHORT' | 'TOO_LONG' | 'TOO_COMMON' | 'CONTAINS_LOGIN'`
    - `assertPasswordPolicy(plain, login?): void` (lancia `WEAK_PASSWORD` con `details.problem`)
    - `generateTemporaryPassword(): string`
  - `security/sessions.ts`:
    - `SESSION_TTL_MS: Record<UserRole, number>`, `sessionCookieName(secure: boolean): string`
    - `hashToken(token): string`, `csrfTokenFor(token): string`, `safeEqual(a, b): boolean`
    - `SessionInfo { sessionId; userId; role: UserRole; mustChangePassword: boolean; locale: Locale; token: string; expiresAt: Date; touched: boolean }`
    - `createSession(db, user: { id: string; role: UserRole }, now, userAgent?): Promise<{ token: string; expiresAt: Date }>`
    - `resolveSession(db, token, now): Promise<SessionInfo | null>`
    - `revokeSession(db, sessionId, now): Promise<void>`, `revokeAllSessions(db, userId, now): Promise<number>`
  - `modules/accounts/service.ts`:
    - `LoginUser { id; role: UserRole; mustChangePassword: boolean; locale: Locale }`
    - `authenticate(db, login, password): Promise<LoginUser | null>`
    - `changePassword(ctx, actor: UserActor, { currentPassword, newPassword }): Promise<void>`
    - `setTemporaryPassword(ctx, actor, targetUserId): Promise<string>`
    - `createStaffAccount(ctx, actor, { login }): Promise<{ userId: string; temporaryPassword: string }>`
    - `setStaffAccountStatus(ctx, actor, userId, status: 'active' | 'disabled'): Promise<void>`
    - `listStaffAccounts(db): Promise<StaffAccount[]>`, `STAFF_LOGIN_RE`

- [ ] **Step 1: Dipendenze, migrazione, tipi, codici d'errore**

In `apps/backend/package.json` aggiungi a `dependencies`:
```json
"@fastify/cookie": "11.1.3",
"@fastify/helmet": "13.2.0",
"@fastify/rate-limit": "11.2.1",
"argon2": "0.45.1",
"fastify": "5.12.7",
```
Esegui: `npm install`. Atteso: nessun errore. `argon2` scarica binari precompilati per win32 e linux.

`apps/backend/src/db/migrations/0004_sessions.sql`:
```sql
-- Sessioni lato server (spec §7.1): nel DB solo l'hash SHA-256 del token, revocabili subito.
CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id      uuid NOT NULL REFERENCES users (id),
  created_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  user_agent   text CHECK (char_length(user_agent) <= 200)
);
CREATE INDEX sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;

GRANT SELECT, INSERT ON sessions TO palle_app;
GRANT UPDATE (last_seen_at, expires_at, revoked_at) ON sessions TO palle_app;
```

In `apps/backend/src/db/database.ts` aggiungi la tabella e la chiave in `Database`:
```ts
export interface SessionsTable {
  id: Generated<string>;
  token_hash: string;
  user_id: string;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  user_agent: string | null;
}
```
In `export interface Database` aggiungi `sessions: SessionsTable;`.

In `apps/backend/src/domain/errors.ts` aggiungi in fondo all'unione `DomainErrorCode`:
```ts
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'WRONG_PASSWORD'
  | 'WEAK_PASSWORD'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'CSRF_FAILED'
  | 'TOO_MANY_ATTEMPTS'
  | 'LOGIN_TAKEN'
```

- [ ] **Step 2: Test di password e sessioni (devono fallire)**

`apps/backend/src/security/password.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, generateTemporaryPassword, hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('hash Argon2id verificabile, mai uguale alla password', async () => {
    const hash = await hashPassword('Corretta-Cavallo-9');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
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
  });

  it('password temporanee: 16 caratteri, senza caratteri ambigui, diverse ogni volta', () => {
    const all = new Set(Array.from({ length: 200 }, generateTemporaryPassword));
    expect(all.size).toBe(200);
    for (const p of all) {
      expect(p).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{16}$/);
      expect(checkPasswordPolicy(p)).toBeNull();
    }
  });
});
```

`apps/backend/src/security/sessions.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { insertCustomer, insertStaff, rome } from '../../test/helpers/fixtures.js';
import { createSession, csrfTokenFor, hashToken, resolveSession, revokeAllSessions, revokeSession, sessionCookieName } from './sessions.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

describe('sessioni', () => {
  it('nel DB solo l\'hash del token; il token risolve la sessione', async () => {
    const { appDb, ownerDb } = db();
    const customerId = await insertCustomer(ownerDb);
    const { token, expiresAt } = await createSession(appDb, { id: customerId, role: 'customer' }, NOW, 'Vitest');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt.getTime() - NOW.getTime()).toBe(30 * 24 * 3600_000);
    const row = await ownerDb.selectFrom('sessions').selectAll().executeTakeFirstOrThrow();
    expect(row.token_hash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(await resolveSession(appDb, token, NOW)).toMatchObject({ userId: customerId, role: 'customer', mustChangePassword: false, touched: false });
    expect(await resolveSession(appDb, 'x'.repeat(43), NOW)).toBeNull();
    expect(await resolveSession(appDb, 'corto', NOW)).toBeNull();
  });

  it('staff: 12 ore scorrevoli, rinnovo al massimo ogni 5 minuti', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const { token } = await createSession(appDb, reception, NOW);
    expect((await resolveSession(appDb, token, minutes(4)))?.touched).toBe(false);
    const touched = await resolveSession(appDb, token, minutes(6));
    expect(touched?.touched).toBe(true);
    expect(touched?.expiresAt.toISOString()).toBe(new Date(minutes(6).getTime() + 12 * 3600_000).toISOString());
    expect(await resolveSession(appDb, token, new Date(minutes(6).getTime() + 12 * 3600_000))).toBeNull();
  });

  it('revoca singola e totale; utente disattivato non risolve', async () => {
    const { appDb, ownerDb } = db();
    const reception = await insertStaff(ownerDb, 'reception');
    const a = await createSession(appDb, reception, NOW);
    const b = await createSession(appDb, reception, NOW);
    const sa = await resolveSession(appDb, a.token, NOW);
    await revokeSession(appDb, sa?.sessionId ?? '', NOW);
    expect(await resolveSession(appDb, a.token, NOW)).toBeNull();
    expect(await resolveSession(appDb, b.token, NOW)).not.toBeNull();
    const c = await createSession(appDb, reception, NOW);
    expect(await revokeAllSessions(appDb, reception.id, NOW)).toBe(2);
    expect(await resolveSession(appDb, c.token, NOW)).toBeNull();
    const d = await createSession(appDb, reception, NOW);
    await ownerDb.updateTable('users').set({ status: 'disabled' }).where('id', '=', reception.id).execute();
    expect(await resolveSession(appDb, d.token, NOW)).toBeNull();
  });

  it('token CSRF derivato dalla sessione e nome del cookie', () => {
    expect(csrfTokenFor('abc')).toBe(csrfTokenFor('abc'));
    expect(csrfTokenFor('abc')).not.toBe(csrfTokenFor('abd'));
    expect([sessionCookieName(true), sessionCookieName(false)]).toEqual(['__Host-pg_session', 'pg_session']);
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/security`
Atteso: FAIL, moduli `./password.js` e `./sessions.js` mancanti.

- [ ] **Step 3: Implementa password e sessioni**

`apps/backend/src/security/common-passwords.ts`:
```ts
/** Password troppo comuni (≥ 10 caratteri), confrontate in minuscolo. Elenco volutamente breve: blocca i casi peggiori. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '0123456789', '1234567890', '12345678910', '123456789a', '1111111111', '0000000000', '1234512345',
  'qwertyuiop', 'qwerty1234', 'qwerty12345', 'asdfghjkl1', '1q2w3e4r5t', 'zaq12wsxcde',
  'password12', 'password123', 'password1234', 'passw0rd123', 'passwordpassword', 'p@ssword123',
  'iloveyou12', 'iloveyou123', 'abcdefghij', 'abcd123456', 'abc1234567', 'welcome123', 'letmein123',
  'admin12345', 'administrator', 'changeme123', 'football123', 'juventus10', 'forzajuve1', 'forzanapoli',
  'forzainter', 'forzamilan', 'ciaociao123', 'tiamo12345', 'palleGirate'.toLowerCase(), 'pallegirate1',
]);
```

`apps/backend/src/security/password.ts`:
```ts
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
```
> Nota: `TEMP_ALPHABET` esclude `i`, `l`, `o`, `I`, `O`, `0` e `1` per evitare caratteri ambigui quando la password viene dettata. La regex del test (`[a-km-zA-HJ-NP-Z2-9]`) lo verifica.

`apps/backend/src/security/sessions.ts`:
```ts
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database, Locale, UserRole } from '../db/database.js';

const HOUR_MS = 3_600_000;
export const SESSION_TTL_MS: Readonly<Record<UserRole, number>> = {
  customer: 30 * 24 * HOUR_MS,
  reception: 12 * HOUR_MS,
  admin: 12 * HOUR_MS,
};
const TOUCH_AFTER_MS = 5 * 60_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export interface SessionInfo {
  sessionId: string;
  userId: string;
  role: UserRole;
  mustChangePassword: boolean;
  locale: Locale;
  token: string;
  expiresAt: Date;
  /** true se la scadenza è stata appena prolungata (il cookie va riemesso). */
  touched: boolean;
}

/** Il prefisso __Host- richiede Secure: senza HTTPS (sviluppo in LAN) si usa il nome semplice. */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-pg_session' : 'pg_session';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Token CSRF legato alla sessione: calcolabile solo da chi conosce il token (cookie HttpOnly). */
export function csrfTokenFor(token: string): string {
  return createHash('sha256').update(`csrf:${token}`).digest('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export async function createSession(
  db: Kysely<Database>,
  user: { id: string; role: UserRole },
  now: Date,
  userAgent?: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS[user.role]);
  await db
    .insertInto('sessions')
    .values({
      token_hash: hashToken(token),
      user_id: user.id,
      created_at: now,
      last_seen_at: now,
      expires_at: expiresAt,
      user_agent: userAgent ? userAgent.slice(0, 200) : null,
    })
    .execute();
  return { token, expiresAt };
}

export async function resolveSession(db: Kysely<Database>, token: string, now: Date): Promise<SessionInfo | null> {
  if (!TOKEN_RE.test(token)) return null;
  const row = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select([
      'sessions.id as sessionId', 'sessions.last_seen_at', 'sessions.expires_at',
      'users.id as userId', 'users.role', 'users.must_change_password', 'users.locale',
    ])
    .where('sessions.token_hash', '=', hashToken(token))
    .where('sessions.revoked_at', 'is', null)
    .where('sessions.expires_at', '>', now)
    .where('users.status', '=', 'active')
    .executeTakeFirst();
  if (!row) return null;
  let expiresAt = row.expires_at;
  let touched = false;
  if (now.getTime() - row.last_seen_at.getTime() >= TOUCH_AFTER_MS) {
    expiresAt = new Date(now.getTime() + SESSION_TTL_MS[row.role]);
    touched = true;
    await db.updateTable('sessions').set({ last_seen_at: now, expires_at: expiresAt }).where('id', '=', row.sessionId).execute();
  }
  return {
    sessionId: row.sessionId, userId: row.userId, role: row.role, mustChangePassword: row.must_change_password,
    locale: row.locale, token, expiresAt, touched,
  };
}

export async function revokeSession(db: Kysely<Database>, sessionId: string, now: Date): Promise<void> {
  await db.updateTable('sessions').set({ revoked_at: now }).where('id', '=', sessionId).where('revoked_at', 'is', null).execute();
}

export async function revokeAllSessions(db: Kysely<Database>, userId: string, now: Date): Promise<number> {
  const rows = await db
    .updateTable('sessions')
    .set({ revoked_at: now })
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null)
    .returning('id')
    .execute();
  return rows.length;
}
```

Esegui: `cd apps/backend && npx vitest run src/security`
Atteso: PASS.

- [ ] **Step 4: Test degli account (devono fallire)**

`apps/backend/src/modules/accounts/service.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome } from '../../../test/helpers/fixtures.js';
import { hashPassword } from '../../security/password.js';
import { createSession, resolveSession } from '../../security/sessions.js';
import {
  authenticate, changePassword, createStaffAccount, listStaffAccounts, setStaffAccountStatus, setTemporaryPassword,
} from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function withPassword(t: ReturnType<typeof db>, userId: string, password: string) {
  await t.ownerDb.updateTable('users').set({ password_hash: await hashPassword(password) }).where('id', '=', userId).execute();
  return (await t.ownerDb.selectFrom('users').select('login').where('id', '=', userId).executeTakeFirstOrThrow()).login;
}

describe('authenticate', () => {
  it('login valido (case-insensitive), password errata, utente sconosciuto, account disattivato', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const login = await withPassword(t, customerId, 'Tennis sul lago 7');
    expect(await authenticate(t.appDb, login.toUpperCase(), 'Tennis sul lago 7')).toMatchObject({ id: customerId, role: 'customer' });
    expect(await authenticate(t.appDb, login, 'sbagliata-123')).toBeNull();
    expect(await authenticate(t.appDb, 'nessuno@example.test', 'Tennis sul lago 7')).toBeNull();
    await t.ownerDb.updateTable('users').set({ status: 'disabled' }).where('id', '=', customerId).execute();
    expect(await authenticate(t.appDb, login, 'Tennis sul lago 7')).toBeNull();
  });
});

describe('changePassword', () => {
  it('verifica la vecchia, applica la politica, azzera l\'obbligo di cambio e revoca tutte le sessioni', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const login = await withPassword(t, customerId, 'Tennis sul lago 7');
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', customerId).execute();
    const s = await createSession(t.appDb, { id: customerId, role: 'customer' }, NOW);
    const actor = customerActor(customerId);
    await expectDomainError(changePassword(ctx, actor, { currentPassword: 'sbagliata-123', newPassword: 'Calcetto al tramonto 9' }), 'WRONG_PASSWORD');
    await expectDomainError(changePassword(ctx, actor, { currentPassword: 'Tennis sul lago 7', newPassword: 'password123' }), 'WEAK_PASSWORD');
    await expectDomainError(changePassword(ctx, actor, { currentPassword: 'Tennis sul lago 7', newPassword: 'Tennis sul lago 7' }), 'WEAK_PASSWORD');
    await changePassword(ctx, actor, { currentPassword: 'Tennis sul lago 7', newPassword: 'Calcetto al tramonto 9' });
    expect(await authenticate(t.appDb, login, 'Calcetto al tramonto 9')).toMatchObject({ mustChangePassword: false });
    expect(await resolveSession(t.appDb, s.token, NOW)).toBeNull();
  });
});

describe('password temporanee', () => {
  it('la reception la genera per i clienti, non per lo staff; l\'admin anche per la reception', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const otherReception = await insertStaff(t.ownerDb, 'reception');
    const admin = await insertStaff(t.ownerDb, 'admin');
    const customerId = await insertCustomer(t.ownerDb);
    const s = await createSession(t.appDb, { id: customerId, role: 'customer' }, NOW);
    const temp = await setTemporaryPassword(ctx, reception, customerId);
    const login = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', customerId).executeTakeFirstOrThrow()).login;
    expect(await authenticate(t.appDb, login, temp)).toMatchObject({ mustChangePassword: true });
    expect(await resolveSession(t.appDb, s.token, NOW)).toBeNull();
    await expectDomainError(setTemporaryPassword(ctx, reception, otherReception.id), 'FORBIDDEN');
    await expectDomainError(setTemporaryPassword(ctx, admin, admin.id), 'FORBIDDEN');
    await expectDomainError(setTemporaryPassword(ctx, customerActor(customerId), customerId), 'FORBIDDEN');
    expect(await setTemporaryPassword(ctx, admin, otherReception.id)).toHaveLength(16);
  });
});

describe('account reception (solo admin)', () => {
  it('crea, elenca, disattiva (revocando le sessioni) e riattiva', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const admin = await insertStaff(t.ownerDb, 'admin');
    const reception = await insertStaff(t.ownerDb, 'reception');
    await expectDomainError(createStaffAccount(ctx, reception, { login: 'giulia.r' }), 'FORBIDDEN');
    await expectDomainError(createStaffAccount(ctx, admin, { login: 'Giulia@mail' }), 'INVALID_INPUT');
    const created = await createStaffAccount(ctx, admin, { login: 'giulia.r' });
    await expectDomainError(createStaffAccount(ctx, admin, { login: 'GIULIA.R' }), 'LOGIN_TAKEN');
    expect(await authenticate(t.appDb, 'giulia.r', created.temporaryPassword)).toMatchObject({ role: 'reception', mustChangePassword: true });
    const s = await createSession(t.appDb, { id: created.userId, role: 'reception' }, NOW);
    await setStaffAccountStatus(ctx, admin, created.userId, 'disabled');
    expect(await resolveSession(t.appDb, s.token, NOW)).toBeNull();
    expect((await listStaffAccounts(t.appDb)).find((a) => a.id === created.userId)).toMatchObject({ login: 'giulia.r', status: 'disabled' });
    await setStaffAccountStatus(ctx, admin, created.userId, 'active');
    await expectDomainError(setStaffAccountStatus(ctx, admin, admin.id, 'disabled'), 'FORBIDDEN');
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/modules/accounts`
Atteso: FAIL, modulo `./service.js` mancante.

- [ ] **Step 5: Implementa gli account**

`apps/backend/src/modules/accounts/service.ts`:
```ts
import { randomBytes } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database, Locale, UserRole } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { requireAdmin, requireStaff } from '../../domain/authz.js';
import type { Actor, ServiceContext, UserActor } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { assertPasswordPolicy, generateTemporaryPassword, hashPassword, verifyPassword } from '../../security/password.js';
import { revokeAllSessions } from '../../security/sessions.js';

/** Nomi utente dello staff: niente "@", così non possono coincidere con l'email di un cliente. */
export const STAFF_LOGIN_RE = /^[a-z0-9._-]{3,32}$/;

export interface LoginUser {
  id: string;
  role: UserRole;
  mustChangePassword: boolean;
  locale: Locale;
}

export interface StaffAccount {
  id: string;
  login: string;
  status: 'active' | 'disabled';
  mustChangePassword: boolean;
  createdAt: Date;
}

let dummyHash: Promise<string> | undefined;
/** Hash fittizio: con un login inesistente si verifica comunque una password, così i tempi non rivelano nulla. */
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  return dummyHash;
}

export async function authenticate(db: Kysely<Database>, login: string, password: string): Promise<LoginUser | null> {
  const user = await db
    .selectFrom('users')
    .select(['id', 'role', 'password_hash', 'status', 'must_change_password', 'locale'])
    .where('login', '=', login.trim())
    .executeTakeFirst();
  if (!user) {
    await verifyPassword(await getDummyHash(), password);
    return null;
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok || user.status !== 'active') return null;
  return { id: user.id, role: user.role, mustChangePassword: user.must_change_password, locale: user.locale };
}

export async function changePassword(
  ctx: ServiceContext,
  actor: UserActor,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  const now = ctx.now();
  const user = await ctx.db.selectFrom('users').select(['login', 'password_hash']).where('id', '=', actor.id).executeTakeFirst();
  if (!user) throw new DomainError('NOT_FOUND');
  if (!(await verifyPassword(user.password_hash, input.currentPassword))) throw new DomainError('WRONG_PASSWORD');
  assertPasswordPolicy(input.newPassword, user.login);
  if (input.newPassword === input.currentPassword) {
    throw new DomainError('WEAK_PASSWORD', 'La nuova password deve essere diversa', { problem: 'SAME_AS_CURRENT' });
  }
  const passwordHash = await hashPassword(input.newPassword);
  await ctx.db.transaction().execute(async (trx) => {
    await trx.updateTable('users').set({ password_hash: passwordHash, must_change_password: false, updated_at: now }).where('id', '=', actor.id).execute();
    await revokeAllSessions(trx, actor.id, now);
    await writeAudit(trx, actor, now, { action: 'auth.password_changed', entityType: 'user', entityId: actor.id });
  });
}

/** Password temporanea (da cambiare al primo accesso). La reception solo per i clienti; l'admin anche per la reception. */
export async function setTemporaryPassword(ctx: ServiceContext, actor: Actor, targetUserId: string): Promise<string> {
  requireStaff(actor);
  const now = ctx.now();
  const target = await ctx.db.selectFrom('users').select(['id', 'role']).where('id', '=', targetUserId).executeTakeFirst();
  if (!target) throw new DomainError('NOT_FOUND');
  if (target.role === 'admin') throw new DomainError('FORBIDDEN', 'Per l\'admin si usa la procedura di emergenza');
  if (target.role === 'reception' && actor.role !== 'admin') throw new DomainError('FORBIDDEN');
  if (target.role === 'customer') {
    const customer = await ctx.db.selectFrom('customers').select('status').where('user_id', '=', target.id).executeTakeFirst();
    if (customer?.status === 'anonymized') throw new DomainError('INVALID_STATE');
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await ctx.db.transaction().execute(async (trx) => {
    await trx.updateTable('users').set({ password_hash: passwordHash, must_change_password: true, updated_at: now }).where('id', '=', target.id).execute();
    await revokeAllSessions(trx, target.id, now);
    await writeAudit(trx, actor, now, { action: 'auth.temporary_password_set', entityType: 'user', entityId: target.id });
  });
  return temporaryPassword;
}

export async function createStaffAccount(
  ctx: ServiceContext,
  actor: Actor,
  input: { login: string },
): Promise<{ userId: string; temporaryPassword: string }> {
  requireAdmin(actor);
  const login = input.login.trim();
  if (!STAFF_LOGIN_RE.test(login)) throw new DomainError('INVALID_INPUT', 'Nome utente: 3-32 caratteri tra a-z, 0-9, punto, trattino e underscore');
  const now = ctx.now();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  return ctx.db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto('users')
      .values({ role: 'reception', login, password_hash: passwordHash, must_change_password: true })
      .onConflict((oc) => oc.column('login').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!row) throw new DomainError('LOGIN_TAKEN');
    await writeAudit(trx, actor, now, { action: 'staff.created', entityType: 'user', entityId: row.id });
    return { userId: row.id, temporaryPassword };
  });
}

export async function setStaffAccountStatus(
  ctx: ServiceContext,
  actor: Actor,
  userId: string,
  status: 'active' | 'disabled',
): Promise<void> {
  requireAdmin(actor);
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    const target = await trx.selectFrom('users').select(['id', 'role']).where('id', '=', userId).forUpdate().executeTakeFirst();
    if (!target) throw new DomainError('NOT_FOUND');
    if (target.role !== 'reception') throw new DomainError('FORBIDDEN', 'Si possono attivare o disattivare solo account della reception');
    await trx.updateTable('users').set({ status, updated_at: now }).where('id', '=', userId).execute();
    if (status === 'disabled') await revokeAllSessions(trx, userId, now);
    await writeAudit(trx, actor, now, { action: status === 'disabled' ? 'staff.disabled' : 'staff.enabled', entityType: 'user', entityId: userId });
  });
}

export async function listStaffAccounts(db: Kysely<Database>): Promise<StaffAccount[]> {
  const rows = await db
    .selectFrom('users')
    .select(['id', 'login', 'status', 'must_change_password', 'created_at'])
    .where('role', '=', 'reception')
    .orderBy('login')
    .execute();
  return rows.map((r) => ({ id: r.id, login: r.login, status: r.status, mustChangePassword: r.must_change_password, createdAt: r.created_at }));
}
```

- [ ] **Step 6: Esegui i test per verificare che passino**

Esegui: `npm test && npm run typecheck && npm run lint`. Poi `npm run db:migrate -w @palle/backend`, che deve stampare `Migrazioni applicate: 0004_sessions`.
Atteso: PASS e nessun errore.

- [ ] **Step 7: Commit**

```bash
git add apps/backend package-lock.json
git commit -m "feat(auth): password Argon2id, sessioni revocabili e gestione account"
```

---

### Task 3: Fondamenta del server HTTP

**Files:**
- Create: `apps/backend/src/http/types.ts`, `apps/backend/src/http/errors.ts`, `apps/backend/src/http/validation.ts`, `apps/backend/src/http/hooks.ts`, `apps/backend/src/http/app.ts`, `apps/backend/src/http/routes/health.ts`
- Create: `apps/backend/test/helpers/http.ts`
- Test: `apps/backend/test/http/foundation.test.ts`

**Interfaces:**
- Consumes: `resolveSession`, `csrfTokenFor`, `safeEqual`, `sessionCookieName`, `SessionInfo` (Task 2); `DomainError`, `DomainErrorCode`; `ServiceContext`, `UserActor`.
- Produces:
  - `http/types.ts`:
    - `Access`, `AppConfig { appOrigin; cookieSecure; trustProxy; logLevel; logStream? }`, `AppDeps extends ServiceContext { config }`
    - `AuthState { session: SessionInfo | null; actor: UserActor | null }`, `RouteInfo { method; url; access }`
    - augmentation di Fastify: `request.auth`, `app.deps`, `app.routeTable`, `config.access`, `config.allowWhilePasswordChange`
  - `http/app.ts`: `buildApp(deps: AppDeps): Promise<FastifyInstance>`. Restituisce l'app non ancora `ready`: i test possono aggiungere route prima di `ready()`.
  - `http/validation.ts`: `parse<T>(schema: z.ZodType<T>, value: unknown): T`, `idParams`, `requireActor(request): UserActor`
  - `http/errors.ts`: `HTTP_STATUS: Record<DomainErrorCode, number>`, `sendError(reply, status, code, details?)`
  - `http/hooks.ts`: `registerSecurityHooks(app)`, `setSessionCookie(reply, config, token, expiresAt)`, `clearSessionCookie(reply, config)`
  - helper di test (`test/helpers/http.ts`):
    - `APP_ORIGIN`, `makeApp(db, now, setup?)`, `TestSession`
    - `sessionFor(db, user, now)`, `authHeaders(session?)`, `cookieFrom(res)`

- [ ] **Step 1: Scrivi il test delle fondamenta (deve fallire)**

`apps/backend/test/helpers/http.ts`:
```ts
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Kysely } from 'kysely';
import { onTestFinished } from 'vitest';
import type { Database, UserRole } from '../../src/db/database.js';
import { buildApp } from '../../src/http/app.js';
import { createSession, csrfTokenFor, sessionCookieName } from '../../src/security/sessions.js';
import { testCipher } from './fixtures.js';

export const APP_ORIGIN = 'http://localhost:3000';
export const COOKIE_NAME = sessionCookieName(true);

export interface TestApp {
  app: FastifyInstance;
  setNow(date: Date): void;
}

export interface TestSession {
  cookie: string;
  csrf: string;
}

/** App con orologio controllabile; `setup` può registrare route di prova prima di ready(). */
export async function makeApp(db: Kysely<Database>, now: Date, setup?: (app: FastifyInstance) => void): Promise<TestApp> {
  let current = now;
  const app = await buildApp({
    db,
    cipher: testCipher,
    now: () => current,
    config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: false, logLevel: 'silent' },
  });
  setup?.(app);
  await app.ready();
  onTestFinished(async () => {
    await app.close();
  });
  return { app, setNow: (d) => { current = d; } };
}

export async function sessionFor(db: Kysely<Database>, user: { id: string; role: UserRole }, now: Date): Promise<TestSession> {
  const { token } = await createSession(db, user, now);
  return { cookie: `${COOKIE_NAME}=${token}`, csrf: csrfTokenFor(token) };
}

export function authHeaders(session?: TestSession): Record<string, string> {
  return session ? { cookie: session.cookie, 'x-csrf-token': session.csrf, origin: APP_ORIGIN } : { origin: APP_ORIGIN };
}

/** Estrae "nome=valore" del cookie di sessione da una risposta. */
export function cookieFrom(res: LightMyRequestResponse): string {
  const header = res.headers['set-cookie'];
  const all = Array.isArray(header) ? header : header ? [header] : [];
  const found = all.find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!found) throw new Error('Cookie di sessione assente');
  return found.split(';')[0] ?? '';
}
```

`apps/backend/test/http/foundation.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DomainError } from '../../src/domain/errors.js';
import { buildApp } from '../../src/http/app.js';
import { parse } from '../../src/http/validation.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertCustomer, insertStaff, rome, testCipher } from '../helpers/fixtures.js';
import { APP_ORIGIN, authHeaders, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('fondamenta HTTP', () => {
  it('health e ready', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json()).toEqual({ status: 'ok' });
    const ready = await app.inject({ method: 'GET', url: '/api/ready' });
    expect([ready.statusCode, ready.json()]).toEqual([200, { status: 'ready' }]);
  });

  it('404 in JSON e header di sicurezza', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const res = await app.inject({ method: 'GET', url: '/api/inesistente' });
    expect([res.statusCode, res.json()]).toEqual([404, { error: { code: 'NOT_FOUND' } }]);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('una route senza config.access impedisce l\'avvio', async () => {
    const app = await buildApp({
      db: db().appDb, cipher: testCipher, now: () => NOW,
      config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: false, logLevel: 'silent' },
    });
    // A seconda di quando Fastify esegue gli hook onRoute, l'errore arriva alla registrazione o a ready().
    let registrationError: unknown;
    try {
      app.get('/api/senza-accesso', async () => ({}));
    } catch (error) {
      registrationError = error;
    }
    const readyError = await app.ready().then(() => undefined, (error: unknown) => error);
    expect(String(registrationError ?? readyError)).toMatch(/config\.access/);
    await app.close();
  });

  it('accesso per ruolo, sessione assente, password da cambiare', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.get('/api/test/customer', { config: { access: 'customer' } }, async () => ({ ok: true }));
      a.get('/api/test/staff', { config: { access: 'staff' } }, async () => ({ ok: true }));
      a.get('/api/test/admin', { config: { access: 'admin' } }, async () => ({ ok: true }));
      a.get('/api/test/any', { config: { access: 'authenticated', allowWhilePasswordChange: true } }, async () => ({ ok: true }));
    });
    const customer = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const status = async (url: string, s?: Parameters<typeof authHeaders>[0]) =>
      (await app.inject({ method: 'GET', url, headers: authHeaders(s) })).statusCode;
    expect(await status('/api/test/customer')).toBe(401);
    expect([await status('/api/test/customer', customer), await status('/api/test/customer', reception)]).toEqual([200, 403]);
    expect([await status('/api/test/staff', reception), await status('/api/test/staff', admin), await status('/api/test/staff', customer)]).toEqual([200, 200, 403]);
    expect([await status('/api/test/admin', admin), await status('/api/test/admin', reception)]).toEqual([200, 403]);

    const pendingId = await insertCustomer(t.ownerDb);
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', pendingId).execute();
    const pending = await sessionFor(t.appDb, { id: pendingId, role: 'customer' }, NOW);
    const blocked = await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(pending) });
    expect([blocked.statusCode, blocked.json()]).toEqual([403, { error: { code: 'PASSWORD_CHANGE_REQUIRED' } }]);
    expect(await status('/api/test/any', pending)).toBe(200);
  });

  it('CSRF: token obbligatorio con sessione; Origin estranea rifiutata', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.post('/api/test/write', { config: { access: 'customer' } }, async () => ({ ok: true }));
      a.post('/api/test/public-write', { config: { access: 'public' } }, async () => ({ ok: true }));
    });
    const s = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const post = (headers: Record<string, string>, url = '/api/test/write') => app.inject({ method: 'POST', url, headers, payload: {} });
    expect((await post(authHeaders(s))).statusCode).toBe(200);
    expect((await post({ cookie: s.cookie, origin: APP_ORIGIN })).json()).toEqual({ error: { code: 'CSRF_FAILED' } });
    expect((await post({ ...authHeaders(s), 'x-csrf-token': 'falso' })).statusCode).toBe(403);
    expect((await post({ ...authHeaders(s), origin: 'https://attaccante.example' })).statusCode).toBe(403);
    expect((await post({ origin: 'https://attaccante.example' }, '/api/test/public-write')).statusCode).toBe(403);
    expect((await post({ 'sec-fetch-site': 'cross-site' }, '/api/test/public-write')).statusCode).toBe(403);
    expect((await post({}, '/api/test/public-write')).statusCode).toBe(200);
  });

  it('errori: DomainError mappati, cliente che vede FORBIDDEN riceve 404, input malformato 400/413, errori ignoti 500', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.post('/api/test/slot', { config: { access: 'public' } }, async () => { throw new DomainError('SLOT_TAKEN'); });
      a.post('/api/test/rule', { config: { access: 'public' } }, async () => { throw new DomainError('BOOKING_LIMIT_REACHED'); });
      a.get('/api/test/forbidden', { config: { access: 'authenticated' } }, async () => { throw new DomainError('FORBIDDEN'); });
      a.post('/api/test/zod', { config: { access: 'public' } }, async (req) => parse(z.object({ n: z.number() }).strict(), req.body));
      a.get('/api/test/boom', { config: { access: 'public' } }, async () => { throw new Error('dettaglio interno segreto'); });
    });
    const slot = await app.inject({ method: 'POST', url: '/api/test/slot', payload: {} });
    expect([slot.statusCode, slot.json()]).toEqual([409, { error: { code: 'SLOT_TAKEN' } }]);
    expect((await app.inject({ method: 'POST', url: '/api/test/rule', payload: {} })).statusCode).toBe(422);
    const customer = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
    expect((await app.inject({ method: 'GET', url: '/api/test/forbidden', headers: authHeaders(customer) })).json()).toEqual({ error: { code: 'NOT_FOUND' } });
    expect((await app.inject({ method: 'GET', url: '/api/test/forbidden', headers: authHeaders(reception) })).statusCode).toBe(403);
    const zod = await app.inject({ method: 'POST', url: '/api/test/zod', payload: { n: 'x', extra: 1 } });
    expect(zod.statusCode).toBe(400);
    expect(zod.json()).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    const broken = await app.inject({ method: 'POST', url: '/api/test/zod', headers: { 'content-type': 'application/json' }, payload: '{"n":' });
    expect([broken.statusCode, broken.json()]).toEqual([400, { error: { code: 'INVALID_INPUT' } }]);
    const huge = await app.inject({ method: 'POST', url: '/api/test/zod', payload: { n: 1, pad: 'x'.repeat(40_000) } });
    expect(huge.statusCode).toBe(413);
    const boom = await app.inject({ method: 'GET', url: '/api/test/boom' });
    expect([boom.statusCode, boom.json()]).toEqual([500, { error: { code: 'INTERNAL' } }]);
    expect(boom.body).not.toContain('segreto');
  });

  it('una sessione scaduta o revocata vale come anonimo', async () => {
    const t = db();
    const { app, setNow } = await makeApp(t.appDb, NOW, (a) => {
      a.get('/api/test/me', { config: { access: 'authenticated' } }, async (req) => ({ id: req.auth.actor?.id }));
    });
    const customerId = await insertCustomer(t.ownerDb);
    const s = await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/test/me', headers: authHeaders(s) })).json()).toEqual({ id: customerId });
    setNow(new Date(NOW.getTime() + 31 * 24 * 3600_000));
    expect((await app.inject({ method: 'GET', url: '/api/test/me', headers: authHeaders(s) })).statusCode).toBe(401);
  });
});
```

Esegui: `cd apps/backend && npx vitest run test/http`
Atteso: FAIL, modulo `../../src/http/app.js` mancante.

- [ ] **Step 2: Implementa tipi, errori, validazione**

`apps/backend/src/http/types.ts`:
```ts
import type { UserActor, ServiceContext } from '../domain/context.js';
import type { SessionInfo } from '../security/sessions.js';

export type Access = 'public' | 'authenticated' | 'customer' | 'staff' | 'admin';
export const ACCESS_LEVELS: readonly Access[] = ['public', 'authenticated', 'customer', 'staff', 'admin'];

export interface AppConfig {
  appOrigin: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  logLevel: string;
  /** Solo per i test della redazione dei log. */
  logStream?: NodeJS.WritableStream;
}

export interface AppDeps extends ServiceContext {
  config: AppConfig;
}

export interface AuthState {
  session: SessionInfo | null;
  actor: UserActor | null;
}

export interface RouteInfo {
  method: string;
  url: string;
  access: Access;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
    /** Route raggiungibili anche con la password temporanea ancora da cambiare. */
    allowWhilePasswordChange?: boolean;
  }
  interface FastifyRequest {
    auth: AuthState;
  }
  interface FastifyInstance {
    deps: AppDeps;
    routeTable: RouteInfo[];
  }
}
```

`apps/backend/src/http/errors.ts`:
```ts
import type { FastifyReply } from 'fastify';
import type { DomainErrorCode } from '../domain/errors.js';

/** Ogni codice di dominio ha uno stato HTTP: il Record rende esaustiva la mappa a tempo di compilazione. */
export const HTTP_STATUS: Readonly<Record<DomainErrorCode, number>> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PASSWORD_CHANGE_REQUIRED: 403,
  CSRF_FAILED: 403,
  TOO_MANY_ATTEMPTS: 429,
  INVALID_INPUT: 400,
  WEAK_PASSWORD: 400,
  WRONG_PASSWORD: 400,
  EMAIL_TAKEN: 409,
  LOGIN_TAKEN: 409,
  INVALID_STATE: 409,
  SLOT_TAKEN: 409,
  CUSTOMER_OVERLAP: 409,
  SERIES_CONFLICT: 409,
  ALREADY_PAID: 409,
  PAYMENT_NOT_DUE: 409,
  ACCOUNT_NOT_ACTIVE: 422,
  CARD_NOT_ACTIVE: 422,
  STRIKE_BLOCKED: 422,
  COURT_INACTIVE: 422,
  COURT_CLOSED: 422,
  SLOT_NOT_ON_GRID: 422,
  SLOT_IN_PAST: 422,
  SLOT_OUTSIDE_HORIZON: 422,
  BOOKING_LIMIT_REACHED: 422,
  MODIFY_NOT_ALLOWED: 422,
  CANCEL_NOT_ALLOWED: 422,
};

export function sendError(reply: FastifyReply, status: number, code: string, details?: Readonly<Record<string, unknown>>): FastifyReply {
  return reply.code(status).send({ error: details ? { code, details } : { code } });
}
```

`apps/backend/src/http/validation.ts`:
```ts
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { UserActor } from '../domain/context.js';
import { DomainError } from '../domain/errors.js';

/** Valida con Zod; un errore diventa 400 INVALID_INPUT tramite il gestore degli errori. */
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  return schema.parse(value);
}

export const idParams = z.object({ id: z.uuid() }).strict();

export function requireActor(request: FastifyRequest): UserActor {
  const actor = request.auth.actor;
  if (!actor) throw new DomainError('UNAUTHENTICATED');
  return actor;
}
```

- [ ] **Step 3: Implementa hook, app e health**

`apps/backend/src/http/hooks.ts`:
```ts
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { csrfTokenFor, resolveSession, safeEqual, sessionCookieName } from '../security/sessions.js';
import { sendError } from './errors.js';
import type { Access, AppConfig } from './types.js';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function setSessionCookie(reply: FastifyReply, config: AppConfig, token: string, expiresAt: Date): void {
  reply.setCookie(sessionCookieName(config.cookieSecure), token, {
    httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/', expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(sessionCookieName(config.cookieSecure), { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/' });
}

function roleAllowed(access: Access, role: string): boolean {
  switch (access) {
    case 'public':
    case 'authenticated':
      return true;
    case 'customer':
      return role === 'customer';
    case 'staff':
      return role === 'reception' || role === 'admin';
    case 'admin':
      return role === 'admin';
  }
}

/** Origin presente ma estranea → rifiuto; senza Origin, Sec-Fetch-Site cross-site → rifiuto. */
function originRejected(request: FastifyRequest, config: AppConfig): boolean {
  const origin = request.headers.origin;
  if (origin !== undefined) return origin !== config.appOrigin;
  const site = request.headers['sec-fetch-site'];
  return site !== undefined && site !== 'same-origin' && site !== 'none';
}

export function registerSecurityHooks(app: FastifyInstance): void {
  app.decorateRequest('auth', null);

  // Ogni route deve dichiarare chi può usarla: senza dichiarazione l'avvio fallisce.
  app.addHook('onRoute', (route) => {
    const access = route.config?.access;
    if (access === undefined) throw new Error(`La route ${String(route.method)} ${route.url} non dichiara config.access`);
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const method of methods) app.routeTable.push({ method: String(method), url: route.url, access });
  });

  app.addHook('onRequest', async (request, reply) => {
    const { config, db } = app.deps;
    const now = app.deps.now();
    request.auth = { session: null, actor: null };
    const token = request.cookies[sessionCookieName(config.cookieSecure)];
    if (token) {
      const session = await resolveSession(db, token, now);
      if (session) {
        request.auth = { session, actor: { type: 'user', id: session.userId, role: session.role } };
        if (session.touched) setSessionCookie(reply, config, token, session.expiresAt);
      }
    }
    if (request.is404) return;

    if (UNSAFE_METHODS.has(request.method)) {
      if (originRejected(request, config)) return sendError(reply, 403, 'CSRF_FAILED');
      const session = request.auth.session;
      if (session) {
        const header = request.headers['x-csrf-token'];
        if (typeof header !== 'string' || !safeEqual(header, csrfTokenFor(session.token))) return sendError(reply, 403, 'CSRF_FAILED');
      }
    }

    const routeConfig = request.routeOptions.config;
    const access = routeConfig.access ?? 'admin';
    if (access === 'public') return;
    const session = request.auth.session;
    if (!session) return sendError(reply, 401, 'UNAUTHENTICATED');
    if (session.mustChangePassword && routeConfig.allowWhilePasswordChange !== true) return sendError(reply, 403, 'PASSWORD_CHANGE_REQUIRED');
    if (!roleAllowed(access, session.role)) return sendError(reply, 403, 'FORBIDDEN');
  });
}
```

`apps/backend/src/http/routes/health.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', { config: { access: 'public' } }, async () => ({ status: 'ok' }));
  app.get('/api/ready', { config: { access: 'public' } }, async (_request, reply) => {
    try {
      await sql`SELECT 1`.execute(app.deps.db);
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
```

`apps/backend/src/http/app.ts`:
```ts
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { DomainError } from '../domain/errors.js';
import { HTTP_STATUS, sendError } from './errors.js';
import { registerSecurityHooks } from './hooks.js';
import { healthRoutes } from './routes/health.js';
import type { AppDeps, RouteInfo } from './types.js';

const CLIENT_ERROR_CODES: Readonly<Record<number, string>> = {
  400: 'INVALID_INPUT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'TOO_MANY_REQUESTS',
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    logger: config.logLevel === 'silent'
      ? false
      : {
          level: config.logLevel,
          ...(config.logStream ? { stream: config.logStream } : {}),
          redact: {
            paths: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'req.headers.authorization', 'res.headers["set-cookie"]'],
            censor: '[redatto]',
          },
        },
    trustProxy: config.trustProxy,
    bodyLimit: 32 * 1024,
  });
  app.decorate('deps', deps);
  app.decorate('routeTable', [] as RouteInfo[]);

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: { defaultSrc: ["'self'"], frameAncestors: ["'none'"], objectSrc: ["'none'"], baseUri: ["'self'"] },
    },
    hsts: config.cookieSecure ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => ({ statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'Troppe richieste' }),
  });
  registerSecurityHooks(app);

  app.setNotFoundHandler((_request, reply) => sendError(reply, 404, 'NOT_FOUND'));
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof DomainError) {
      const hidden = error.code === 'FORBIDDEN' && request.auth.actor?.role === 'customer';
      return hidden ? sendError(reply, 404, 'NOT_FOUND') : sendError(reply, HTTP_STATUS[error.code], error.code, error.details);
    }
    if (error instanceof ZodError) {
      return sendError(reply, 400, 'INVALID_INPUT', { fields: error.issues.map((i) => i.path.join('.')) });
    }
    const status = typeof error === 'object' && error !== null && 'statusCode' in error ? Number(error.statusCode) : 500;
    if (status >= 400 && status < 500) return sendError(reply, status, CLIENT_ERROR_CODES[status] ?? 'BAD_REQUEST');
    request.log.error({ err: error }, 'Errore non gestito');
    return sendError(reply, 500, 'INTERNAL');
  });

  await app.register(healthRoutes);
  return app;
}
```

> Note di adattamento per l'implementatore:
> - Se `@fastify/rate-limit` 11 richiede che `errorResponseBuilder` restituisca un `Error`, restituisci `Object.assign(new Error('Troppe richieste'), { statusCode: 429 })`.
> - Se Fastify 5 tipizza diversamente `request.routeOptions.config`, adatta solo la lettura.
> - In entrambi i casi il comportamento e i test non cambiano.

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `cd apps/backend && npx vitest run test/http`, poi `npm test && npm run typecheck && npm run lint` dalla radice.
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add apps/backend
git commit -m "feat(http): server Fastify con sessioni, CSRF, accesso per ruolo, errori ed header di sicurezza"
```

---
### Task 4: Rotte di autenticazione

**Files:**
- Create: `packages/shared/src/schemas/api.ts`
- Modify: `packages/shared/src/index.ts`
- Create: `apps/backend/src/http/login-throttle.ts`, `apps/backend/src/http/routes/auth.ts`
- Modify: `apps/backend/src/http/validation.ts` (`requireSession`), `apps/backend/src/http/app.ts` (registrazione delle rotte)
- Modify: `apps/backend/test/helpers/http.ts` (`setPassword`, `loginAs`)
- Test: `apps/backend/test/http/auth.test.ts`

**Interfaces:**
- Consumes:
  - `authenticate`, `changePassword` (Task 2)
  - `createSession`, `revokeSession`, `csrfTokenFor` (Task 2)
  - `setSessionCookie`, `clearSessionCookie`, `parse`, `requireActor` (Task 3)
  - `registerCustomerOnline` (piano 1)
- Produces:
  - `@palle/shared`:
    - `PASSWORD_MAX_LENGTH`, `loginRequestSchema`, `registerRequestSchema`, `changePasswordRequestSchema`
    - `isoInstantSchema` (string ISO con fuso → `Date`), `isoDateSchema`
  - `http/validation.ts`: `requireSession(request): SessionInfo`
  - `http/login-throttle.ts`: `LoginThrottle { isLocked(key, now); recordFailure(key, now); reset(key) }`
  - Rotte:
    - `POST /api/auth/register` → 201 `{ customerId, cardNumber }`
    - `POST /api/auth/login` → `{ user: { id, role, mustChangePassword, locale }, csrfToken }`
    - `POST /api/auth/logout` → 204
    - `GET /api/auth/me` → `{ user, csrfToken }`
    - `POST /api/auth/change-password` → `{ csrfToken }`
  - helper di test: `setPassword(ownerDb, userId, password): Promise<string>` (restituisce il login), `loginAs(app, login, password): Promise<TestSession>`

- [ ] **Step 1: Schemi condivisi e helper di test**

`packages/shared/src/schemas/api.ts`:
```ts
import { z } from 'zod';
import { customerProfileSchema } from './customer.js';

export const PASSWORD_MAX_LENGTH = 128;

/** La politica completa (lunghezza minima, password comuni) la applica il server con un errore WEAK_PASSWORD esplicito. */
const passwordField = z.string().min(1).max(PASSWORD_MAX_LENGTH);

export const loginRequestSchema = z.object({ login: z.string().trim().min(1).max(254), password: passwordField }).strict();
export const registerRequestSchema = customerProfileSchema.extend({ password: passwordField }).strict();
export const changePasswordRequestSchema = z.object({ currentPassword: passwordField, newPassword: passwordField }).strict();

/** Istante ISO 8601 con fuso orario esplicito (Z o ±hh:mm): gli orari senza fuso sono ambigui e vengono rifiutati. */
export const isoInstantSchema = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
export const isoDateSchema = z.iso.date();
```
Aggiungi a `packages/shared/src/index.ts`:
```ts
export * from './schemas/api.js';
```

In `apps/backend/src/http/validation.ts` aggiungi:
```ts
import type { SessionInfo } from '../security/sessions.js';

export function requireSession(request: FastifyRequest): SessionInfo {
  const session = request.auth.session;
  if (!session) throw new DomainError('UNAUTHENTICATED');
  return session;
}
```

In `apps/backend/test/helpers/http.ts` aggiungi gli import e le funzioni seguenti:
```ts
import { hashPassword } from '../../src/security/password.js';

/** Imposta una password reale e restituisce il login dell'utente. */
export async function setPassword(ownerDb: Kysely<Database>, userId: string, password: string): Promise<string> {
  await ownerDb.updateTable('users').set({ password_hash: await hashPassword(password) }).where('id', '=', userId).execute();
  return (await ownerDb.selectFrom('users').select('login').where('id', '=', userId).executeTakeFirstOrThrow()).login;
}

export async function loginAs(app: FastifyInstance, login: string, password: string): Promise<TestSession> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password } });
  if (res.statusCode !== 200) throw new Error(`Login fallito: ${res.statusCode} ${res.body}`);
  const body: { csrfToken: string } = res.json();
  return { cookie: cookieFrom(res), csrf: body.csrfToken };
}
```

- [ ] **Step 2: Scrivi il test (deve fallire)**

`apps/backend/test/http/auth.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { VALID_PROFILE, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { APP_ORIGIN, COOKIE_NAME, authHeaders, cookieFrom, loginAs, makeApp, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const PASSWORD = 'Tennis sul lago 7';

describe('registrazione', () => {
  it('crea il cliente con tessera in attesa; password debole, campi extra ed email duplicata rifiutati', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const register = (payload: object) => app.inject({ method: 'POST', url: '/api/auth/register', headers: { origin: APP_ORIGIN }, payload });
    const ok = await register({ ...VALID_PROFILE, password: PASSWORD });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ cardNumber: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{10}$/) as unknown });
    const weak = await register({ ...VALID_PROFILE, email: 'altro@example.test', password: 'corta' });
    expect([weak.statusCode, weak.json()]).toEqual([400, { error: { code: 'WEAK_PASSWORD', details: { problem: 'TOO_SHORT' } } }]);
    expect((await register({ ...VALID_PROFILE, email: 'terzo@example.test', password: PASSWORD, role: 'admin' })).statusCode).toBe(400);
    expect((await register({ ...VALID_PROFILE, password: PASSWORD })).json()).toEqual({ error: { code: 'EMAIL_TAKEN' } });
  });
});

describe('login', () => {
  it('cookie sicuro, token CSRF, /me; il cliente in attesa di attivazione può accedere ma non prenotare', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb, { cardStatus: 'pending' });
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(new RegExp(`^${COOKIE_NAME}=[A-Za-z0-9_-]{43};`));
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(setCookie).toContain(flag);
    const body: { user: unknown; csrfToken: string } = res.json();
    expect(body.user).toEqual({ id: customerId, role: 'customer', mustChangePassword: false, locale: 'it' });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookieFrom(res) } });
    expect(me.json()).toEqual({ user: body.user, csrfToken: body.csrfToken });
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'details']).where('action', '=', 'auth.login').execute();
    expect(audit).toEqual([{ action: 'auth.login', details: {} }]);
  });

  it('stessa risposta per utente inesistente, password sbagliata e account disattivato', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const reception = await insertStaff(t.ownerDb, 'reception');
    const login = await setPassword(t.ownerDb, reception.id, PASSWORD);
    const attempt = async (l: string, p: string) => {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login: l, password: p } });
      return [r.statusCode, r.body];
    };
    const expected = [401, JSON.stringify({ error: { code: 'INVALID_CREDENTIALS' } })];
    expect(await attempt('nessuno', PASSWORD)).toEqual(expected);
    expect(await attempt(login, 'Sbagliata-123')).toEqual(expected);
    await t.ownerDb.updateTable('users').set({ status: 'disabled' }).where('id', '=', reception.id).execute();
    expect(await attempt(login, PASSWORD)).toEqual(expected);
  });

  it('dopo 5 errori l\'account è bloccato 15 minuti, anche con la password giusta', async () => {
    const t = db();
    const { app, setNow } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const attempt = (p: string) => app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: p } });
    for (let i = 0; i < 5; i++) expect((await attempt('Sbagliata-123')).statusCode).toBe(401);
    expect((await attempt(PASSWORD)).json()).toEqual({ error: { code: 'TOO_MANY_ATTEMPTS' } });
    setNow(new Date(NOW.getTime() + 15 * 60_000 + 1));
    expect((await attempt(PASSWORD)).statusCode).toBe(200);
  });

  it('rate limit per IP: oltre 20 tentativi al minuto → 429', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login: `u${i}`, password: 'x' } });
      codes.push(r.statusCode);
    }
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes[20]).toBe(429);
  });

  it('un nuovo login revoca la sessione precedente dello stesso browser', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const login = await setPassword(t.ownerDb, customerId, PASSWORD);
    const first = await loginAs(app, login, PASSWORD);
    const second = await app.inject({ method: 'POST', url: '/api/auth/login', headers: authHeaders(first), payload: { login, password: PASSWORD } });
    expect(second.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: first.cookie } })).statusCode).toBe(401);
  });
});

describe('logout e cambio password', () => {
  it('logout revoca la sessione e cancella il cookie', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customerId = await insertCustomer(t.ownerDb);
    const s = await loginAs(app, await setPassword(t.ownerDb, customerId, PASSWORD), PASSWORD);
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: authHeaders(s) });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain(`${COOKIE_NAME}=;`);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: s.cookie } })).statusCode).toBe(401);
  });

  it('password temporanea: tutto bloccato tranne il cambio; dopo il cambio la vecchia sessione non vale più', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW, (a) => {
      a.get('/api/test/customer', { config: { access: 'customer' } }, async () => ({ ok: true }));
    });
    const customerId = await insertCustomer(t.ownerDb);
    const login = await setPassword(t.ownerDb, customerId, 'Temporanea-Xy7k');
    await t.ownerDb.updateTable('users').set({ must_change_password: true }).where('id', '=', customerId).execute();
    const s = await loginAs(app, login, 'Temporanea-Xy7k');
    expect((await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(s) })).statusCode).toBe(403);
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: authHeaders(s), payload: { currentPassword: 'no', newPassword: PASSWORD } });
    expect(wrong.json()).toEqual({ error: { code: 'WRONG_PASSWORD' } });
    const changed = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: authHeaders(s), payload: { currentPassword: 'Temporanea-Xy7k', newPassword: PASSWORD } });
    expect(changed.statusCode).toBe(200);
    const fresh = { cookie: cookieFrom(changed), csrf: (changed.json<{ csrfToken: string }>()).csrfToken };
    expect((await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(s) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/test/customer', headers: authHeaders(fresh) })).statusCode).toBe(200);
  });
});
```

Esegui: `cd apps/backend && npx vitest run test/http/auth.test.ts`
Atteso: FAIL. `loginAs`/`setPassword` esistono, ma le rotte rispondono 404.

- [ ] **Step 3: Implementa il blocco temporaneo e le rotte**

`apps/backend/src/http/login-throttle.ts`:
```ts
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;
const MAX_ENTRIES = 10_000;

interface Entry {
  failures: number;
  windowStart: number;
  lockedUntil: number;
}

/**
 * Blocco temporaneo per account dopo troppi errori di login (in memoria: un solo processo backend).
 * Mai permanente, per non permettere a chiunque di bloccare gli account altrui.
 */
export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  isLocked(key: string, now: Date): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && entry.lockedUntil > now.getTime();
  }

  recordFailure(key: string, now: Date): void {
    const t = now.getTime();
    let entry = this.entries.get(key);
    if (!entry || t - entry.windowStart > WINDOW_MS) entry = { failures: 0, windowStart: t, lockedUntil: 0 };
    entry.failures += 1;
    if (entry.failures >= MAX_FAILURES) entry.lockedUntil = t + LOCK_MS;
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  reset(key: string): void {
    this.entries.delete(key);
  }
}
```

`apps/backend/src/http/routes/auth.ts`:
```ts
import { changePasswordRequestSchema, loginRequestSchema, registerRequestSchema } from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../domain/audit.js';
import { DomainError } from '../../domain/errors.js';
import { authenticate, changePassword } from '../../modules/accounts/service.js';
import { registerCustomerOnline } from '../../modules/customers/service.js';
import { assertPasswordPolicy, hashPassword } from '../../security/password.js';
import { createSession, csrfTokenFor, revokeSession } from '../../security/sessions.js';
import { clearSessionCookie, setSessionCookie } from '../hooks.js';
import { LoginThrottle } from '../login-throttle.js';
import { parse, requireActor, requireSession } from '../validation.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const throttle = new LoginThrottle();
  const { db, config } = app.deps;

  app.post('/api/auth/register', { config: { access: 'public', rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request, reply) => {
    const { password, ...profile } = parse(registerRequestSchema, request.body);
    assertPasswordPolicy(password, profile.email);
    const result = await registerCustomerOnline(app.deps, { ...profile, passwordHash: await hashPassword(password) });
    return reply.code(201).send({ customerId: result.customerId, cardNumber: result.cardNumber });
  });

  app.post('/api/auth/login', { config: { access: 'public', rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const body = parse(loginRequestSchema, request.body);
    const now = app.deps.now();
    const key = body.login.toLowerCase();
    if (throttle.isLocked(key, now)) throw new DomainError('TOO_MANY_ATTEMPTS');
    const user = await authenticate(db, body.login, body.password);
    if (!user) {
      throttle.recordFailure(key, now);
      throw new DomainError('INVALID_CREDENTIALS');
    }
    throttle.reset(key);
    // Rotazione: un login dallo stesso browser invalida la sessione precedente.
    if (request.auth.session) await revokeSession(db, request.auth.session.sessionId, now);
    const { token, expiresAt } = await createSession(db, user, now, request.headers['user-agent']);
    setSessionCookie(reply, config, token, expiresAt);
    await writeAudit(db, { type: 'user', id: user.id, role: user.role }, now, { action: 'auth.login', entityType: 'user', entityId: user.id });
    return { user, csrfToken: csrfTokenFor(token) };
  });

  app.post('/api/auth/logout', { config: { access: 'authenticated', allowWhilePasswordChange: true } }, async (request, reply) => {
    await revokeSession(db, requireSession(request).sessionId, app.deps.now());
    clearSessionCookie(reply, config);
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { config: { access: 'authenticated', allowWhilePasswordChange: true } }, async (request) => {
    const session = requireSession(request);
    return {
      user: { id: session.userId, role: session.role, mustChangePassword: session.mustChangePassword, locale: session.locale },
      csrfToken: csrfTokenFor(session.token),
    };
  });

  app.post(
    '/api/auth/change-password',
    { config: { access: 'authenticated', allowWhilePasswordChange: true, rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const actor = requireActor(request);
      await changePassword(app.deps, actor, parse(changePasswordRequestSchema, request.body));
      // changePassword ha revocato tutte le sessioni: ne apriamo una nuova per questo browser.
      const { token, expiresAt } = await createSession(db, actor, app.deps.now(), request.headers['user-agent']);
      setSessionCookie(reply, config, token, expiresAt);
      return { csrfToken: csrfTokenFor(token) };
    },
  );
}
```

In `apps/backend/src/http/app.ts`, dopo `await app.register(healthRoutes);`:
```ts
  await app.register(authRoutes);
```
con l'import `import { authRoutes } from './routes/auth.js';`.

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `cd apps/backend && npx vitest run test/http`, poi `npm test && npm run typecheck && npm run lint` dalla radice.
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/backend
git commit -m "feat(http): registrazione, login con blocco temporaneo, logout, me e cambio password"
```

---

### Task 5: Bacheca pubblica

**Files:**
- Create: `apps/backend/src/modules/board/service.ts`, `apps/backend/src/http/routes/public.ts`
- Modify: `apps/backend/src/http/app.ts`
- Test: `apps/backend/src/modules/board/service.test.ts`, `apps/backend/test/http/public.test.ts`

**Interfaces:**
- Consumes:
  - `slotsForDay`, `localDateOf`, `TIME_ZONE`, `isoDateSchema` (shared)
  - `getSettings`, `listCurrentPrices` (piano 1)
- Produces:
  - `MAX_BOARD_DAYS = 15`, `SlotStatus = 'free' | 'booked' | 'closed' | 'past'`
  - `BoardCourt { courtId; name; sport; slotMinutes; priceCents; days: BoardDay[] }`, `BoardDay { date; slots: BoardSlot[] }`, `BoardSlot { startsAt: string; endsAt: string; status: SlotStatus }`
  - `getAvailability(db, { from: string; days: number }, now): Promise<BoardCourt[]>`
  - Rotte:
    - `GET /api/public/info` → `{ hours, rules: { cancellationWindowMinutes, bookingHorizonDays, maxActiveBookings }, facilityInfo, courts }`
    - `GET /api/public/availability?from=YYYY-MM-DD&days=N` → `{ courts: BoardCourt[] }`

- [ ] **Step 1: Scrivi i test (devono fallire)**

`apps/backend/src/modules/board/service.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { courtByName, expectDomainError, insertBookingRow, insertCustomer, insertStaff, rome } from '../../../test/helpers/fixtures.js';
import { getAvailability } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function statusesOf(courts: Awaited<ReturnType<typeof getAvailability>>, name: string) {
  const court = courts.find((c) => c.name === name);
  return court?.days[0]?.slots.map((s) => s.status) ?? [];
}

describe('getAvailability', () => {
  it('passato, libero, prenotato (anche su più fasce) e chiuso', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T12:00') });
    await insertBookingRow(t.ownerDb, { label: 'Evento scuola', courtName: 'Tennis 1', startsAt: rome('2026-11-02T15:00'), minutes: 180 });
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T20:00'), state: 'cancelled', paymentState: 'none' });
    const admin = await insertStaff(t.ownerDb, 'admin');
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    await t.ownerDb.insertInto('court_closures').values({
      court_id: tennis1.id, starts_at: rome('2026-11-02T21:00'), ends_at: rome('2026-11-02T23:00'), reason: 'Manutenzione', created_by: admin.id,
    }).execute();
    const courts = await getAvailability(t.appDb, { from: '2026-11-02', days: 1 }, NOW);
    expect(courts.map((c) => c.name)).toEqual(['Calcio', 'Tennis 1', 'Tennis 2', 'Canestro', 'Bocce']);
    expect(statusesOf(courts, 'Tennis 1')).toEqual([
      'past', 'past', 'past', 'free', 'booked', 'free', 'free', 'booked', 'booked', 'booked', 'free', 'free', 'free', 'closed', 'closed',
    ]);
    expect(statusesOf(courts, 'Tennis 2').filter((s) => s === 'free')).toHaveLength(12);
    expect(courts.find((c) => c.name === 'Calcio')?.priceCents).toBe(6000);
  });

  it('un campo disattivato risulta chiuso', async () => {
    const t = db();
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    await t.ownerDb.updateTable('courts').set({ active: false }).where('id', '=', bocce.id).execute();
    const courts = await getAvailability(t.appDb, { from: '2026-11-03', days: 1 }, NOW);
    expect(new Set(statusesOf(courts, 'Bocce'))).toEqual(new Set(['closed']));
  });

  it('intervallo: da oggi a oggi+14; massimo 15 giorni', async () => {
    const t = db();
    expect((await getAvailability(t.appDb, { from: '2026-11-02', days: 15 }, NOW))[0]?.days).toHaveLength(15);
    expect((await getAvailability(t.appDb, { from: '2026-11-16', days: 1 }, NOW))[0]?.days[0]?.date).toBe('2026-11-16');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-01', days: 1 }, NOW), 'INVALID_INPUT');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-17', days: 1 }, NOW), 'INVALID_INPUT');
    await expectDomainError(getAvailability(t.appDb, { from: '2026-11-02', days: 16 }, NOW), 'INVALID_INPUT');
  });

  it('giorno del cambio d\'ora: prima fascia alle 08:00 locali', async () => {
    const courts = await getAvailability(db().appDb, { from: '2026-10-25', days: 1 }, rome('2026-10-24T10:00'));
    expect(courts[1]?.days[0]?.slots[0]?.startsAt).toBe('2026-10-25T07:00:00.000Z');
  });
});
```

`apps/backend/test/http/public.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { insertBookingRow, insertCustomer, rome } from '../helpers/fixtures.js';
import { makeApp } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('API pubblica', () => {
  it('disponibilità senza alcun dato personale', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const customer = await t.ownerDb.selectFrom('customers').select(['last_name', 'email']).where('user_id', '=', customerId).executeTakeFirstOrThrow();
    await insertBookingRow(t.ownerDb, { customerId, startsAt: rome('2026-11-02T12:00') });
    await insertBookingRow(t.ownerDb, { label: 'Evento scuola Rossi', courtName: 'Calcio', startsAt: rome('2026-11-02T14:00') });
    const { app } = await makeApp(t.appDb, NOW);
    const res = await app.inject({ method: 'GET', url: '/api/public/availability' });
    expect(res.statusCode).toBe(200);
    for (const secret of [customer.last_name, customer.email ?? '', 'Evento', customerId]) expect(res.body).not.toContain(secret);
    const body: { courts: Array<{ days: Array<{ date: string }> }> } = res.json();
    expect(body.courts[0]?.days.map((d) => d.date)).toEqual(['2026-11-02']);
  });

  it('parametri: giorni fuori intervallo, data non valida, parametri sconosciuti → 400', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    for (const qs of ['days=16', 'days=0', 'from=02-11-2026', 'from=2026-11-01', 'foo=1']) {
      expect((await app.inject({ method: 'GET', url: `/api/public/availability?${qs}` })).statusCode, qs).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: '/api/public/availability?from=2026-11-03&days=7' })).statusCode).toBe(200);
  });

  it('info: orari, regole e prezzi', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const body: { hours: unknown; rules: unknown; courts: Array<{ name: string; priceCents: number }> } =
      (await app.inject({ method: 'GET', url: '/api/public/info' })).json();
    expect(body.hours).toEqual({ open: '08:00', close: '23:00' });
    expect(body.rules).toEqual({ cancellationWindowMinutes: 120, bookingHorizonDays: 14, maxActiveBookings: 3 });
    expect(body.courts.map((c) => [c.name, c.priceCents])).toContainEqual(['Bocce', 1000]);
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/modules/board test/http/public.test.ts`
Atteso: FAIL, moduli mancanti e rotte 404.

- [ ] **Step 2: Implementa**

`apps/backend/src/modules/board/service.ts`:
```ts
import { localDateOf, slotsForDay, TIME_ZONE, type Slot, type Sport } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { Database } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import { listCurrentPrices } from '../courts/pricing.js';
import { getSettings } from '../courts/settings.js';

/** Oggi più le due settimane successive (spec §2.2). */
export const MAX_BOARD_DAYS = 15;

export type SlotStatus = 'free' | 'booked' | 'closed' | 'past';

export interface BoardSlot {
  startsAt: string;
  endsAt: string;
  status: SlotStatus;
}

export interface BoardDay {
  date: string;
  slots: BoardSlot[];
}

export interface BoardCourt {
  courtId: string;
  name: string;
  sport: Sport;
  slotMinutes: number;
  priceCents: number;
  days: BoardDay[];
}

interface Interval {
  starts_at: Date;
  ends_at: Date;
}

const overlaps = (slot: Slot, r: Interval) =>
  r.starts_at.getTime() < slot.endsAt.getTime() && r.ends_at.getTime() > slot.startsAt.getTime();

function groupByCourt<T extends Interval & { court_id: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(row.court_id, [...(map.get(row.court_id) ?? []), row]);
  return map;
}

/** Solo intervalli e stati: nessun dato su chi ha prenotato (spec §2.2). */
export async function getAvailability(db: Kysely<Database>, input: { from: string; days: number }, now: Date): Promise<BoardCourt[]> {
  const today = DateTime.fromISO(localDateOf(now), { zone: TIME_ZONE });
  const from = DateTime.fromISO(input.from, { zone: TIME_ZONE });
  if (!from.isValid || !Number.isInteger(input.days) || input.days < 1 || input.days > MAX_BOARD_DAYS) {
    throw new DomainError('INVALID_INPUT', 'Intervallo non valido');
  }
  const last = from.plus({ days: input.days - 1 });
  if (from.toMillis() < today.toMillis() || last.toMillis() > today.plus({ days: MAX_BOARD_DAYS - 1 }).toMillis()) {
    throw new DomainError('INVALID_INPUT', 'Si possono consultare solo oggi e le due settimane successive');
  }
  const dates = Array.from({ length: input.days }, (_, i) => from.plus({ days: i }).toISODate() ?? '');
  const rangeStart = from.startOf('day').toJSDate();
  const rangeEnd = last.plus({ days: 1 }).startOf('day').toJSDate();

  const { hours } = await getSettings(db);
  const courts = await listCurrentPrices(db, now);
  const [bookings, closures] = await Promise.all([
    db.selectFrom('bookings').select(['court_id', 'starts_at', 'ends_at'])
      .where('state', '=', 'active').where('starts_at', '<', rangeEnd).where('ends_at', '>', rangeStart).execute(),
    db.selectFrom('court_closures').select(['court_id', 'starts_at', 'ends_at'])
      .where('starts_at', '<', rangeEnd).where('ends_at', '>', rangeStart).execute(),
  ]);
  const bookingsByCourt = groupByCourt(bookings);
  const closuresByCourt = groupByCourt(closures);

  return courts.map((court) => {
    const courtBookings = bookingsByCourt.get(court.courtId) ?? [];
    const courtClosures = closuresByCourt.get(court.courtId) ?? [];
    const statusOf = (slot: Slot): SlotStatus => {
      if (slot.startsAt.getTime() <= now.getTime()) return 'past';
      if (!court.active || courtClosures.some((c) => overlaps(slot, c))) return 'closed';
      if (courtBookings.some((b) => overlaps(slot, b))) return 'booked';
      return 'free';
    };
    return {
      courtId: court.courtId,
      name: court.name,
      sport: court.sport,
      slotMinutes: court.slotMinutes,
      priceCents: court.priceCents,
      days: dates.map((date) => ({
        date,
        slots: slotsForDay(date, court.slotMinutes, hours).map((slot) => ({
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
          status: statusOf(slot),
        })),
      })),
    };
  });
}
```

`apps/backend/src/http/routes/public.ts`:
```ts
import { isoDateSchema, localDateOf } from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getAvailability, MAX_BOARD_DAYS } from '../../modules/board/service.js';
import { listCurrentPrices } from '../../modules/courts/pricing.js';
import { getSettings } from '../../modules/courts/settings.js';
import { parse } from '../validation.js';

const availabilityQuery = z.object({
  from: isoDateSchema.optional(),
  days: z.coerce.number().int().min(1).max(MAX_BOARD_DAYS).default(1),
}).strict();

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.deps;

  app.get('/api/public/info', { config: { access: 'public' } }, async () => {
    const now = app.deps.now();
    const { hours, rules } = await getSettings(db);
    const { facility_info: facilityInfo } = await db.selectFrom('settings').select('facility_info').executeTakeFirstOrThrow();
    const courts = await listCurrentPrices(db, now);
    return {
      hours,
      rules: {
        cancellationWindowMinutes: rules.cancellationWindowMinutes,
        bookingHorizonDays: rules.bookingHorizonDays,
        maxActiveBookings: rules.maxActiveBookings,
      },
      facilityInfo,
      courts: courts.map((c) => ({ courtId: c.courtId, name: c.name, sport: c.sport, slotMinutes: c.slotMinutes, active: c.active, priceCents: c.priceCents })),
    };
  });

  app.get('/api/public/availability', { config: { access: 'public' } }, async (request) => {
    const now = app.deps.now();
    const query = parse(availabilityQuery, request.query);
    return { courts: await getAvailability(db, { from: query.from ?? localDateOf(now), days: query.days }, now) };
  });
}
```
In `app.ts`: `import { publicRoutes } from './routes/public.js';` e `await app.register(publicRoutes);`.

- [ ] **Step 3: Esegui i test per verificare che passino**

Esegui: `cd apps/backend && npx vitest run src/modules/board test/http`, poi `npm test && npm run typecheck && npm run lint` dalla radice.
Atteso: PASS e nessun errore.

- [ ] **Step 4: Commit**

```bash
git add apps/backend
git commit -m "feat(http): bacheca pubblica con disponibilità senza dati personali"
```

---

### Task 6: Area cliente

**Files:**
- Modify: `packages/shared/src/schemas/api.ts` (schemi di prenotazione e profilo)
- Create: `apps/backend/src/modules/customers/queries.ts`, `apps/backend/src/http/dto.ts`, `apps/backend/src/http/routes/me.ts`
- Modify: `apps/backend/src/modules/customers/service.ts` (`updateCustomerProfile`)
- Modify: `apps/backend/test/helpers/fixtures.ts` (`insertCustomer` cifra un telefono vero)
- Modify: `apps/backend/src/http/app.ts`
- Test: `apps/backend/src/modules/customers/profile.test.ts`, `apps/backend/test/http/me.test.ts`

**Interfaces:**
- Consumes: servizi del piano 1 (`createStandardBooking`, `cancelBooking`, `modifyBooking`, `checkEligibility`, `getOpenDebt`, `findCurrentCard`, `getSettings`, `PHONE_CONTEXT`), `classifyCancellation`; Task 3 e 4.
- Produces:
  - `@palle/shared`: `bookingRequestSchema` (`{ courtId: uuid, startsAt: istante con fuso }`), `profilePatchRequestSchema`, `bookingScopeSchema` (`'upcoming' | 'past'`)
  - `customers/queries.ts`:
    - `CustomerOverview`, `getCustomerOverview(db, cipher, customerId): Promise<CustomerOverview>`
    - `CustomerBookingView`, `listCustomerBookings(db, customerId, now, scope, limit?): Promise<CustomerBookingView[]>`
  - `customers/service.ts`: `updateCustomerProfile(ctx, actor, customerId, patch): Promise<void>`. Solo il cliente stesso o l'admin (D8).
  - `http/dto.ts`: `BookingDto`, `bookingDto(b: Booking): BookingDto`
  - Rotte (access `customer`):
    - `GET /api/me/status`
    - `GET /api/me/bookings?scope=`
    - `POST /api/me/bookings` → 201 `BookingDto`
    - `POST /api/me/bookings/:id/cancel` → `{ booking, kind }`
    - `POST /api/me/bookings/:id/modify` → `BookingDto`
    - `PATCH /api/me/profile` → 204

- [ ] **Step 1: Schemi e fixture**

Aggiungi a `packages/shared/src/schemas/api.ts`:
```ts
export const bookingRequestSchema = z.object({ courtId: z.uuid(), startsAt: isoInstantSchema }).strict();
export const profilePatchRequestSchema = customerProfileSchema.partial().strict();
export const bookingScopeSchema = z.enum(['upcoming', 'past']);
```
> Le definizioni devono stare **dopo** `isoInstantSchema` nel file.

In `apps/backend/test/helpers/fixtures.ts`, dentro `insertCustomer`, sostituisci `phone_enc: 'v1:AA==:AA==:AA=='` con:
```ts
      phone_enc: testCipher.encrypt('+390000000000', 'customers.phone_enc'),
```
> `testCipher` è definito più in basso nello stesso modulo. Viene letto solo quando `insertCustomer` viene chiamata, quindi l'ordine non conta.

- [ ] **Step 2: Scrivi i test (devono fallire)**

`apps/backend/src/modules/customers/profile.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { customerActor, expectDomainError, insertCustomer, insertStaff, makeCtx, rome, testCipher } from '../../../test/helpers/fixtures.js';
import { getCustomerOverview } from './queries.js';
import { PHONE_CONTEXT, updateCustomerProfile } from './service.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('updateCustomerProfile (D8)', () => {
  it('il cliente modifica i propri dati; l\'email aggiorna anche il login', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const id = await insertCustomer(t.ownerDb);
    await updateCustomerProfile(ctx, customerActor(id), id, { email: 'Nuova.Mail@Example.test', phone: '+39 347 000 1111', locale: 'de' });
    const user = await t.ownerDb.selectFrom('users').select(['login', 'locale']).where('id', '=', id).executeTakeFirstOrThrow();
    expect(user).toEqual({ login: 'nuova.mail@example.test', locale: 'de' });
    const c = await t.ownerDb.selectFrom('customers').select(['email', 'phone_enc']).where('user_id', '=', id).executeTakeFirstOrThrow();
    expect([c.email, testCipher.decrypt(c.phone_enc ?? '', PHONE_CONTEXT)]).toEqual(['nuova.mail@example.test', '+393470001111']);
    const audit = await t.ownerDb.selectFrom('audit_log').select('details').where('action', '=', 'customer.profile_updated').executeTakeFirstOrThrow();
    expect(audit.details).toEqual({ fields: ['email', 'phone', 'locale'] });
  });

  it('la reception non modifica; l\'admin sì; un altro cliente no; email già usata e patch vuota rifiutate', async () => {
    const t = db();
    const ctx = makeCtx(t.appDb, NOW);
    const id = await insertCustomer(t.ownerDb);
    const other = await insertCustomer(t.ownerDb);
    const otherEmail = (await t.ownerDb.selectFrom('customers').select('email').where('user_id', '=', other).executeTakeFirstOrThrow()).email ?? '';
    await expectDomainError(updateCustomerProfile(ctx, await insertStaff(t.ownerDb, 'reception'), id, { lastName: 'X' }), 'FORBIDDEN');
    await expectDomainError(updateCustomerProfile(ctx, customerActor(other), id, { lastName: 'X' }), 'FORBIDDEN');
    await updateCustomerProfile(ctx, await insertStaff(t.ownerDb, 'admin'), id, { lastName: 'Verdi' });
    await expectDomainError(updateCustomerProfile(ctx, customerActor(id), id, { email: otherEmail }), 'EMAIL_TAKEN');
    await expectDomainError(updateCustomerProfile(ctx, customerActor(id), id, {}), 'INVALID_INPUT');
    await expectDomainError(updateCustomerProfile(ctx, customerActor(id), id, { phone: 'abc' }), 'INVALID_INPUT');
  });

  it('scheda cliente: telefono in chiaro solo nella risposta, tessera, strike, idoneità, debito', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const overview = await getCustomerOverview(t.appDb, testCipher, id);
    expect(overview).toMatchObject({
      customerId: id, phone: '+390000000000', card: { status: 'active' }, activeStrikes: [],
      eligibility: { eligible: true }, openDebt: { totalCents: 0 },
    });
  });
});
```

`apps/backend/test/http/me.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');
const PASSWORD = 'Tennis sul lago 7';

async function setup(cardStatus: 'active' | 'pending' = 'active') {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const customerId = await insertCustomer(t.ownerDb, { cardStatus });
  const session = await sessionFor(t.appDb, { id: customerId, role: 'customer' }, NOW);
  const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(session), ...(payload ? { payload } : {}) });
  return { t, app, customerId, session, tennis1, call };
}

describe('area cliente', () => {
  it('prenota, vede l\'elenco con lo stato della cancellazione, cancella e sposta', async () => {
    const { tennis1, call } = await setup();
    const created = await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T18:00:00+01:00' });
    expect(created.statusCode).toBe(201);
    const booking: { id: string; priceCents: number; startsAt: string } = created.json();
    expect([booking.priceCents, booking.startsAt]).toEqual([1800, '2026-11-03T17:00:00.000Z']);
    const list: Array<{ id: string; cancellation: string; courtName: string }> = (await call('GET', '/api/me/bookings?scope=upcoming')).json();
    expect(list).toEqual([expect.objectContaining({ id: booking.id, cancellation: 'free', courtName: 'Tennis 1' })]);
    const moved = await call('POST', `/api/me/bookings/${booking.id}/modify`, { courtId: tennis1.id, startsAt: '2026-11-04T18:00:00+01:00' });
    expect(moved.statusCode).toBe(200);
    const movedId = moved.json<{ id: string }>().id;
    const cancelled = await call('POST', `/api/me/bookings/${movedId}/cancel`);
    expect(cancelled.json()).toMatchObject({ kind: 'free', booking: { state: 'cancelled' } });
  });

  it('input ambiguo o malformato → 400; regole di dominio → 422 con codice', async () => {
    const { tennis1, call } = await setup('pending');
    expect((await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T18:00:00' })).statusCode).toBe(400);
    expect((await call('POST', '/api/me/bookings', { courtId: 'non-uuid', startsAt: '2026-11-03T18:00:00Z' })).statusCode).toBe(400);
    expect((await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z', customerId: tennis1.id })).statusCode).toBe(400);
    const pending = await call('POST', '/api/me/bookings', { courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' });
    expect([pending.statusCode, pending.json()]).toEqual([422, { error: { code: 'CARD_NOT_ACTIVE' } }]);
    expect((await call('POST', '/api/me/bookings/non-uuid/cancel')).statusCode).toBe(400);
  });

  it('le prenotazioni altrui risultano inesistenti (404)', async () => {
    const { t, tennis1, call } = await setup();
    const otherId = await insertCustomer(t.ownerDb);
    const other = await sessionFor(t.appDb, { id: otherId, role: 'customer' }, NOW);
    const { app } = await makeApp(t.appDb, NOW);
    const theirs = await app.inject({
      method: 'POST', url: '/api/me/bookings', headers: authHeaders(other),
      payload: { courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' },
    });
    const theirId = theirs.json<{ id: string }>().id;
    for (const action of ['cancel', 'modify']) {
      const res = await call('POST', `/api/me/bookings/${theirId}/${action}`, action === 'modify' ? { courtId: tennis1.id, startsAt: '2026-11-05T17:00:00Z' } : undefined);
      expect([res.statusCode, res.json()], action).toEqual([404, { error: { code: 'NOT_FOUND' } }]);
    }
  });

  it('stato del cliente e modifica del profilo (poi login con la nuova email)', async () => {
    const { t, app, customerId, call } = await setup();
    const status = (await call('GET', '/api/me/status')).json<{ phone: string; card: { status: string }; eligibility: { eligible: boolean } }>();
    expect([status.phone, status.card.status, status.eligibility.eligible]).toEqual(['+390000000000', 'active', true]);
    await setPassword(t.ownerDb, customerId, PASSWORD);
    expect((await call('PATCH', '/api/me/profile', { email: 'nuova@example.test' })).statusCode).toBe(204);
    expect((await call('PATCH', '/api/me/profile', { role: 'admin' })).statusCode).toBe(400);
    await loginAs(app, 'nuova@example.test', PASSWORD);
  });

  it('lo staff non usa l\'area cliente', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
    expect((await app.inject({ method: 'GET', url: '/api/me/status', headers: authHeaders(reception) })).statusCode).toBe(403);
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/modules/customers test/http/me.test.ts`
Atteso: FAIL, moduli mancanti e rotte 404.

- [ ] **Step 3: Implementa query, servizio, DTO e rotte**

`apps/backend/src/modules/customers/queries.ts`:
```ts
import { classifyCancellation, type CancellationKind } from '@palle/shared';
import type { Kysely } from 'kysely';
import type { BookingKind, BookingState, CardStatus, CustomerStatus, Database, Locale, PaymentState } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';
import type { FieldCipher } from '../../security/field-cipher.js';
import { getSettings } from '../courts/settings.js';
import { getOpenDebt, type OpenDebt } from '../payments/service.js';
import { checkEligibility, type Eligibility } from './eligibility.js';
import { findCurrentCard } from './repository.js';
import { PHONE_CONTEXT } from './service.js';

export interface CustomerOverview {
  customerId: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  email: string | null;
  phone: string | null;
  locale: Locale;
  status: CustomerStatus;
  card: { id: string; number: string; status: CardStatus; blockReason: 'lost' | 'other' | null } | null;
  activeStrikes: Array<{ id: string; kind: 'automatic' | 'manual'; reason: string | null; bookingId: string | null; createdAt: string }>;
  eligibility: Eligibility;
  openDebt: OpenDebt;
}

export interface CustomerBookingView {
  id: string;
  courtId: string;
  courtName: string;
  kind: BookingKind;
  startsAt: string;
  endsAt: string;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  cancellation: CancellationKind;
}

export async function getCustomerOverview(db: Kysely<Database>, cipher: FieldCipher, customerId: string): Promise<CustomerOverview> {
  const c = await db
    .selectFrom('customers')
    .innerJoin('users', 'users.id', 'customers.user_id')
    .select(['customers.user_id', 'customers.first_name', 'customers.last_name', 'customers.birth_date', 'customers.email', 'customers.phone_enc', 'customers.status', 'users.locale'])
    .where('customers.user_id', '=', customerId)
    .executeTakeFirst();
  if (!c) throw new DomainError('NOT_FOUND', 'Cliente inesistente');
  const card = await findCurrentCard(db, customerId);
  const strikes = await db
    .selectFrom('strikes')
    .select(['id', 'kind', 'reason', 'booking_id', 'created_at'])
    .where('customer_id', '=', customerId)
    .where('cleared_at', 'is', null)
    .orderBy('created_at')
    .execute();
  const { rules } = await getSettings(db);
  return {
    customerId: c.user_id,
    firstName: c.first_name,
    lastName: c.last_name,
    birthDate: c.birth_date,
    email: c.email,
    phone: c.phone_enc ? cipher.decrypt(c.phone_enc, PHONE_CONTEXT) : null,
    locale: c.locale,
    status: c.status,
    card: card ? { id: card.id, number: card.number, status: card.status, blockReason: card.block_reason } : null,
    activeStrikes: strikes.map((s) => ({ id: s.id, kind: s.kind, reason: s.reason, bookingId: s.booking_id, createdAt: s.created_at.toISOString() })),
    eligibility: await checkEligibility(db, customerId, rules),
    openDebt: await getOpenDebt(db, customerId),
  };
}

export async function listCustomerBookings(
  db: Kysely<Database>,
  customerId: string,
  now: Date,
  scope: 'upcoming' | 'past',
  limit = 50,
): Promise<CustomerBookingView[]> {
  const { rules } = await getSettings(db);
  const base = db
    .selectFrom('bookings')
    .innerJoin('courts', 'courts.id', 'bookings.court_id')
    .select([
      'bookings.id', 'bookings.court_id', 'courts.name as court_name', 'bookings.kind', 'bookings.starts_at', 'bookings.ends_at',
      'bookings.state', 'bookings.payment_state', 'bookings.price_cents',
    ])
    .where('bookings.customer_id', '=', customerId);
  const rows = scope === 'upcoming'
    ? await base.where('bookings.ends_at', '>', now).orderBy('bookings.starts_at', 'asc').limit(limit).execute()
    : await base.where('bookings.ends_at', '<=', now).orderBy('bookings.starts_at', 'desc').limit(limit).execute();
  return rows.map((b) => ({
    id: b.id,
    courtId: b.court_id,
    courtName: b.court_name,
    kind: b.kind,
    startsAt: b.starts_at.toISOString(),
    endsAt: b.ends_at.toISOString(),
    state: b.state,
    paymentState: b.payment_state,
    priceCents: b.price_cents,
    cancellation: b.state === 'active' ? classifyCancellation(b.starts_at, now, rules) : 'not_allowed',
  }));
}
```

In `apps/backend/src/modules/customers/service.ts` aggiungi (completando gli import: `isPgError` da `../../domain/errors.js`, `lockCustomerOrFail` da `./repository.js`, e il tipo `Updateable` da `kysely` insieme a `CustomersTable` e `UsersTable` dal modulo del database):
```ts
/** D8: modificano l'anagrafica solo il cliente stesso e l'admin, mai la reception. */
export async function updateCustomerProfile(
  ctx: ServiceContext,
  actor: Actor,
  customerId: string,
  patch: Partial<CustomerProfileInput>,
): Promise<void> {
  const allowed = actor.type === 'user' && ((actor.role === 'customer' && actor.id === customerId) || actor.role === 'admin');
  if (!allowed) throw new DomainError('FORBIDDEN');
  const parsed = customerProfileSchema.partial().safeParse(patch);
  if (!parsed.success) {
    throw new DomainError('INVALID_INPUT', 'Dati non validi', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
  }
  const data = parsed.data;
  const fields = (['firstName', 'lastName', 'birthDate', 'email', 'phone', 'locale'] as const).filter((f) => data[f] !== undefined);
  if (fields.length === 0) throw new DomainError('INVALID_INPUT', 'Nessun campo da modificare');
  const now = ctx.now();
  const customerSet: Updateable<CustomersTable> = {};
  if (data.firstName !== undefined) customerSet.first_name = data.firstName;
  if (data.lastName !== undefined) customerSet.last_name = data.lastName;
  if (data.birthDate !== undefined) customerSet.birth_date = data.birthDate;
  if (data.email !== undefined) customerSet.email = data.email;
  if (data.phone !== undefined) customerSet.phone_enc = ctx.cipher.encrypt(data.phone, PHONE_CONTEXT);
  const userSet: Updateable<UsersTable> = { updated_at: now };
  if (data.email !== undefined) userSet.login = data.email;
  if (data.locale !== undefined) userSet.locale = data.locale;
  try {
    await ctx.db.transaction().execute(async (trx) => {
      await lockCustomerOrFail(trx, customerId);
      const current = await trx.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirstOrThrow();
      if (current.status === 'anonymized') throw new DomainError('INVALID_STATE');
      if (Object.keys(customerSet).length > 0) await trx.updateTable('customers').set(customerSet).where('user_id', '=', customerId).execute();
      await trx.updateTable('users').set(userSet).where('id', '=', customerId).execute();
      await writeAudit(trx, actor, now, { action: 'customer.profile_updated', entityType: 'customer', entityId: customerId, details: { fields } });
    });
  } catch (error) {
    if (isPgError(error, '23505')) throw new DomainError('EMAIL_TAKEN');
    throw error;
  }
}
```

`apps/backend/src/http/dto.ts`:
```ts
import type { Booking } from '../modules/bookings/repository.js';

export interface BookingDto {
  id: string;
  courtId: string;
  customerId: string | null;
  label: string | null;
  kind: Booking['kind'];
  seriesId: string | null;
  startsAt: string;
  endsAt: string;
  state: Booking['state'];
  paymentState: Booking['payment_state'];
  priceCents: number;
  priceNote: string | null;
}

export function bookingDto(b: Booking): BookingDto {
  return {
    id: b.id,
    courtId: b.court_id,
    customerId: b.customer_id,
    label: b.label,
    kind: b.kind,
    seriesId: b.series_id,
    startsAt: b.starts_at.toISOString(),
    endsAt: b.ends_at.toISOString(),
    state: b.state,
    paymentState: b.payment_state,
    priceCents: b.price_cents,
    priceNote: b.price_note,
  };
}
```

`apps/backend/src/http/routes/me.ts`:
```ts
import { bookingRequestSchema, bookingScopeSchema, profilePatchRequestSchema } from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { cancelBooking } from '../../modules/bookings/cancel.js';
import { modifyBooking } from '../../modules/bookings/modify.js';
import { createStandardBooking } from '../../modules/bookings/standard.js';
import { getCustomerOverview, listCustomerBookings } from '../../modules/customers/queries.js';
import { updateCustomerProfile } from '../../modules/customers/service.js';
import { bookingDto } from '../dto.js';
import { idParams, parse, requireActor } from '../validation.js';

const listQuery = z.object({ scope: bookingScopeSchema.default('upcoming') }).strict();

export async function meRoutes(app: FastifyInstance): Promise<void> {
  const access = { config: { access: 'customer' as const } };

  app.get('/api/me/status', access, async (request) => getCustomerOverview(app.deps.db, app.deps.cipher, requireActor(request).id));

  app.get('/api/me/bookings', access, async (request) => {
    const { scope } = parse(listQuery, request.query);
    return listCustomerBookings(app.deps.db, requireActor(request).id, app.deps.now(), scope);
  });

  app.post('/api/me/bookings', access, async (request, reply) => {
    const actor = requireActor(request);
    const body = parse(bookingRequestSchema, request.body);
    const booking = await createStandardBooking(app.deps, actor, { customerId: actor.id, courtId: body.courtId, startsAt: body.startsAt });
    return reply.code(201).send(bookingDto(booking));
  });

  app.post('/api/me/bookings/:id/cancel', access, async (request) => {
    const { id } = parse(idParams, request.params);
    const result = await cancelBooking(app.deps, requireActor(request), id);
    return { booking: bookingDto(result.booking), kind: result.kind };
  });

  app.post('/api/me/bookings/:id/modify', access, async (request) => {
    const { id } = parse(idParams, request.params);
    const body = parse(bookingRequestSchema, request.body);
    return bookingDto(await modifyBooking(app.deps, requireActor(request), { bookingId: id, courtId: body.courtId, startsAt: body.startsAt }));
  });

  app.patch('/api/me/profile', access, async (request, reply) => {
    const actor = requireActor(request);
    await updateCustomerProfile(app.deps, actor, actor.id, parse(profilePatchRequestSchema, request.body));
    return reply.code(204).send();
  });
}
```
In `app.ts`: `import { meRoutes } from './routes/me.js';` e `await app.register(meRoutes);`.

> Nota: `cancelBooking` di un cliente su una prenotazione altrui lancia `FORBIDDEN`, che il gestore degli errori trasforma in `404 NOT_FOUND` per i clienti. `modifyBooking` su una prenotazione speciale o inesistente lancia `NOT_FOUND`.

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `npm test && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore. Anche i test del piano 1 devono restare verdi con la nuova fixture del telefono.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/backend
git commit -m "feat(http): area cliente (stato, prenotazioni, cancellazione, modifica, profilo)"
```

---
### Task 7: Gestionale: clienti e tessere

**Files:**
- Modify: `packages/shared/src/schemas/api.ts` (schemi staff clienti)
- Modify: `apps/backend/src/modules/customers/queries.ts` (`searchCustomers`, `findCustomerByCardNumber`)
- Create: `apps/backend/src/http/routes/staff-customers.ts`
- Modify: `apps/backend/src/http/app.ts`
- Test: `apps/backend/test/http/staff-customers.test.ts`

**Interfaces:**
- Consumes:
  - piano 1: `createCustomerInPresence`, `activateCard`, `blockCard`, `unblockCard`, `replaceCard`, `assignManualStrike`, `getOpenDebt`, `settleAllDebts`
  - Task 2: `setTemporaryPassword`, `generateTemporaryPassword`, `hashPassword`
  - Task 6: `getCustomerOverview`, `listCustomerBookings`
- Produces:
  - `@palle/shared`: `customerSearchQuerySchema`, `staffCreateCustomerSchema` (= `customerProfileSchema.strict()`), `cardBlockRequestSchema`, `noteRequestSchema`, `strikeRequestSchema`
  - `customers/queries.ts`:
    - `CustomerSearchHit { customerId; firstName; lastName; email; cardNumber; cardStatus; status }`
    - `searchCustomers(db, q): Promise<CustomerSearchHit[]>`
    - `findCustomerByCardNumber(db, number): Promise<{ customerId: string; cardStatus: CardStatus } | null>`
  - Rotte (access `staff`):
    - `GET /api/staff/customers?q=`, `GET /api/staff/customers/:id`, `GET /api/staff/cards/by-number/:number`
    - `POST /api/staff/customers` → 201 `{ customerId, cardNumber, temporaryPassword }`
    - `POST /api/staff/customers/:id/temporary-password` → `{ temporaryPassword }`
    - `POST /api/staff/cards/:id/activate | block | unblock` → 204
    - `POST /api/staff/customers/:id/replace-card` → `{ cardId, cardNumber }`
    - `POST /api/staff/customers/:id/strikes` → 201
    - `GET /api/staff/customers/:id/debt`
    - `POST /api/staff/customers/:id/settle`

- [ ] **Step 1: Schemi condivisi**

Aggiungi a `packages/shared/src/schemas/api.ts`:
```ts
export const customerSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(100) }).strict();
export const staffCreateCustomerSchema = customerProfileSchema.strict();
export const cardBlockRequestSchema = z.object({ reason: z.enum(['lost', 'other']), note: z.string().trim().max(500).optional() }).strict();
export const noteRequestSchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
export const strikeRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
```

- [ ] **Step 2: Scrivi il test (deve fallire)**

`apps/backend/test/http/staff-customers.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { VALID_PROFILE, insertBookingRow, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(reception), ...(payload ? { payload } : {}) });
  return { t, app, call };
}

describe('gestionale: clienti e tessere', () => {
  it('crea un cliente in presenza: tessera attiva e password temporanea da cambiare al primo accesso', async () => {
    const { app, call } = await setup();
    const res = await call('POST', '/api/staff/customers', VALID_PROFILE);
    expect(res.statusCode).toBe(201);
    const body: { customerId: string; cardNumber: string; temporaryPassword: string } = res.json();
    expect(body.temporaryPassword).toHaveLength(16);
    const session = await loginAs(app, 'giulia.bianchi@example.test', body.temporaryPassword);
    const me = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: authHeaders(session) })).json<{ user: { mustChangePassword: boolean } }>();
    expect(me.user.mustChangePassword).toBe(true);
    const detail = (await call('GET', `/api/staff/customers/${body.customerId}`)).json<{ card: { status: string } }>();
    expect(detail.card.status).toBe('active');
  });

  it('ricerca per cognome, email o numero tessera; QR → scheda', async () => {
    const { t, call } = await setup();
    const id = await insertCustomer(t.ownerDb);
    const row = await t.ownerDb.selectFrom('customers').innerJoin('cards', 'cards.customer_id', 'customers.user_id')
      .select(['customers.last_name', 'customers.email', 'cards.number']).where('customers.user_id', '=', id).executeTakeFirstOrThrow();
    for (const q of [row.last_name.slice(0, 5), row.email ?? '', row.number.toLowerCase()]) {
      const hits: Array<{ customerId: string }> = (await call('GET', `/api/staff/customers?q=${encodeURIComponent(q)}`)).json();
      expect(hits.map((h) => h.customerId), q).toContain(id);
    }
    expect((await call('GET', '/api/staff/customers?q=%25')).statusCode).toBe(400);
    expect((await call('GET', '/api/staff/customers?q=%25%25')).json()).toEqual([]);
    const byCard = await call('GET', `/api/staff/cards/by-number/${row.number}`);
    expect(byCard.json()).toEqual({ customerId: id, cardStatus: 'active' });
    expect((await call('GET', '/api/staff/cards/by-number/ZZZZZZZZZZ')).statusCode).toBe(404);
  });

  it('scheda cliente con prenotazioni, strike e debito; attivazione, blocco, sostituzione', async () => {
    const { t, call } = await setup();
    const id = await insertCustomer(t.ownerDb, { cardStatus: 'pending' });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    const detail = (await call('GET', `/api/staff/customers/${id}`)).json<{ card: { id: string }; upcomingBookings: unknown[]; pastBookings: unknown[]; openDebt: { fineCents: number } }>();
    expect([detail.pastBookings.length, detail.openDebt.fineCents]).toEqual([1, 1800]);
    const cardId = detail.card.id;
    expect((await call('POST', `/api/staff/cards/${cardId}/activate`)).statusCode).toBe(204);
    expect((await call('POST', `/api/staff/cards/${cardId}/block`, { reason: 'lost', note: 'Smarrita' })).statusCode).toBe(204);
    expect((await call('POST', `/api/staff/cards/${cardId}/block`, { reason: 'lost' })).json()).toEqual({ error: { code: 'INVALID_STATE' } });
    const replaced = await call('POST', `/api/staff/customers/${id}/replace-card`);
    expect(replaced.json()).toMatchObject({ cardNumber: expect.stringMatching(/^[0-9A-Z]{10}$/) as unknown });
    expect((await call('POST', `/api/staff/customers/${id}/strikes`, { reason: 'Comportamento scorretto' })).statusCode).toBe(201);
    const settled = await call('POST', `/api/staff/customers/${id}/settle`);
    expect(settled.json()).toMatchObject({ totalCents: 1800, strikesCleared: 1 });
    expect((await call('GET', `/api/staff/customers/${id}/debt`)).json()).toMatchObject({ totalCents: 0 });
  });

  it('password temporanea per un cliente; la reception non può farla per un collega', async () => {
    const { t, call } = await setup();
    const id = await insertCustomer(t.ownerDb);
    expect((await call('POST', `/api/staff/customers/${id}/temporary-password`)).json<{ temporaryPassword: string }>().temporaryPassword).toHaveLength(16);
    const colleague = await insertStaff(t.ownerDb, 'reception');
    expect((await call('POST', `/api/staff/customers/${colleague.id}/temporary-password`)).statusCode).toBe(403);
  });
});
```

Esegui: `cd apps/backend && npx vitest run test/http/staff-customers.test.ts`
Atteso: FAIL (404 sulle rotte).

- [ ] **Step 3: Implementa query e rotte**

Aggiungi a `apps/backend/src/modules/customers/queries.ts` (con `sql` importato da `kysely`):
```ts
export interface CustomerSearchHit {
  customerId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  cardNumber: string | null;
  cardStatus: CardStatus | null;
  status: CustomerStatus;
}

const CARD_QUERY_RE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** Ricerca per numero tessera esatto, oppure per prefisso di cognome, nome o email (i caratteri jolly sono neutralizzati). */
export async function searchCustomers(db: Kysely<Database>, q: string): Promise<CustomerSearchHit[]> {
  const query = q.trim();
  const base = db
    .selectFrom('customers')
    .leftJoin('cards', (join) => join.onRef('cards.customer_id', '=', 'customers.user_id').on('cards.status', 'in', ['pending', 'active', 'blocked']))
    .select([
      'customers.user_id', 'customers.first_name', 'customers.last_name', 'customers.email', 'customers.status',
      'cards.number', 'cards.status as card_status',
    ])
    .where('customers.status', '!=', 'anonymized');
  const upper = query.toUpperCase();
  const rows = CARD_QUERY_RE.test(upper)
    ? await base.where('cards.number', '=', upper).limit(20).execute()
    : await (() => {
        const prefix = `${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        return base
          .where((eb) => eb.or([
            eb('customers.last_name', 'ilike', prefix),
            eb('customers.first_name', 'ilike', prefix),
            eb(sql<string>`customers.email::text`, 'ilike', prefix),
          ]))
          .orderBy('customers.last_name')
          .limit(20)
          .execute();
      })();
  return rows.map((r) => ({
    customerId: r.user_id, firstName: r.first_name, lastName: r.last_name, email: r.email,
    cardNumber: r.number, cardStatus: r.card_status, status: r.status,
  }));
}

export async function findCustomerByCardNumber(db: Kysely<Database>, number: string): Promise<{ customerId: string; cardStatus: CardStatus } | null> {
  const row = await db.selectFrom('cards').select(['customer_id', 'status']).where('number', '=', number.toUpperCase()).executeTakeFirst();
  return row ? { customerId: row.customer_id, cardStatus: row.status } : null;
}
```

`apps/backend/src/http/routes/staff-customers.ts`:
```ts
import {
  cardBlockRequestSchema, customerSearchQuerySchema, noteRequestSchema, staffCreateCustomerSchema, strikeRequestSchema,
} from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DomainError } from '../../domain/errors.js';
import { setTemporaryPassword } from '../../modules/accounts/service.js';
import { activateCard, blockCard, replaceCard, unblockCard } from '../../modules/cards/service.js';
import { findCustomerByCardNumber, getCustomerOverview, listCustomerBookings, searchCustomers } from '../../modules/customers/queries.js';
import { createCustomerInPresence } from '../../modules/customers/service.js';
import { getOpenDebt, settleAllDebts } from '../../modules/payments/service.js';
import { assignManualStrike } from '../../modules/strikes/service.js';
import { generateTemporaryPassword, hashPassword } from '../../security/password.js';
import { idParams, parse, requireActor } from '../validation.js';

const cardNumberParams = z.object({ number: z.string().regex(/^[0-9A-Za-z]{10}$/) }).strict();

export async function staffCustomerRoutes(app: FastifyInstance): Promise<void> {
  const access = { config: { access: 'staff' as const } };
  const { db, cipher } = app.deps;

  app.get('/api/staff/customers', access, async (request) => searchCustomers(db, parse(customerSearchQuerySchema, request.query).q));

  app.get('/api/staff/customers/:id', access, async (request) => {
    const { id } = parse(idParams, request.params);
    const now = app.deps.now();
    const overview = await getCustomerOverview(db, cipher, id);
    return {
      ...overview,
      upcomingBookings: await listCustomerBookings(db, id, now, 'upcoming'),
      pastBookings: await listCustomerBookings(db, id, now, 'past', 20),
    };
  });

  app.get('/api/staff/cards/by-number/:number', access, async (request) => {
    const { number } = parse(cardNumberParams, request.params);
    const found = await findCustomerByCardNumber(db, number);
    if (!found) throw new DomainError('NOT_FOUND');
    return found;
  });

  app.post('/api/staff/customers', access, async (request, reply) => {
    const profile = parse(staffCreateCustomerSchema, request.body);
    const temporaryPassword = generateTemporaryPassword();
    const result = await createCustomerInPresence(app.deps, requireActor(request), { ...profile, passwordHash: await hashPassword(temporaryPassword) });
    return reply.code(201).send({ customerId: result.customerId, cardNumber: result.cardNumber, temporaryPassword });
  });

  app.post('/api/staff/customers/:id/temporary-password', access, async (request) => {
    const { id } = parse(idParams, request.params);
    return { temporaryPassword: await setTemporaryPassword(app.deps, requireActor(request), id) };
  });

  app.post('/api/staff/cards/:id/activate', access, async (request, reply) => {
    await activateCard(app.deps, requireActor(request), parse(idParams, request.params).id);
    return reply.code(204).send();
  });

  app.post('/api/staff/cards/:id/block', access, async (request, reply) => {
    const body = parse(cardBlockRequestSchema, request.body);
    await blockCard(app.deps, requireActor(request), parse(idParams, request.params).id, { reason: body.reason, note: body.note ?? null });
    return reply.code(204).send();
  });

  app.post('/api/staff/cards/:id/unblock', access, async (request, reply) => {
    const body = parse(noteRequestSchema, request.body ?? {});
    await unblockCard(app.deps, requireActor(request), parse(idParams, request.params).id, body.note ?? null);
    return reply.code(204).send();
  });

  app.post('/api/staff/customers/:id/replace-card', access, async (request) =>
    replaceCard(app.deps, requireActor(request), parse(idParams, request.params).id));

  app.post('/api/staff/customers/:id/strikes', access, async (request, reply) => {
    const body = parse(strikeRequestSchema, request.body);
    const result = await assignManualStrike(app.deps, requireActor(request), { customerId: parse(idParams, request.params).id, reason: body.reason });
    return reply.code(201).send(result);
  });

  app.get('/api/staff/customers/:id/debt', access, async (request) => getOpenDebt(db, parse(idParams, request.params).id));

  app.post('/api/staff/customers/:id/settle', access, async (request) =>
    settleAllDebts(app.deps, requireActor(request), parse(idParams, request.params).id));
}
```
In `app.ts`: `import { staffCustomerRoutes } from './routes/staff-customers.js';` e `await app.register(staffCustomerRoutes);`.

> Note:
> - `GET /api/staff/customers?q=%25` (una sola `%`) dà 400, perché la query ha meno di 2 caratteri.
> - `%%` passa la validazione ma, neutralizzato, non trova nessuno.
> - `POST` senza corpo (`activate`, `replace-card`, `settle`): Fastify lascia `request.body` `undefined`, e queste rotte non lo leggono.

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `npm test && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/backend
git commit -m "feat(http): gestionale clienti e tessere (ricerca, QR, creazione in presenza, blocchi, strike, saldo)"
```

---

### Task 8: Gestionale: prenotazioni, pagamenti e chiusure

**Files:**
- Modify: `packages/shared/src/schemas/api.ts`
- Create: `apps/backend/src/modules/bookings/queries.ts`, `apps/backend/src/http/routes/staff-bookings.ts`
- Modify: `apps/backend/src/http/app.ts`
- Test: `apps/backend/src/modules/bookings/queries.test.ts`, `apps/backend/test/http/staff-bookings.test.ts`

**Interfaces:**
- Consumes:
  - piano 1: `createStandardBooking`, `createSpecialBooking`, `previewSeries`, `createSeries`, `cancelBooking`, `modifyBooking`, `registerPayment`, `createClosure`, `listRefundsDue`, `refundClosedBooking`
  - `bookingDto`
- Produces:
  - `@palle/shared`: `staffBookingRequestSchema`, `specialBookingRequestSchema`, `seriesRequestSchema`, `closureRequestSchema`, `agendaQuerySchema`
  - `bookings/queries.ts`:
    - `AgendaEntry`, `listAgenda(db, date): Promise<AgendaEntry[]>`
    - `UnpaidEntry`, `listUnpaid(db, now): Promise<UnpaidEntry[]>`
  - Rotte (access `staff`):
    - `GET /api/staff/agenda?date=`, `GET /api/staff/unpaid`
    - `POST /api/staff/bookings`, `POST /api/staff/bookings/special`
    - `POST /api/staff/series/preview`, `POST /api/staff/series`
    - `POST /api/staff/bookings/:id/cancel | modify | payments | refund`
    - `GET /api/staff/refunds`, `POST /api/staff/closures`

- [ ] **Step 1: Schemi condivisi**

Aggiungi a `packages/shared/src/schemas/api.ts`:
```ts
export const staffBookingRequestSchema = bookingRequestSchema.extend({ customerId: z.uuid() }).strict();
const ownerFields = { customerId: z.uuid().optional(), label: z.string().trim().min(1).max(120).optional() };
export const specialBookingRequestSchema = z.object({
  courtId: z.uuid(),
  startsAt: isoInstantSchema,
  slotCount: z.number().int().min(1).max(20),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  priceNote: z.string().trim().max(500).optional(),
  ...ownerFields,
}).strict();
export const seriesRequestSchema = z.object({
  courtId: z.uuid(),
  weekday: z.number().int().min(1).max(7),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  slotCount: z.number().int().min(1).max(20),
  dateFrom: isoDateSchema,
  dateTo: isoDateSchema,
  skipDates: z.array(isoDateSchema).max(60).optional(),
  ...ownerFields,
}).strict();
export const closureRequestSchema = z.object({
  courtId: z.uuid(), startsAt: isoInstantSchema, endsAt: isoInstantSchema, reason: z.string().trim().min(1).max(500),
}).strict();
export const agendaQuerySchema = z.object({ date: isoDateSchema }).strict();
```

- [ ] **Step 2: Scrivi i test (devono fallire)**

`apps/backend/src/modules/bookings/queries.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, rome } from '../../../test/helpers/fixtures.js';
import { listAgenda, listUnpaid } from './queries.js';

const db = useTestDatabase();

describe('query del gestionale', () => {
  it('agenda del giorno locale con nome cliente, tessera ed etichetta', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-03T08:00') });
    await insertBookingRow(t.ownerDb, { label: 'Evento scuola', courtName: 'Calcio', startsAt: rome('2026-11-03T22:00'), minutes: 60 });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-04T00:30'), minutes: 60, kind: 'special' });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-03T12:00'), state: 'cancelled', paymentState: 'none' });
    const agenda = await listAgenda(t.appDb, '2026-11-03');
    expect(agenda.map((a) => [a.courtName, a.label ?? a.customerName])).toEqual([
      ['Tennis 1', expect.stringMatching(/^Mario Rossi/) as unknown],
      ['Calcio', 'Evento scuola'],
    ]);
    expect(agenda[0]?.cardNumber).toMatch(/^[0-9A-Z]{10}$/);
  });

  it('non pagate: fasce finite ancora dovute, multe e cancellazioni tardive', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const ended = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-02T08:00') });
    const fine = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T08:00'), paymentState: 'unpaid_strike' });
    const late = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-02T11:00'), state: 'late_cancelled' });
    await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-02T15:00') });
    const unpaid = await listUnpaid(t.appDb, rome('2026-11-02T10:00'));
    expect(unpaid.map((u) => u.bookingId).sort()).toEqual([ended, fine, late].sort());
  });
});
```

`apps/backend/test/http/staff-bookings.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(reception), ...(payload ? { payload } : {}) });
  return { t, call, tennis1: await courtByName(t.ownerDb, 'Tennis 1'), calcio: await courtByName(t.ownerDb, 'Calcio') };
}

describe('gestionale: prenotazioni e cassa', () => {
  it('prenota per un cliente, incassa, cancella con rimborso; l\'agenda la mostra', async () => {
    const { t, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const created = await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    expect((await call('GET', '/api/staff/agenda?date=2026-11-03')).json<unknown[]>()).toHaveLength(1);
    const paid = await call('POST', `/api/staff/bookings/${id}/payments`, { note: 'contanti' });
    expect([paid.statusCode, paid.json<{ strikesCleared: number }>().strikesCleared]).toEqual([201, 0]);
    expect((await call('POST', `/api/staff/bookings/${id}/payments`, {})).json()).toEqual({ error: { code: 'PAYMENT_NOT_DUE' } });
    const cancelled = await call('POST', `/api/staff/bookings/${id}/cancel`);
    expect(cancelled.json()).toMatchObject({ kind: 'free', refundId: expect.any(String) as unknown });
  });

  it('speciale con etichetta, serie con anteprima dei conflitti, chiusura con rimborsi', async () => {
    const { call, tennis1, calcio } = await setup();
    const special = await call('POST', '/api/staff/bookings/special', { courtId: calcio.id, startsAt: '2026-11-07T07:00:00Z', slotCount: 10, label: 'Torneo scuola' });
    expect(special.json()).toMatchObject({ kind: 'special', priceCents: 60000, label: 'Torneo scuola' });
    expect((await call('POST', '/api/staff/bookings/special', { courtId: calcio.id, startsAt: '2026-11-08T07:00:00Z', slotCount: 1 })).statusCode).toBe(400);
    const series = { courtId: tennis1.id, weekday: 2, startTime: '18:00', slotCount: 1, dateFrom: '2026-11-03', dateTo: '2026-11-24', label: 'Corso' };
    await call('POST', '/api/staff/bookings/special', { courtId: tennis1.id, startsAt: '2026-11-10T17:00:00Z', slotCount: 1, label: 'Occupato' });
    const preview = await call('POST', '/api/staff/series/preview', series);
    expect(preview.json()).toMatchObject({ conflicts: [{ date: '2026-11-10', reason: 'SLOT_TAKEN' }] });
    expect((await call('POST', '/api/staff/series', series)).json()).toMatchObject({ error: { code: 'SERIES_CONFLICT' } });
    expect((await call('POST', '/api/staff/series', { ...series, skipDates: ['2026-11-10'] })).json<{ bookingIds: string[] }>().bookingIds).toHaveLength(3);
    const closure = await call('POST', '/api/staff/closures', { courtId: tennis1.id, startsAt: '2026-11-03T07:00:00Z', endsAt: '2026-11-03T22:00:00Z', reason: 'Rete rotta' });
    expect(closure.json<{ cancelledBookingIds: string[] }>().cancelledBookingIds).toHaveLength(1);
    expect((await call('GET', '/api/staff/refunds')).json()).toEqual([]);
  });

  it('modifica per conto del cliente e lista delle non pagate', async () => {
    const { t, call, tennis1 } = await setup();
    const customerId = await insertCustomer(t.ownerDb);
    const id = (await call('POST', '/api/staff/bookings', { customerId, courtId: tennis1.id, startsAt: '2026-11-03T17:00:00Z' })).json<{ id: string }>().id;
    const moved = await call('POST', `/api/staff/bookings/${id}/modify`, { courtId: tennis1.id, startsAt: '2026-11-04T17:00:00Z' });
    expect(moved.json()).toMatchObject({ state: 'active', customerId, startsAt: '2026-11-04T17:00:00.000Z' });
    expect((await call('GET', '/api/staff/unpaid')).json()).toEqual([]);
  });

  it('il cliente non usa il gestionale', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const customer = await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW);
    expect((await app.inject({ method: 'GET', url: '/api/staff/agenda?date=2026-11-03', headers: authHeaders(customer) })).statusCode).toBe(403);
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/modules/bookings/queries.test.ts test/http/staff-bookings.test.ts`
Atteso: FAIL (modulo `./queries.js` mancante, rotte 404).

- [ ] **Step 3: Implementa query e rotte**

`apps/backend/src/modules/bookings/queries.ts`:
```ts
import { TIME_ZONE } from '@palle/shared';
import type { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import type { BookingKind, BookingState, Database, PaymentState } from '../../db/database.js';
import { DomainError } from '../../domain/errors.js';

export interface AgendaEntry {
  bookingId: string;
  courtId: string;
  courtName: string;
  kind: BookingKind;
  startsAt: string;
  endsAt: string;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  customerId: string | null;
  customerName: string | null;
  cardNumber: string | null;
  label: string | null;
}

export interface UnpaidEntry {
  bookingId: string;
  courtName: string;
  startsAt: string;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  customerId: string | null;
  customerName: string | null;
  label: string | null;
}

function baseQuery(db: Kysely<Database>) {
  return db
    .selectFrom('bookings')
    .innerJoin('courts', 'courts.id', 'bookings.court_id')
    .leftJoin('customers', 'customers.user_id', 'bookings.customer_id')
    .leftJoin('cards', (join) => join.onRef('cards.customer_id', '=', 'bookings.customer_id').on('cards.status', 'in', ['pending', 'active', 'blocked']))
    .select([
      'bookings.id', 'bookings.court_id', 'courts.name as court_name', 'bookings.kind', 'bookings.starts_at', 'bookings.ends_at',
      'bookings.state', 'bookings.payment_state', 'bookings.price_cents', 'bookings.customer_id', 'bookings.label',
      'customers.first_name', 'customers.last_name', 'cards.number as card_number',
    ]);
}

const fullName = (first: string | null, last: string | null) => (first !== null && last !== null ? `${first} ${last}` : null);

/** Agenda di un giorno locale di Roma: prenotazioni attive e cancellazioni tardive (ancora da incassare). */
export async function listAgenda(db: Kysely<Database>, date: string): Promise<AgendaEntry[]> {
  const day = DateTime.fromISO(date, { zone: TIME_ZONE });
  if (!day.isValid) throw new DomainError('INVALID_INPUT', 'Data non valida');
  const rows = await baseQuery(db)
    .where('bookings.starts_at', '>=', day.startOf('day').toJSDate())
    .where('bookings.starts_at', '<', day.plus({ days: 1 }).startOf('day').toJSDate())
    .where('bookings.state', 'in', ['active', 'late_cancelled'])
    .orderBy('bookings.starts_at')
    .orderBy('courts.sort_order')
    .execute();
  return rows.map((r) => ({
    bookingId: r.id, courtId: r.court_id, courtName: r.court_name, kind: r.kind,
    startsAt: r.starts_at.toISOString(), endsAt: r.ends_at.toISOString(), state: r.state, paymentState: r.payment_state,
    priceCents: r.price_cents, customerId: r.customer_id, customerName: fullName(r.first_name, r.last_name),
    cardNumber: r.card_number, label: r.label,
  }));
}

/** Prenotazioni da incassare: fasce finite ancora dovute, multe, cancellazioni tardive non pagate. */
export async function listUnpaid(db: Kysely<Database>, now: Date): Promise<UnpaidEntry[]> {
  const rows = await baseQuery(db)
    .where((eb) => eb.or([
      eb('bookings.payment_state', '=', 'unpaid_strike'),
      eb.and([eb('bookings.state', '=', 'late_cancelled'), eb('bookings.payment_state', '=', 'due')]),
      eb.and([eb('bookings.state', '=', 'active'), eb('bookings.payment_state', '=', 'due'), eb('bookings.ends_at', '<=', now)]),
    ]))
    .orderBy('bookings.starts_at')
    .limit(500)
    .execute();
  return rows.map((r) => ({
    bookingId: r.id, courtName: r.court_name, startsAt: r.starts_at.toISOString(), state: r.state, paymentState: r.payment_state,
    priceCents: r.price_cents, customerId: r.customer_id, customerName: fullName(r.first_name, r.last_name), label: r.label,
  }));
}
```

`apps/backend/src/http/routes/staff-bookings.ts`:
```ts
import {
  agendaQuerySchema, bookingRequestSchema, closureRequestSchema, noteRequestSchema, seriesRequestSchema,
  specialBookingRequestSchema, staffBookingRequestSchema,
} from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { cancelBooking } from '../../modules/bookings/cancel.js';
import { modifyBooking } from '../../modules/bookings/modify.js';
import { listAgenda, listUnpaid } from '../../modules/bookings/queries.js';
import { createSeries, previewSeries } from '../../modules/bookings/series.js';
import { createSpecialBooking } from '../../modules/bookings/special.js';
import { createStandardBooking } from '../../modules/bookings/standard.js';
import { createClosure, listRefundsDue, refundClosedBooking } from '../../modules/closures/service.js';
import { registerPayment } from '../../modules/payments/service.js';
import { bookingDto } from '../dto.js';
import { idParams, parse, requireActor } from '../validation.js';

export async function staffBookingRoutes(app: FastifyInstance): Promise<void> {
  const access = { config: { access: 'staff' as const } };
  const { db } = app.deps;

  app.get('/api/staff/agenda', access, async (request) => listAgenda(db, parse(agendaQuerySchema, request.query).date));
  app.get('/api/staff/unpaid', access, async () => listUnpaid(db, app.deps.now()));

  app.post('/api/staff/bookings', access, async (request, reply) => {
    const body = parse(staffBookingRequestSchema, request.body);
    return reply.code(201).send(bookingDto(await createStandardBooking(app.deps, requireActor(request), body)));
  });

  app.post('/api/staff/bookings/special', access, async (request, reply) => {
    const body = parse(specialBookingRequestSchema, request.body);
    return reply.code(201).send(bookingDto(await createSpecialBooking(app.deps, requireActor(request), body)));
  });

  app.post('/api/staff/series/preview', access, async (request) => {
    const result = await previewSeries(app.deps, requireActor(request), parse(seriesRequestSchema, request.body));
    return {
      occurrences: result.occurrences.map((o) => ({ date: o.date, startsAt: o.startsAt.toISOString(), endsAt: o.endsAt.toISOString() })),
      conflicts: result.conflicts,
    };
  });

  app.post('/api/staff/series', access, async (request, reply) =>
    reply.code(201).send(await createSeries(app.deps, requireActor(request), parse(seriesRequestSchema, request.body))));

  app.post('/api/staff/bookings/:id/cancel', access, async (request) => {
    const result = await cancelBooking(app.deps, requireActor(request), parse(idParams, request.params).id);
    return { booking: bookingDto(result.booking), kind: result.kind, refundId: result.refundId };
  });

  app.post('/api/staff/bookings/:id/modify', access, async (request) => {
    const body = parse(bookingRequestSchema, request.body);
    return bookingDto(await modifyBooking(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, ...body }));
  });

  app.post('/api/staff/bookings/:id/payments', access, async (request, reply) => {
    const body = parse(noteRequestSchema, request.body ?? {});
    const result = await registerPayment(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, note: body.note ?? null });
    return reply.code(201).send(result);
  });

  app.get('/api/staff/refunds', access, async () =>
    (await listRefundsDue(db)).map((r) => ({ ...r, startsAt: r.startsAt.toISOString() })));

  app.post('/api/staff/bookings/:id/refund', access, async (request, reply) => {
    const body = parse(noteRequestSchema, request.body ?? {});
    const refundId = await refundClosedBooking(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, note: body.note ?? null });
    return reply.code(201).send({ refundId });
  });

  app.post('/api/staff/closures', access, async (request, reply) =>
    reply.code(201).send(await createClosure(app.deps, requireActor(request), parse(closureRequestSchema, request.body))));
}
```
In `app.ts`: `import { staffBookingRoutes } from './routes/staff-bookings.js';` e `await app.register(staffBookingRoutes);`.

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `npm test && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/backend
git commit -m "feat(http): gestionale prenotazioni, serie, cassa, rimborsi e chiusure"
```

---

### Task 9: Gestionale admin

**Files:**
- Modify: `packages/shared/src/schemas/api.ts`
- Create: `apps/backend/src/http/routes/admin.ts`
- Modify: `apps/backend/src/http/app.ts`
- Test: `apps/backend/test/http/admin.test.ts`

**Interfaces:**
- Consumes:
  - piano 1: `voidPayment`, `removeStrike`, `waiveBookingDebt`, `setCourtPrice`, `updateSettings`
  - Task 2: `createStaffAccount`, `setStaffAccountStatus`, `listStaffAccounts`, `setTemporaryPassword`
  - Task 6: `updateCustomerProfile`
- Produces:
  - `@palle/shared`: `reasonRequestSchema`, `requiredNoteRequestSchema`, `priceRequestSchema`, `settingsPatchRequestSchema`, `staffAccountRequestSchema`
  - Rotte (access `admin`):
    - `POST /api/admin/payments/:id/void`, `POST /api/admin/strikes/:id/remove`, `POST /api/admin/bookings/:id/waive`
    - `PUT /api/admin/courts/:id/price`, `PATCH /api/admin/settings`
    - `GET|POST /api/admin/staff`, `POST /api/admin/staff/:id/disable | enable | temporary-password`
    - `PATCH /api/admin/customers/:id`

- [ ] **Step 1: Schemi condivisi**

Aggiungi a `packages/shared/src/schemas/api.ts`:
```ts
export const reasonRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const requiredNoteRequestSchema = z.object({ note: z.string().trim().min(1).max(500) }).strict();
export const priceRequestSchema = z.object({ priceCents: z.number().int().min(0).max(1_000_000) }).strict();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const settingsPatchRequestSchema = z.object({
  hours: z.object({ open: hhmm, close: hhmm }).strict().optional(),
  rules: z.object({
    cancellationWindowMinutes: z.number().int().optional(),
    bookingHorizonDays: z.number().int().optional(),
    maxActiveBookings: z.number().int().optional(),
    strikeBlockThreshold: z.number().int().optional(),
  }).strict().optional(),
}).strict();
export const staffAccountRequestSchema = z.object({ login: z.string().trim().min(3).max(32) }).strict();
```

- [ ] **Step 2: Scrivi il test (deve fallire)**

`apps/backend/test/http/admin.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../helpers/db.js';
import { courtByName, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, rome } from '../helpers/fixtures.js';
import { authHeaders, loginAs, makeApp, sessionFor } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  const { app } = await makeApp(t.appDb, NOW);
  const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
  const reception = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW);
  const as = (s: typeof admin) => (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers: authHeaders(s), ...(payload ? { payload } : {}) });
  return { t, app, adminCall: as(admin), receptionCall: as(reception) };
}

describe('gestionale admin', () => {
  it('account reception: crea, primo accesso con password temporanea, disattiva (sessione revocata)', async () => {
    const { app, adminCall, receptionCall } = await setup();
    expect((await receptionCall('POST', '/api/admin/staff', { login: 'marco.b' })).statusCode).toBe(403);
    const created = await adminCall('POST', '/api/admin/staff', { login: 'marco.b' });
    expect(created.statusCode).toBe(201);
    const { userId, temporaryPassword } = created.json<{ userId: string; temporaryPassword: string }>();
    const marco = await loginAs(app, 'marco.b', temporaryPassword);
    expect((await adminCall('GET', '/api/admin/staff')).json<Array<{ login: string }>>().map((s) => s.login)).toContain('marco.b');
    expect((await adminCall('POST', `/api/admin/staff/${userId}/disable`)).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: authHeaders(marco) })).statusCode).toBe(401);
    expect((await adminCall('POST', '/api/admin/staff', { login: 'marco.b' })).json()).toEqual({ error: { code: 'LOGIN_TAKEN' } });
  });

  it('condoni e annullo pagamento con motivazione obbligatoria', async () => {
    const { t, adminCall, receptionCall } = await setup();
    const id = await insertCustomer(t.ownerDb);
    const fine = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-01T18:00'), paymentState: 'unpaid_strike' });
    await insertStrikeRow(t.ownerDb, id, { bookingId: fine });
    const manual = await insertStrikeRow(t.ownerDb, id);
    expect((await adminCall('POST', `/api/admin/strikes/${manual}/remove`, {})).statusCode).toBe(400);
    expect((await receptionCall('POST', `/api/admin/strikes/${manual}/remove`, { note: 'x' })).statusCode).toBe(403);
    expect((await adminCall('POST', `/api/admin/strikes/${manual}/remove`, { note: 'Contestazione accolta' })).statusCode).toBe(204);
    expect((await adminCall('POST', `/api/admin/bookings/${fine}/waive`, { note: 'Errore di registrazione' })).json()).toEqual({ strikesCleared: 1 });
    const future = await insertBookingRow(t.ownerDb, { customerId: id, startsAt: rome('2026-11-05T18:00') });
    const paymentId = (await receptionCall('POST', `/api/staff/bookings/${future}/payments`, {})).json<{ paymentId: string }>().paymentId;
    expect((await adminCall('POST', `/api/admin/payments/${paymentId}/void`, { reason: 'Prenotazione sbagliata' })).statusCode).toBe(204);
  });

  it('prezzi, impostazioni e modifica dell\'anagrafica di un cliente', async () => {
    const { t, adminCall, receptionCall } = await setup();
    const bocce = await courtByName(t.ownerDb, 'Bocce');
    expect((await receptionCall('PUT', `/api/admin/courts/${bocce.id}/price`, { priceCents: 1200 })).statusCode).toBe(403);
    expect((await adminCall('PUT', `/api/admin/courts/${bocce.id}/price`, { priceCents: 1200 })).statusCode).toBe(204);
    const settings = await adminCall('PATCH', '/api/admin/settings', { rules: { maxActiveBookings: 4 } });
    expect(settings.json()).toMatchObject({ settings: { rules: { maxActiveBookings: 4 } }, bookingsOutsideHours: [] });
    expect((await adminCall('PATCH', '/api/admin/settings', { hours: { open: '22:00', close: '09:00' } })).json()).toEqual({ error: { code: 'INVALID_INPUT' } });
    const id = await insertCustomer(t.ownerDb);
    expect((await adminCall('PATCH', `/api/admin/customers/${id}`, { lastName: 'Verdi' })).statusCode).toBe(204);
    expect((await receptionCall('PATCH', `/api/admin/customers/${id}`, { lastName: 'Neri' })).statusCode).toBe(403);
  });
});
```

Esegui: `cd apps/backend && npx vitest run test/http/admin.test.ts`
Atteso: FAIL (rotte 404).

- [ ] **Step 3: Implementa le rotte**

`apps/backend/src/http/routes/admin.ts`:
```ts
import {
  priceRequestSchema, profilePatchRequestSchema, reasonRequestSchema, requiredNoteRequestSchema, settingsPatchRequestSchema,
  staffAccountRequestSchema,
} from '@palle/shared';
import type { FastifyInstance } from 'fastify';
import { createStaffAccount, listStaffAccounts, setStaffAccountStatus, setTemporaryPassword } from '../../modules/accounts/service.js';
import { setCourtPrice } from '../../modules/courts/pricing.js';
import { updateSettings } from '../../modules/courts/settings.js';
import { updateCustomerProfile } from '../../modules/customers/service.js';
import { voidPayment } from '../../modules/payments/service.js';
import { removeStrike, waiveBookingDebt } from '../../modules/strikes/service.js';
import { idParams, parse, requireActor } from '../validation.js';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const access = { config: { access: 'admin' as const } };

  app.post('/api/admin/payments/:id/void', access, async (request, reply) => {
    const { reason } = parse(reasonRequestSchema, request.body);
    await voidPayment(app.deps, requireActor(request), { paymentId: parse(idParams, request.params).id, reason });
    return reply.code(204).send();
  });

  app.post('/api/admin/strikes/:id/remove', access, async (request, reply) => {
    const { note } = parse(requiredNoteRequestSchema, request.body);
    await removeStrike(app.deps, requireActor(request), { strikeId: parse(idParams, request.params).id, note });
    return reply.code(204).send();
  });

  app.post('/api/admin/bookings/:id/waive', access, async (request) => {
    const { note } = parse(requiredNoteRequestSchema, request.body);
    return waiveBookingDebt(app.deps, requireActor(request), { bookingId: parse(idParams, request.params).id, note });
  });

  app.put('/api/admin/courts/:id/price', access, async (request, reply) => {
    const { priceCents } = parse(priceRequestSchema, request.body);
    await setCourtPrice(app.deps, requireActor(request), parse(idParams, request.params).id, priceCents);
    return reply.code(204).send();
  });

  app.patch('/api/admin/settings', access, async (request) =>
    updateSettings(app.deps, requireActor(request), parse(settingsPatchRequestSchema, request.body)));

  app.get('/api/admin/staff', access, async () => listStaffAccounts(app.deps.db));

  app.post('/api/admin/staff', access, async (request, reply) =>
    reply.code(201).send(await createStaffAccount(app.deps, requireActor(request), parse(staffAccountRequestSchema, request.body))));

  for (const [action, status] of [['disable', 'disabled'], ['enable', 'active']] as const) {
    app.post(`/api/admin/staff/:id/${action}`, access, async (request, reply) => {
      await setStaffAccountStatus(app.deps, requireActor(request), parse(idParams, request.params).id, status);
      return reply.code(204).send();
    });
  }

  app.post('/api/admin/staff/:id/temporary-password', access, async (request) =>
    ({ temporaryPassword: await setTemporaryPassword(app.deps, requireActor(request), parse(idParams, request.params).id) }));

  app.patch('/api/admin/customers/:id', access, async (request, reply) => {
    await updateCustomerProfile(app.deps, requireActor(request), parse(idParams, request.params).id, parse(profilePatchRequestSchema, request.body));
    return reply.code(204).send();
  });
}
```
In `app.ts`: `import { adminRoutes } from './routes/admin.js';` e `await app.register(adminRoutes);`.

- [ ] **Step 4: Esegui i test per verificare che passino**

Esegui: `npm test && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/backend
git commit -m "feat(http): gestionale admin (condoni, annulli, prezzi, impostazioni, account reception)"
```

---
### Task 10: Matrice dei permessi e log senza segreti

**Files:**
- Test: `apps/backend/test/http/permissions.test.ts`, `apps/backend/test/http/logging.test.ts`

**Interfaces:**
- Consumes: `app.routeTable` (Task 3), tutte le rotte dei Task 3–9, `makeApp`, `sessionFor`, `authHeaders`, `loginAs`, `setPassword`.
- Produces: nessuna nuova firma. Questo task non aggiunge codice di produzione: se un test fallisce si corregge la route o il servizio colpevole, mai il test.

- [ ] **Step 1: Scrivi i test**

`apps/backend/test/http/permissions.test.ts`:
```ts
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Access } from '../../src/http/types.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertCustomer, insertStaff, rome } from '../helpers/fixtures.js';
import { authHeaders, makeApp, sessionFor, type TestSession } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

const PUBLIC_URLS = new Set(['/api/health', '/api/ready', '/api/auth/register', '/api/auth/login']);

/** Il prefisso dell'URL determina il livello di accesso atteso: una route "staff" dichiarata pubblica è un errore. */
function expectedAccess(url: string): Access {
  if (PUBLIC_URLS.has(url) || url.startsWith('/api/public/')) return 'public';
  if (url.startsWith('/api/auth/')) return 'authenticated';
  if (url.startsWith('/api/me/')) return 'customer';
  if (url.startsWith('/api/staff/')) return 'staff';
  if (url.startsWith('/api/admin/')) return 'admin';
  throw new Error(`Prefisso sconosciuto: ${url}`);
}

const concreteUrl = (url: string) => url.replace(':id', randomUUID()).replace(':number', 'ZZZZZZZZZZ');

describe('matrice dei permessi', () => {
  it('ogni route dichiara l\'accesso coerente con il suo prefisso', async () => {
    const { app } = await makeApp(db().appDb, NOW);
    const routes = app.routeTable.filter((r) => r.method !== 'HEAD');
    expect(routes.length).toBeGreaterThan(40);
    for (const r of routes) expect(r.access, `${r.method} ${r.url}`).toBe(expectedAccess(r.url));
  });

  it('anonimo, cliente, reception e admin: solo i livelli consentiti superano il controllo di accesso', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const sessions: Record<'customer' | 'reception' | 'admin', TestSession> = {
      customer: await sessionFor(t.appDb, { id: await insertCustomer(t.ownerDb), role: 'customer' }, NOW),
      reception: await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'reception'), NOW),
      admin: await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW),
    };
    const allowed: Record<Access, ReadonlyArray<keyof typeof sessions | 'anonymous'>> = {
      public: ['anonymous', 'customer', 'reception', 'admin'],
      authenticated: ['customer', 'reception', 'admin'],
      customer: ['customer'],
      staff: ['reception', 'admin'],
      admin: ['admin'],
    };
    const failures: string[] = [];
    for (const route of app.routeTable.filter((r) => r.method !== 'HEAD' && !r.url.includes('logout') && !r.url.includes('/auth/login'))) {
      for (const who of ['anonymous', 'customer', 'reception', 'admin'] as const) {
        const res = await app.inject({
          method: route.method as 'GET',
          url: concreteUrl(route.url),
          headers: authHeaders(who === 'anonymous' ? undefined : sessions[who]),
          ...(route.method === 'GET' ? {} : { payload: {} }),
        });
        const blocked = res.statusCode === 401 || (res.statusCode === 403 && res.json<{ error: { code: string } }>().error.code === 'FORBIDDEN');
        if (blocked === allowed[route.access].includes(who)) failures.push(`${who} ${route.method} ${route.url} → ${res.statusCode}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('nessuna route risponde 500 a input vuoto o ID casuali', async () => {
    const t = db();
    const { app } = await makeApp(t.appDb, NOW);
    const admin = await sessionFor(t.appDb, await insertStaff(t.ownerDb, 'admin'), NOW);
    const errors: string[] = [];
    for (const route of app.routeTable.filter((r) => r.method !== 'HEAD' && r.access !== 'customer' && !r.url.includes('logout') && !r.url.includes('/auth/login'))) {
      const res = await app.inject({ method: route.method as 'GET', url: concreteUrl(route.url), headers: authHeaders(admin), ...(route.method === 'GET' ? {} : { payload: {} }) });
      if (res.statusCode >= 500) errors.push(`${route.method} ${route.url} → ${res.statusCode} ${res.body}`);
    }
    expect(errors).toEqual([]);
  });
});
```

`apps/backend/test/http/logging.test.ts`:
```ts
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/http/app.js';
import { useTestDatabase } from '../helpers/db.js';
import { insertCustomer, rome, testCipher } from '../helpers/fixtures.js';
import { APP_ORIGIN, setPassword } from '../helpers/http.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

describe('log', () => {
  it('non contengono password, cookie di sessione né token CSRF', async () => {
    const t = db();
    const lines: string[] = [];
    const logStream = new Writable({ write(chunk: Buffer, _enc, cb) { lines.push(chunk.toString()); cb(); } });
    const app = await buildApp({
      db: t.appDb, cipher: testCipher, now: () => NOW,
      config: { appOrigin: APP_ORIGIN, cookieSecure: true, trustProxy: false, logLevel: 'info', logStream },
    });
    await app.ready();
    const login = await setPassword(t.ownerDb, await insertCustomer(t.ownerDb), 'Tennis sul lago 7');
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: APP_ORIGIN }, payload: { login, password: 'Tennis sul lago 7' } });
    const token = String(res.headers['set-cookie']).split(';')[0]?.split('=')[1] ?? '';
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: `__Host-pg_session=${token}`, 'x-csrf-token': 'qualcosa' } });
    await app.close();
    const all = lines.join('\n');
    expect(all.length).toBeGreaterThan(0);
    for (const secret of ['Tennis sul lago 7', token, res.json<{ csrfToken: string }>().csrfToken]) expect(all).not.toContain(secret);
  });
});
```

> Note sulla matrice:
> - `/api/auth/logout` e `/api/auth/login` sono esclusi dal secondo test perché ne modificano le sessioni; la loro coerenza è coperta dal primo test e dal Task 4.
> - Una richiesta conta come «bloccata dalla guardia» se risponde 401, oppure 403 con codice `FORBIDDEN`. Con ID casuali i servizi rispondono 404 o 400, quindi un 403 `FORBIDDEN` arrivato a un utente autorizzato è un difetto reale da indagare.

- [ ] **Step 2: Esegui i test**

Esegui: `cd apps/backend && npx vitest run test/http/permissions.test.ts test/http/logging.test.ts`
Atteso: PASS. Se un caso fallisce:
- route con accesso sbagliato → si corregge la `config.access` della route;
- risposta 500 → si aggiunge la validazione mancante nella route (schema Zod), mai un `try/catch` che nasconde l'errore.

Poi: `npm test && npm run typecheck && npm run lint`.

- [ ] **Step 3: Commit**

```bash
git add apps/backend/test
git commit -m "test(http): matrice dei permessi su tutte le route e log senza segreti"
```

---

### Task 11: Avvio del server e configurazione

**Files:**
- Modify: `apps/backend/src/config/env.ts` (`parseServerEnv`)
- Create: `apps/backend/src/server.ts`
- Modify: `apps/backend/package.json` (script `dev`, `start`)
- Modify: `.env.example` (sezione API)
- Test: `apps/backend/src/config/env.test.ts`

**Interfaces:**
- Consumes: `buildApp` (Task 3), `createDb`, `createFieldCipher`, `parseKeyRing`, `loadRootDotEnv`.
- Produces:
  - `ServerEnv { DATABASE_URL; ENCRYPTION_KEYS; ENCRYPTION_ACTIVE_KEY_ID; APP_ORIGIN; COOKIE_SECURE: boolean; TRUST_PROXY: boolean; HOST; PORT: number; LOG_LEVEL }`
  - `parseServerEnv(env?): ServerEnv`
  - script npm `dev` (watch) e `start` del backend

- [ ] **Step 1: Scrivi il test (deve fallire)**

`apps/backend/src/config/env.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { parseServerEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://palle_app:pw@127.0.0.1:5432/palle_girate',
  ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENCRYPTION_ACTIVE_KEY_ID: '1',
  APP_ORIGIN: 'http://localhost:3000',
};

describe('parseServerEnv', () => {
  it('valori di default sicuri', () => {
    expect(parseServerEnv(base)).toMatchObject({ COOKIE_SECURE: true, TRUST_PROXY: false, HOST: '127.0.0.1', PORT: 3000, LOG_LEVEL: 'info' });
  });

  it('valori espliciti e conversioni', () => {
    expect(parseServerEnv({ ...base, COOKIE_SECURE: 'false', TRUST_PROXY: 'true', PORT: '8081', HOST: '0.0.0.0' }))
      .toMatchObject({ COOKIE_SECURE: false, TRUST_PROXY: true, PORT: 8081, HOST: '0.0.0.0' });
  });

  it('rifiuta configurazioni pericolose o errate', () => {
    for (const patch of [
      { DATABASE_URL: 'mysql://x' }, { APP_ORIGIN: 'http://localhost:3000/' }, { APP_ORIGIN: 'non-un-url' },
      { PORT: '70000' }, { COOKIE_SECURE: 'si' }, { ENCRYPTION_KEYS: '' },
    ]) {
      expect(() => parseServerEnv({ ...base, ...patch }), JSON.stringify(patch)).toThrow();
    }
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/config`
Atteso: FAIL, `parseServerEnv` non esportata.

- [ ] **Step 2: Implementa**

Aggiungi a `apps/backend/src/config/env.ts`:
```ts
const flag = (fallback: 'true' | 'false') => z.enum(['true', 'false']).default(fallback).transform((v) => v === 'true');

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'Deve essere un URL postgres://'),
  ENCRYPTION_KEYS: z.string().min(1),
  ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1),
  APP_ORIGIN: z.url().refine((u) => !u.endsWith('/'), 'APP_ORIGIN senza barra finale, es. https://prenota.example.it'),
  COOKIE_SECURE: flag('true'),
  TRUST_PROXY: flag('false'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  return serverEnvSchema.parse(env);
}
```

`apps/backend/src/server.ts`:
```ts
import { loadRootDotEnv, parseServerEnv } from './config/env.js';
import { createDb } from './db/connection.js';
import { buildApp } from './http/app.js';
import { createFieldCipher, parseKeyRing } from './security/field-cipher.js';

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 20 });
const cipher = createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID);
// Radice di composizione: l'unico punto in cui il server usa l'orologio di sistema.
const app = await buildApp({
  db,
  cipher,
  now: () => new Date(),
  config: { appOrigin: env.APP_ORIGIN, cookieSecure: env.COOKIE_SECURE, trustProxy: env.TRUST_PROXY, logLevel: env.LOG_LEVEL },
});

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'Arresto del server');
  await app.close();
  await db.destroy();
}
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: env.HOST, port: env.PORT });
```

In `apps/backend/package.json` aggiungi a `scripts`:
```json
"dev": "tsx watch src/server.ts",
"start": "tsx src/server.ts",
```

In `.env.example` aggiungi in fondo:
```dotenv

# --- API (backend) ---
# Connessione dell'applicazione con il ruolo a privilegi minimi palle_app (password = APP_DB_PASSWORD).
DATABASE_URL=postgres://palle_app:sostituisci-con-altra-password-lunga@127.0.0.1:5432/palle_girate
# Indirizzo da cui il browser usa l'app (senza barra finale). In produzione: https://<dominio>.
APP_ORIGIN=http://localhost:3000
# true = cookie solo su HTTPS (i browser lo accettano anche su http://localhost). Metti false solo in LAN senza HTTPS.
COOKIE_SECURE=true
# true solo dietro un proxy fidato (nginx/Caddy), per leggere l'IP reale nel rate limit.
TRUST_PROXY=false
HOST=127.0.0.1
PORT=3000
LOG_LEVEL=info
```
Aggiungi le stesse righe al `.env` locale (che esiste già e non va committato). Nel `.env`, `DATABASE_URL` deve usare la **vera** `APP_DB_PASSWORD` già presente. Non stampare mai i valori nel report.

- [ ] **Step 3: Esegui i test e una prova reale**

Esegui: `npm test && npm run typecheck && npm run lint`
Atteso: PASS e nessun errore.

Prova manuale (DB di sviluppo acceso e migrato con `npm run db:migrate -w @palle/backend`):
```bash
npm run start -w @palle/backend &
sleep 3
curl -s http://127.0.0.1:3000/api/health
curl -s "http://127.0.0.1:3000/api/public/availability" | head -c 300
curl -s -c /tmp/pg.jar -H "origin: http://localhost:3000" -H "content-type: application/json" \
  -d '{"login":"nessuno","password":"x"}' http://127.0.0.1:3000/api/auth/login
kill %1
```
Atteso:
- `{"status":"ok"}`;
- un JSON con `courts` (5 campi);
- `{"error":{"code":"INVALID_CREDENTIALS"}}`.

Riporta l'output nel report.

- [ ] **Step 4: Commit**

```bash
git add apps/backend .env.example
git commit -m "feat(server): avvio del backend con configurazione validata e arresto pulito"
```

---

### Task 12: Comandi CLI (admin, reset di emergenza, rotazione chiavi) e documentazione

**Files:**
- Modify: `apps/backend/src/domain/outbox.ts` (template `staffAdminEmergencyReset`)
- Create: `apps/backend/src/cli/io.ts`, `apps/backend/src/cli/admin-create.ts`, `apps/backend/src/cli/admin-emergency-reset.ts`, `apps/backend/src/cli/keys-rotate.ts`, `apps/backend/src/cli/run.ts`
- Modify: `apps/backend/package.json` (script CLI), `README.md`
- Test: `apps/backend/src/cli/cli.test.ts`

**Interfaces:**
- Consumes:
  - Task 2: `STAFF_LOGIN_RE`, `generateTemporaryPassword`, `hashPassword`, `revokeAllSessions`, `authenticate`
  - Task 11: `parseServerEnv`
  - piano 1: `writeAudit`, `enqueueNotification`, `TEMPLATES`, `PHONE_CONTEXT`
- Produces:
  - `CliIo { interactive: boolean; ask(question): Promise<string>; print(message): void }`, `createConsoleIo(): CliIo & { close(): void }`
  - `createAdminAccount(db, io, now): Promise<number>`
  - `runEmergencyReset(db, io, now): Promise<number>`
  - `rotateEncryptedFields(db, cipher, now): Promise<number>`
  - script npm: `admin:create`, `admin:emergency-reset`, `keys:rotate`

- [ ] **Step 1: Scrivi il test (deve fallire)**

`apps/backend/src/cli/cli.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { insertCustomer, insertStaff, rome, testCipher } from '../../test/helpers/fixtures.js';
import { authenticate } from '../modules/accounts/service.js';
import { PHONE_CONTEXT } from '../modules/customers/service.js';
import { createFieldCipher, parseKeyRing } from '../security/field-cipher.js';
import { createSession, resolveSession } from '../security/sessions.js';
import { createAdminAccount } from './admin-create.js';
import { runEmergencyReset } from './admin-emergency-reset.js';
import type { CliIo } from './io.js';
import { rotateEncryptedFields } from './keys-rotate.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function fakeIo(answers: string[], interactive = true): { io: CliIo; output: string[] } {
  const output: string[] = [];
  return {
    output,
    io: {
      interactive,
      ask: async (question) => {
        output.push(question);
        return answers.shift() ?? '';
      },
      print: (message) => output.push(message),
    },
  };
}

const passwordIn = (output: string[]) => /: ([A-Za-z0-9]{16})$/.exec(output.find((l) => l.includes('mostrata una sola volta')) ?? '')?.[1] ?? '';

describe('admin:create', () => {
  it('crea l\'unico admin con password temporanea; una seconda volta si rifiuta', async () => {
    const { appDb } = db();
    const first = fakeIo(['direzione']);
    expect(await createAdminAccount(appDb, first.io, NOW)).toBe(0);
    expect(await authenticate(appDb, 'direzione', passwordIn(first.output))).toMatchObject({ role: 'admin', mustChangePassword: true });
    const second = fakeIo(['altro']);
    expect(await createAdminAccount(appDb, second.io, NOW)).toBe(1);
    expect(second.output.join('\n')).toContain('Esiste già un amministratore');
  });

  it('nome utente non valido', async () => {
    expect(await createAdminAccount(db().appDb, fakeIo(['Nome Con Spazi']).io, NOW)).toBe(1);
  });
});

describe('admin:emergency-reset (D13)', () => {
  it('senza terminale interattivo non fa nulla', async () => {
    const t = db();
    await insertStaff(t.ownerDb, 'admin');
    expect(await runEmergencyReset(t.appDb, fakeIo(['si', 'si', 'Procedi'], false).io, NOW)).toBe(1);
  });

  it('qualsiasi risposta diversa dalle tre conferme annulla', async () => {
    const t = db();
    await insertStaff(t.ownerDb, 'admin');
    for (const answers of [['no'], ['si', 'no'], ['si', 'si', 'procedi'], ['si', 'si', 'Procedi!']]) {
      const run = fakeIo(answers);
      expect(await runEmergencyReset(t.appDb, run.io, NOW), JSON.stringify(answers)).toBe(1);
      expect(run.output.join('\n')).toContain('Operazione annullata');
    }
  });

  it('con le tre conferme: password temporanea, sessioni revocate, storico e avviso allo staff', async () => {
    const t = db();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const login = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow()).login;
    const session = await createSession(t.appDb, admin, NOW);
    const run = fakeIo(['si', 'si', 'Procedi']);
    expect(await runEmergencyReset(t.appDb, run.io, NOW)).toBe(0);
    expect(run.output).toContain('Sei sicuro? Non potrai rientrare! (si/no): ');
    expect(await authenticate(t.appDb, login, passwordIn(run.output))).toMatchObject({ role: 'admin', mustChangePassword: true });
    expect(await resolveSession(t.appDb, session.token, NOW)).toBeNull();
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'actor_type']).where('action', '=', 'admin.emergency_reset').execute();
    expect(audit).toEqual([{ action: 'admin.emergency_reset', actor_type: 'cli' }]);
    const outbox = await t.ownerDb.selectFrom('notification_outbox').select(['channel', 'template']).execute();
    expect(outbox).toEqual([{ channel: 'staff', template: 'staff.admin_emergency_reset' }]);
    expect((await t.ownerDb.selectFrom('users').select('id').where('role', '=', 'admin').execute())).toHaveLength(1);
  });
});

describe('keys:rotate', () => {
  it('ricifra con la chiave attiva solo i dati vecchi; idempotente', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const rotated = createFieldCipher(parseKeyRing(`1:${Buffer.alloc(32, 7).toString('base64')},2:${Buffer.alloc(32, 9).toString('base64')}`), '2');
    expect(await rotateEncryptedFields(t.appDb, rotated, NOW)).toBe(1);
    const row = await t.ownerDb.selectFrom('customers').select('phone_enc').where('user_id', '=', id).executeTakeFirstOrThrow();
    expect(rotated.isCurrent(row.phone_enc ?? '')).toBe(true);
    expect(rotated.decrypt(row.phone_enc ?? '', PHONE_CONTEXT)).toBe('+390000000000');
    expect(() => testCipher.decrypt(row.phone_enc ?? '', PHONE_CONTEXT)).toThrow();
    expect(await rotateEncryptedFields(t.appDb, rotated, NOW)).toBe(0);
  });
});
```

Esegui: `cd apps/backend && npx vitest run src/cli`
Atteso: FAIL, moduli mancanti.

- [ ] **Step 2: Implementa**

In `apps/backend/src/domain/outbox.ts`, dentro `TEMPLATES`, aggiungi:
```ts
  staffAdminEmergencyReset: 'staff.admin_emergency_reset',
```

`apps/backend/src/cli/io.ts`:
```ts
import { createInterface } from 'node:readline/promises';

export interface CliIo {
  readonly interactive: boolean;
  ask(question: string): Promise<string>;
  print(message: string): void;
}

export function createConsoleIo(): CliIo & { close(): void } {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return {
    interactive: Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY),
    ask: (question) => rl.question(question),
    print: (message) => {
      process.stdout.write(`${message}\n`);
    },
    close: () => {
      rl.close();
    },
  };
}
```

`apps/backend/src/cli/admin-create.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { isPgError } from '../domain/errors.js';
import { STAFF_LOGIN_RE } from '../modules/accounts/service.js';
import { generateTemporaryPassword, hashPassword } from '../security/password.js';
import type { CliIo } from './io.js';

/** Crea l'unico amministratore (spec §10): la password temporanea va cambiata al primo accesso. */
export async function createAdminAccount(db: Kysely<Database>, io: CliIo, now: Date): Promise<number> {
  const existing = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (existing) {
    io.print('Esiste già un amministratore: comando annullato. Per recuperare l\'accesso usa admin:emergency-reset.');
    return 1;
  }
  const login = (await io.ask('Nome utente dell\'amministratore: ')).trim().toLowerCase();
  if (!STAFF_LOGIN_RE.test(login)) {
    io.print('Nome utente non valido: 3-32 caratteri tra a-z, 0-9, punto, trattino e underscore.');
    return 1;
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  try {
    await db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('users')
        .values({ role: 'admin', login, password_hash: passwordHash, must_change_password: true })
        .returning('id')
        .executeTakeFirstOrThrow();
      await writeAudit(trx, { type: 'cli' }, now, { action: 'admin.created', entityType: 'user', entityId: id });
    });
  } catch (error) {
    if (isPgError(error, '23505')) {
      io.print('Nome utente già in uso oppure amministratore già presente: comando annullato.');
      return 1;
    }
    throw error;
  }
  io.print(`Amministratore "${login}" creato. Password temporanea (mostrata una sola volta): ${temporaryPassword}`);
  io.print('Al primo accesso verrà chiesto di cambiarla.');
  return 0;
}
```

`apps/backend/src/cli/admin-emergency-reset.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { enqueueNotification, TEMPLATES } from '../domain/outbox.js';
import { generateTemporaryPassword, hashPassword } from '../security/password.js';
import { revokeAllSessions } from '../security/sessions.js';
import type { CliIo } from './io.js';

function abort(io: CliIo): number {
  io.print('Operazione annullata: nessuna modifica effettuata.');
  return 1;
}

/** D13: reimposta la password dell'unico admin; tre conferme successive, solo da terminale interattivo. */
export async function runEmergencyReset(db: Kysely<Database>, io: CliIo, now: Date): Promise<number> {
  if (!io.interactive) {
    io.print('Questo comando richiede un terminale interattivo: annullato.');
    return 1;
  }
  io.print('ATTENZIONE: stai per reimpostare la password dell\'amministratore.');
  io.print('Tutte le sue sessioni verranno chiuse e verrà generata una password temporanea, mostrata una sola volta.');
  if ((await io.ask('Vuoi continuare? (si/no): ')).trim().toLowerCase() !== 'si') return abort(io);
  if ((await io.ask('Sei sicuro? Non potrai rientrare! (si/no): ')).trim().toLowerCase() !== 'si') return abort(io);
  if ((await io.ask('Se sei sicuro premi Procedi (scrivi esattamente: Procedi): ')).trim() !== 'Procedi') return abort(io);

  const admin = await db.selectFrom('users').select('id').where('role', '=', 'admin').executeTakeFirst();
  if (!admin) {
    io.print('Nessun amministratore presente: usa admin:create.');
    return 1;
  }
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable('users')
      .set({ password_hash: passwordHash, must_change_password: true, status: 'active', updated_at: now })
      .where('id', '=', admin.id)
      .execute();
    await revokeAllSessions(trx, admin.id, now);
    await writeAudit(trx, { type: 'cli' }, now, { action: 'admin.emergency_reset', entityType: 'user', entityId: admin.id });
    await enqueueNotification(trx, { channel: 'staff', template: TEMPLATES.staffAdminEmergencyReset, params: {}, scheduledFor: now });
  });
  io.print(`Password temporanea dell'amministratore (mostrata una sola volta): ${temporaryPassword}`);
  return 0;
}
```

`apps/backend/src/cli/keys-rotate.ts`:
```ts
import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';
import { writeAudit } from '../domain/audit.js';
import { PHONE_CONTEXT } from '../modules/customers/service.js';
import type { FieldCipher } from '../security/field-cipher.js';

/**
 * Ricifra con la chiave attiva i dati cifrati con chiavi precedenti (spec §7.4).
 * Dopo l'esecuzione la vecchia chiave si può togliere da ENCRYPTION_KEYS.
 */
export async function rotateEncryptedFields(db: Kysely<Database>, cipher: FieldCipher, now: Date): Promise<number> {
  const rows = await db.selectFrom('customers').select(['user_id', 'phone_enc']).where('phone_enc', 'is not', null).execute();
  let rotated = 0;
  for (const row of rows) {
    if (row.phone_enc === null || cipher.isCurrent(row.phone_enc)) continue;
    const plain = cipher.decrypt(row.phone_enc, PHONE_CONTEXT);
    await db
      .updateTable('customers')
      .set({ phone_enc: cipher.encrypt(plain, PHONE_CONTEXT) })
      .where('user_id', '=', row.user_id)
      .where('phone_enc', '=', row.phone_enc)
      .execute();
    rotated += 1;
  }
  await writeAudit(db, { type: 'cli' }, now, { action: 'keys.rotated', entityType: 'settings', entityId: null, details: { rotated } });
  return rotated;
}
```

`apps/backend/src/cli/run.ts`:
```ts
import { loadRootDotEnv, parseServerEnv } from '../config/env.js';
import { createDb } from '../db/connection.js';
import { createFieldCipher, parseKeyRing } from '../security/field-cipher.js';
import { createAdminAccount } from './admin-create.js';
import { runEmergencyReset } from './admin-emergency-reset.js';
import { createConsoleIo } from './io.js';
import { rotateEncryptedFields } from './keys-rotate.js';

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 2 });
const io = createConsoleIo();
// Radice di composizione della CLI: qui si usa l'orologio di sistema.
const now = new Date();
try {
  switch (process.argv[2]) {
    case 'admin:create':
      process.exitCode = await createAdminAccount(db, io, now);
      break;
    case 'admin:emergency-reset':
      process.exitCode = await runEmergencyReset(db, io, now);
      break;
    case 'keys:rotate': {
      const cipher = createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID);
      io.print(`Dati ricifrati: ${await rotateEncryptedFields(db, cipher, now)}`);
      break;
    }
    default:
      io.print('Comandi disponibili: admin:create, admin:emergency-reset, keys:rotate');
      process.exitCode = 2;
  }
} finally {
  io.close();
  await db.destroy();
}
```

In `apps/backend/package.json` aggiungi a `scripts`:
```json
"admin:create": "tsx src/cli/run.ts admin:create",
"admin:emergency-reset": "tsx src/cli/run.ts admin:emergency-reset",
"keys:rotate": "tsx src/cli/run.ts keys:rotate",
```

- [ ] **Step 3: Documentazione**

In `README.md`:
- aggiorna «Stato»: piani 1 e 2 completati (database, regole, API HTTP sicura); job automatici, contestazioni, cancellazione dell'account, frontend e deploy arriveranno nei piani 3–5;
- aggiungi la sezione seguente dopo «Avvio in sviluppo».
````markdown
## API in sviluppo

```bash
npm run db:migrate -w @palle/backend        # migrazioni (anche dopo ogni aggiornamento)
npm run admin:create -w @palle/backend      # una sola volta: crea l'amministratore, mostra la password temporanea
npm run dev -w @palle/backend               # API su http://127.0.0.1:3000 (ricarica automatica)
```

Prova rapida:

```bash
curl http://127.0.0.1:3000/api/health
curl "http://127.0.0.1:3000/api/public/availability?days=2"
```

Le richieste che modificano dati richiedono l'header `origin` uguale ad `APP_ORIGIN` e, con una sessione attiva,
`x-csrf-token` (restituito da `/api/auth/login` e `/api/auth/me`).

### Comandi di amministrazione

| Comando | Quando |
|---|---|
| `npm run admin:create -w @palle/backend` | Primo avvio: crea l'unico amministratore |
| `npm run admin:emergency-reset -w @palle/backend` | L'admin ha perso l'accesso: tre conferme, password temporanea, sessioni chiuse |
| `npm run keys:rotate -w @palle/backend` | Dopo aver aggiunto una nuova chiave in `ENCRYPTION_KEYS` e averla resa attiva |
````

- [ ] **Step 4: Verifica completa**

Esegui: `npm run verify`
Atteso: lint, typecheck, test, `npm audit` (0 vulnerabilità alte o critiche) e gitleaks puliti; exit 0. Se `npm audit` segnala una vulnerabilità alta nelle nuove dipendenze, aggiorna alla prima versione corretta; se non esiste, fermati e riporta BLOCKED.

Prova manuale: `npm run admin:create -w @palle/backend`. Atteso: sul DB di sviluppo crea l'admin e stampa la password temporanea (non riportarla nel report).

- [ ] **Step 5: Commit**

```bash
git add apps/backend README.md
git commit -m "feat(cli): creazione admin, reset di emergenza con tre conferme e rotazione chiavi; README API"
```

---

## Copertura della spec in questo piano

| Spec | Dove |
|---|---|
| §2.2 bacheca pubblica (disponibilità, prezzi, solo «Prenotato») | Task 5 |
| §2.3 registrazione online, creazione in presenza, attivazione, sostituzione | Task 4, 7 |
| §2.4–§2.7 prenotazioni, cancellazioni, pagamenti, strike, condoni via API | Task 6, 7, 8, 9 |
| §2.10 matrice ruoli e permessi | Task 3, 6–10 |
| D8 anagrafica: solo cliente e admin | Task 6, 9 |
| D13 reset di emergenza dell'admin | Task 12 |
| §7.1 autenticazione, sessioni, password temporanee, rate limit | Task 2, 3, 4 |
| §7.3 ogni route dichiara l'accesso | Task 3, 10 |
| §7.4 header, CSRF, validazione, log redatti, rotazione chiavi | Task 3, 10, 12 |
| Residuo del piano 1 (annullo in sequenza) | Task 1 |

**Rimandato** (motivazione esplicita):
- **Recupero password:** con D21 si fa solo in reception, con una password temporanea (Task 7). Non serve altro.
- **Report, export e storico consultabile** (§2.12): piano 4.
- **Pulizia delle sessioni scadute:** le righe restano, revocate o scadute. Un job di pulizia, che richiede un `GRANT DELETE` dedicato, va valutato nel piano 5.
- **Le tre regole ancora da confermare con il cliente** restano invariate:
  - chiusura dopo una cancellazione tardiva;
  - sostituzione di una tessera bloccata per «altro»;
  - condono delle speciali con sola etichetta.
