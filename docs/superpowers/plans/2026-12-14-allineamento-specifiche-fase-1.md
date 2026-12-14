# Allineamento alle specifiche, fase 1 (logica): piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Portare l'app a fare quello che chiedono le specifiche del cliente: funzioni in più spente (interfaccia e server),
un solo admin con accesso via email, privacy, tessere con scadenza, blocco e avviso per i mancati pagamenti, interventi
straordinari dell'admin, prenotazioni con etichetta e cancellazione dell'account come deciso.

**Architecture:** Gli interruttori stanno in una variabile d'ambiente (`FEATURES`) letta dal backend. Il backend la
applica alle route con un campo `feature` nella configurazione di ogni route (404 se spenta) e la pubblica al frontend
con `GET /api/public/features`. Le regole nuove vivono nei moduli di dominio esistenti (`modules/*`), con una
migrazione SQL per ogni gruppo di dati nuovi. Le date di validità della tessera si calcolano con funzioni pure in
`@palle/shared`, usate da backend e frontend.

**Tech Stack:** Node 24, TypeScript 6, Fastify 5, Kysely 0.29, PostgreSQL 18, zod 4, luxon; React, react-router,
TanStack Query, i18next; Vitest 5 (con Testcontainers nel backend), Playwright per gli E2E.

**Spec:** `docs/superpowers/specs/2026-12-14-allineamento-specifiche-design.md` (approvato il 2026-12-14). Dove questo
piano e la spec divergono, vale la spec.

## Global Constraints

- `npm run verify` resta verde (lint + typecheck + test + `npm audit --audit-level=high` + secrets:scan). I test del
  backend richiedono Docker (Testcontainers).
- Interfaccia in italiano e inglese: ogni testo nuovo va in `it` ed `en`. Nel namespace `public`, `de` e `fr` devono
  avere le stesse chiavi (lo controlla `apps/frontend/src/i18n/locales.test.ts`): le chiavi nuove lì prendono il testo
  inglese. Con `extra_languages` spento nessuno le vede.
- Ogni nuovo `DomainErrorCode` ha uno stato in `HTTP_STATUS` (`apps/backend/src/http/errors.ts`) e un messaggio
  `errors.<CODICE>` in tutte le lingue (lo controlla lo stesso test).
- Ora locale `Europe/Rome` (`TIME_ZONE` di `@palle/shared`) per le date della tessera e per «oggi».
- Il codice delle funzioni spente resta, con i suoi test: i test esistenti girano con tutte le funzioni accese.
- Nessun invio fuori dall'app. I messaggi vanno solo nell'outbox interna (`enqueueNotification`), come oggi (D21).
- Nessuna perdita o alterazione dei dati esistenti. Ogni colonna nuova scrivibile dal ruolo `palle_app` ha il suo
  `GRANT UPDATE (colonna)` nella migrazione; ogni tabella nuova ha `GRANT SELECT, INSERT`.
- Ordine dei lock del progetto: campo (`lockCourtForBooking`, per id), poi cliente (`lockCustomerOrFail`), poi
  prenotazione (`lockBooking`).
- Le migrazioni sono file `apps/backend/src/db/migrations/NNNN_nome.sql`, applicati in ordine alfabetico. I tipi Kysely
  sono in `apps/backend/src/db/database.ts` e vanno aggiornati con ogni migrazione.
- Commit piccoli, uno o più per task, messaggi in italiano nello stile del repo (`feat(...)`, `fix(...)`, `docs:`), con
  la riga `Co-Authored-By` richiesta dall'ambiente.

## Review Focus

- **Data di attivazione vicino alla mezzanotte:** una tessera attivata il 14/12/2026 alle 23:30 di Roma (22:30 UTC) deve
  ricevere inizio 14/12/2026 e fine 13/12/2027, non le date del giorno UTC. Test nel Task 5 (migrazione e attivazione).
- **Ultimo giorno di validità:** con fine 13/12/2027 la partita del 13/12/2027 alle 21:00 si prenota; alle 00:30 del
  14/12/2027 (ora di Roma, 23:30 UTC del 13) la tessera risulta già scaduta. Test nel Task 5.
- **Spostamento straordinario su un campo con durata diversa:** da Tennis (60 minuti) a Calcio (90 minuti) la fine
  segue il campo nuovo e il prezzo resta quello originale. Test nel Task 9.
- **Password temporanea e privacy insieme:** il cliente nuovo cambia prima la password (non bloccata dalla privacy),
  poi vede l'informativa. Test nel Task 4.
- **Email dell'admin già usata da un cliente:** `admin:set-email` e `admin:create` la rifiutano senza toccare nulla.
  Test nel Task 2.

---

## Mappa dei file

| Area | File nuovi | File toccati |
|---|---|---|
| Interruttori | `packages/shared/src/features.ts`, `apps/backend/test/http/features.test.ts`, `apps/frontend/src/features/FeaturesContext.tsx`, `apps/frontend/src/features/features.test.tsx` | `config/env.ts`, `http/types.ts`, `http/hooks.ts`, `http/app.ts`, `server.ts`, tutte le `http/routes/*.ts` coinvolte, `test/helpers/http.ts`, `.env.example`, `compose.yaml`, `router.tsx`, `auth/guards.tsx`, `AppLayout.tsx`, `StaffLayout.tsx`, `LanguageSelect.tsx`, pagine con le voci spente |
| Accesso | `apps/backend/src/cli/admin-set-email.ts` (+ test) | `cli/admin-create.ts`, `cli/run.ts`, `apps/backend/package.json`, `http/routes/auth.ts`, `http/hooks.ts`, `LoginPage.tsx` |
| Privacy | `0007_privacy_read.sql`, `modules/customers/privacy.ts`, `apps/frontend/src/content/privacy.ts`, `pages/PrivacyPage.tsx`, `auth/PrivacyGate.tsx` | `security/sessions.ts`, `modules/accounts/service.ts`, `http/hooks.ts`, `http/types.ts`, `routes/auth.ts`, `routes/me.ts`, `auth/types.ts`, `router.tsx`, `AppLayout.tsx` |
| Tessere | `packages/shared/src/cards.ts` (+ test), `0008_card_validity.sql`, `apps/backend/test/migrations/card-validity.test.ts` | `db/migrate.ts`, `modules/cards/service.ts`, `modules/customers/{eligibility,queries,service}.ts`, `modules/bookings/{standard,special,series}.ts`, `routes/staff-customers.ts`, `test/helpers/{db,fixtures}.ts`, `StatusSection.tsx`, `CustomerPage.tsx`, `customer/CardDialogs.tsx`, `NewCustomerPage.tsx`, `CardPrintPage.tsx`, `lib/errors.ts` |
| Blocco (M6) | `modules/strikes/block.ts` (+ test) | `modules/strikes/{service,end-of-slot}.ts`, `modules/payments/service.ts`, `modules/customers/queries.ts`, `BookingsSection.tsx` |
| Avviso (M4) | `0009_payment_reminder.sql`, `modules/payments/reminder.ts` (+ test) | `modules/payments/service.ts`, `modules/strikes/service.ts`, `modules/customers/queries.ts`, `modules/bookings/queries.ts`, `routes/staff-customers.ts`, `StatusSection.tsx`, `UnpaidPage.tsx`, `CustomerPage.tsx` |
| Interventi admin (M7) | `0010_admin_interventions.sql`, `modules/bookings/admin-interventions.ts` (+ test), `modules/bookings/cancellation-kind.ts`, `pages/staff/AdminMoveDialog.tsx` | `modules/bookings/{cancel,queries}.ts`, `modules/customers/queries.ts`, `routes/staff-bookings.ts`, `packages/shared/src/schemas/api.ts`, `BookingDetailDialog.tsx`, `BookingsSection.tsx` |
| Etichetta | `0011_booking_price_changes.sql`, `modules/bookings/price-change.ts` (+ test) | `modules/bookings/{cancellation-kind,queries}.ts`, `modules/strikes/end-of-slot.ts`, `routes/staff-bookings.ts`, `BookingDetailDialog.tsx`, `BookingBadges.tsx` |
| Cancellazione account | — | `modules/account-deletion/service.ts`, `packages/shared/src/schemas/api.ts`, `DeleteAccountSection.tsx` |
| E2E e documenti | — | `e2e/**`, `docs/*.md` |

I percorsi del backend sono relativi a `apps/backend/src/`, quelli del frontend ad `apps/frontend/src/`, salvo dove è
scritto il percorso completo.

---

### Task 1: Interruttori lato server

**Files:**
- Create: `packages/shared/src/features.ts`, `apps/backend/test/http/features.test.ts`
- Modify: `packages/shared/src/index.ts`, `apps/backend/src/config/env.ts`, `apps/backend/src/http/types.ts`,
  `apps/backend/src/http/hooks.ts`, `apps/backend/src/http/routes/{auth,me,disputes,staff-bookings,staff-customers,admin,public}.ts`,
  `apps/backend/src/server.ts`, `apps/backend/test/helpers/http.ts`, `.env.example`, `compose.yaml`
- Test: `apps/backend/test/http/features.test.ts`, `apps/backend/src/config/env.test.ts` (o il test esistente di `parseServerEnv`: cercalo con `grep -rn parseServerEnv apps/backend`)

**Interfaces:**
- Produces:
  - `FEATURES = ['registration', 'reception', 'disputes', 'closures', 'manual_strikes', 'card_replacement', 'series', 'customer_special', 'price_hours', 'facility_info', 'extra_languages'] as const` e `type FeatureName` in `@palle/shared`.
  - `ServerEnv.FEATURES: ReadonlySet<FeatureName>`; `AppConfig.features: ReadonlySet<FeatureName>`.
  - Configurazione di route `config.feature?: FeatureName` (in `FastifyContextConfig`); `RouteInfo.feature?: FeatureName`.
  - `GET /api/public/features` → `{ enabled: FeatureName[] }` (nell'ordine di `FEATURES`).
  - `makeApp(db, now, setup?, options?: { features?: readonly FeatureName[] })`: senza `options.features` tutte accese.

Corrispondenza funzione → route (spec §5):

| `FeatureName` | Route |
|---|---|
| `registration` | `POST /api/auth/register` |
| `reception` | tutte le route con URL che inizia con `/api/admin/staff` |
| `disputes` | tutte le route con URL che inizia con `/api/me/disputes` o `/api/staff/disputes` |
| `closures` | `POST /api/staff/closures` |
| `manual_strikes` | `POST /api/staff/customers/:id/strikes` |
| `card_replacement` | `POST /api/staff/customers/:id/replace-card` |
| `series` | tutte le route con URL che inizia con `/api/staff/series` |
| `price_hours` | `PUT /api/admin/courts/:id/price`, `PATCH /api/admin/settings` |

`customer_special` e `facility_info` non spengono una route intera (sotto). `extra_languages` riguarda solo il frontend.

- [ ] **Step 1: Test di `parseServerEnv` per `FEATURES`** (`BASE_ENV` è un ambiente valido completo, come quello che
  usano gli altri test di `parseServerEnv`)

```ts
it('FEATURES assente o vuota: nessuna funzione accesa', () => {
  expect(parseServerEnv({ ...BASE_ENV }).FEATURES.size).toBe(0);
  expect(parseServerEnv({ ...BASE_ENV, FEATURES: '' }).FEATURES.size).toBe(0);
});
it('FEATURES legge un elenco separato da virgole, spazi e voci vuote ignorati', () => {
  expect([...parseServerEnv({ ...BASE_ENV, FEATURES: ' disputes, ,registration ' }).FEATURES].sort()).toEqual(['disputes', 'registration']);
});
it('FEATURES con un nome sconosciuto blocca l\'avvio e nomina il valore', () => {
  expect(() => parseServerEnv({ ...BASE_ENV, FEATURES: 'disputes,chat' })).toThrow(/chat/);
});
```

- [ ] **Step 2: Esegui e verifica che fallisca:** `npm test -w @palle/backend -- src/config` → FAIL (`FEATURES` non esiste).

- [ ] **Step 3: Implementa `features.ts` in shared e il campo `FEATURES` in `serverEnvSchema`**, con
  `z.string().default('')` trasformato in `Set<FeatureName>`. Il messaggio d'errore elenca i valori ammessi. Esporta
  da `packages/shared/src/index.ts`.

- [ ] **Step 4: Esegui di nuovo:** stesso comando → PASS.

- [ ] **Step 5: Test HTTP in `test/http/features.test.ts`**

```ts
it('ogni route della tabella dichiara la sua funzione, e nessun\'altra ne dichiara una', async () => {
  const { app } = await makeApp(db().appDb, NOW);
  for (const r of app.routeTable) expect(r.feature, `${r.method} ${r.url}`).toBe(expectedFeature(r.method, r.url));
});
it.each(GATED)('con le funzioni spente %s %s risponde 404 anche da anonimo e da admin', async (method, url) => {
  const { app } = await makeApp(db().appDb, NOW, undefined, { features: [] });
  const admin = await sessionFor(db().ownerDb, await insertStaff(db().ownerDb, 'admin'), NOW);
  for (const headers of [authHeaders(), authHeaders(admin)]) {
    const res = await app.inject({ method, url, headers, payload: {} });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND' } });
  }
});
it('con la funzione accesa la route risponde come oggi (non 404)', async () => {
  const { app } = await makeApp(db().appDb, NOW, undefined, { features: ['registration'] });
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', headers: authHeaders(), payload: {} });
  expect(res.statusCode).toBe(400);
});
it('GET /api/public/features elenca solo le funzioni accese', async () => {
  const { app } = await makeApp(db().appDb, NOW, undefined, { features: ['disputes', 'registration'] });
  expect((await app.inject({ method: 'GET', url: '/api/public/features' })).json()).toEqual({ enabled: ['registration', 'disputes'] });
});
it('senza customer_special una prenotazione speciale con customerId è rifiutata come campo sconosciuto', async () => {
  // admin, features: [] → POST /api/staff/bookings/special con customerId valido
  // → 400 { error: { code: 'INVALID_INPUT', details: { fields: ['customerId'] } } }; con solo `label` → 201
});
it('senza facility_info /api/public/info restituisce facilityInfo: null', async () => { /* features: [] */ });
```

`GATED` contiene un esempio concreto per ogni riga della tabella (con uuid di prova negli `:id`). `expectedFeature`
applica la tabella sopra.

- [ ] **Step 6: Esegui:** `npm test -w @palle/backend -- test/http/features.test.ts` → FAIL.

- [ ] **Step 7: Implementa**
  - `http/types.ts`: `AppConfig.features`, `FastifyContextConfig.feature`, `RouteInfo.feature`. L'hook `onRoute`
    registra anche `feature`.
  - `http/hooks.ts`, in `onRequest`, subito dopo `if (request.is404) return;` e prima del controllo CSRF: se
    `routeConfig.feature` è definita e non è in `config.features` → `sendError(reply, 404, 'NOT_FOUND')`.
  - Aggiungi `feature` al `config` di ogni route della tabella.
  - `POST /api/staff/bookings/special`: con `customerId` presente e `customer_special` spento →
    `DomainError('INVALID_INPUT', …, { fields: ['customerId'] })`.
  - `GET /api/public/info`: `facilityInfo` vale `null` con `facility_info` spento.
  - `GET /api/public/features` in `routes/public.ts`, con lo stesso `publicRead`.
  - `server.ts` passa `features: env.FEATURES`. `test/helpers/http.ts` passa `options.features ?? FEATURES`.
  - `.env.example`: `FEATURES=` con un commento che elenca i nomi e dice «vuoto = tutte spente». `compose.yaml`:
    `FEATURES: ${FEATURES:-}` nell'ambiente del backend.

- [ ] **Step 8: Esegui i test del backend:** `npm test -w @palle/backend` → PASS (i test esistenti girano con tutto acceso).

- [ ] **Step 9: Commit:** `feat(server): interruttori delle funzioni in più, spenti per impostazione predefinita`

---

### Task 2: Accesso con email per tutti, reception spenta, comandi admin

**Files:**
- Create: `apps/backend/src/cli/admin-set-email.ts`, il suo test accanto ai test CLI esistenti (cercali con
  `grep -rln createAdminAccount apps/backend`)
- Modify: `apps/backend/src/cli/admin-create.ts`, `apps/backend/src/cli/run.ts`, `apps/backend/package.json`,
  `apps/backend/src/http/routes/auth.ts`, `apps/backend/src/http/hooks.ts`
- Test: `apps/backend/test/http/auth.test.ts`, test CLI

**Interfaces:**
- Consumes: `AppConfig.features` (Task 1).
- Produces: `setAdminEmail(db: Kysely<Database>, io: CliIo, now: Date): Promise<number>` (codice di uscita); comando
  `admin:set-email` (`npm run admin:set-email -w @palle/backend`).

- [ ] **Step 1: Test HTTP in `auth.test.ts`**

```ts
it('senza reception, un account reception non entra: stesse credenziali, 401 INVALID_CREDENTIALS', async () => {
  // reception con password nota; makeApp(..., { features: [] }); POST /api/auth/login → 401 INVALID_CREDENTIALS
});
it('senza reception, una sessione reception già aperta viene revocata alla prima richiesta', async () => {
  // sessionFor(reception) creata prima; GET /api/auth/me → 401 UNAUTHENTICATED;
  // in sessions la riga ha revoked_at non nullo
});
it('l\'admin entra con la sua email', async () => {
  // admin con login 'gabbiotto@example.test' → login con 'Gabbiotto@Example.test' → 200, user.role 'admin'
});
```

- [ ] **Step 2: Esegui:** `npm test -w @palle/backend -- test/http/auth.test.ts` → FAIL sui primi due.

- [ ] **Step 3: Implementa**
  - Login: se `authenticate` restituisce un utente `reception` e `reception` è spento → `INVALID_CREDENTIALS`, senza
    azzerare il contatore dei tentativi.
  - Hook `onRequest`: se la sessione risolta è di un `reception` e `reception` è spento, `revokeSession` e la richiesta
    prosegue da anonima.

- [ ] **Step 4: Esegui di nuovo** → PASS.

- [ ] **Step 5: Test CLI**

```ts
// admin:create
it('chiede l\'email, la salva in minuscolo e stampa la password temporanea', ...);   // io.ask risponde ' Gabbiotto@Example.test '
it('rifiuta un\'email non valida', ...);                                             // 'gabbiotto' → codice 1, nessun utente creato
it('rifiuta un\'email già usata da un cliente', ...);                               // insertCustomer, poi la sua email → codice 1
// admin:set-email
it('assegna l\'email all\'admin esistente, che poi entra con quella', ...);         // users.login aggiornato, audit 'admin.email_set'
it('senza admin dice di usare admin:create e non tocca nulla', ...);                 // codice 1
it('rifiuta un\'email già usata da un altro account e lascia il login di prima', ...);
it('rifiuta un\'email non valida', ...);
```

- [ ] **Step 6: Esegui i test CLI** → FAIL.

- [ ] **Step 7: Implementa**
  - `admin-create.ts`: domanda «Email dell'amministratore: », validazione con `z.email()` dopo `trim().toLowerCase()`.
    Messaggi: «Email non valida.» e «Email già in uso oppure amministratore già presente: comando annullato.».
  - `admin-set-email.ts`: trova l'admin per ruolo. Chiede «Nuova email dell'amministratore: », valida come sopra e
    rifiuta un'email usata da un altro utente («Email già usata da un altro account: comando annullato.»). Aggiorna
    `users.login` e `updated_at` e scrive l'audit `admin.email_set` con attore `{ type: 'cli' }`. Stampa «Da ora
    l'amministratore accede con <email>.».
  - `run.ts`: caso `admin:set-email` ed elenco dei comandi aggiornato. Script `admin:set-email` in
    `apps/backend/package.json`.
  - `STAFF_LOGIN_RE` resta per gli account reception (funzione spenta).

- [ ] **Step 8: Esegui:** `npm test -w @palle/backend` → PASS.

- [ ] **Step 9: Commit:** `feat(accesso): admin con email, account reception spenti, comando admin:set-email`

---

### Task 3: Interruttori lato interfaccia, lingue e pagina di accesso

**Files:**
- Create: `apps/frontend/src/features/FeaturesContext.tsx`, `apps/frontend/src/features/features.test.tsx`
- Modify: `main.tsx` (o dove c'è `AuthProvider`), `test/render.tsx`, `router.tsx`, `auth/guards.tsx`,
  `auth/AuthContext.tsx`, `components/AppLayout.tsx`, `components/LanguageSelect.tsx`, `pages/staff/StaffLayout.tsx`,
  `pages/CustomerAreaPage.tsx` (link all'assistenza), `pages/staff/CustomerPage.tsx` (strike manuale, sostituzione
  tessera), `pages/staff/SpecialEventPage.tsx`, `pages/board/FacilityInfo.tsx`, `pages/area/ProfileSection.tsx`,
  `pages/staff/NewCustomerPage.tsx`, `pages/LoginPage.tsx`, locale `it/en/de/fr`, i test esistenti delle funzioni spente
- Test: `features/features.test.tsx`, `pages/login.test.tsx`

**Interfaces:**
- Consumes: `GET /api/public/features` → `{ enabled: FeatureName[] }` (Task 1); `FEATURES`, `FeatureName` da `@palle/shared`.
- Produces:
  - `FeaturesProvider`, `useFeature(name: FeatureName): boolean`, `useFeaturesReady(): boolean`;
  - componente di route `RequireFeature({ name }: { name: FeatureName })`;
  - funzione `effectiveLocale(locale: Locale, extraLanguages: boolean): Locale` (`de`/`fr` → `en` se spento);
  - in `test/render.tsx`: `featuresOn(...names: FeatureName[]): Reply`.

- [ ] **Step 1: Test in `features.test.tsx`**

```ts
it('con le funzioni spente /registrati torna alla bacheca e il link «Registrati» non c\'è', ...);
it.each(['/gestionale/chiudi-campo', '/gestionale/richieste', '/gestionale/prezzi', '/gestionale/orari', '/gestionale/account'])(
  'da admin con le funzioni spente %s torna alla bacheca', ...);
it('il menu dell\'admin senza funzioni in più non ha Chiudi campo, Richieste, Prezzi, Orari, Account', ...);
it('con featuresOn(...FEATURES) il menu dell\'admin le mostra tutte, come oggi', ...);
it('l\'area cliente senza disputes non ha il link all\'assistenza e /area/assistenza torna alla bacheca', ...);
it('la scheda cliente senza manual_strikes e card_replacement non ha «Assegna strike» né «Sostituisci tessera»', ...);
it('l\'evento speciale senza customer_special non offre la scelta «Cliente»', ...);
it('la bacheca senza facility_info non mostra il riquadro delle informazioni', ...);
it('con browser in tedesco e extra_languages spento la pagina è in inglese e la scelta lingua ha solo Italiano ed English', ...);
it('un cliente con profilo in francese vede l\'inglese e nel profilo la lingua selezionata è English', ...);
it('se /api/public/features fallisce tutto resta spento', ...);
```

Usa le etichette reali dei menu e dei pulsanti (le trovi nei JSON `it`).

- [ ] **Step 2: Esegui:** `npm test -w @palle/frontend -- src/features` → FAIL.

- [ ] **Step 3: Implementa**
  - `FeaturesProvider` carica `/api/public/features` una volta con TanStack Query (`staleTime: Infinity`). Durante il
    caricamento `useFeaturesReady()` è `false`; in caso di errore tutte le funzioni valgono spente.
  - `RequireFeature` mostra `Loading` finché le funzioni non sono pronte, poi `<Outlet />` oppure
    `<Navigate to="/" replace />`.
  - `router.tsx`: avvolgi `registrati` (`registration`), `area/assistenza` e `gestionale/richieste` (`disputes`),
    `gestionale/chiudi-campo` (`closures`), `gestionale/prezzi` e `gestionale/orari` (`price_hours`),
    `gestionale/account` (`reception`).
  - Voci di menu e pulsanti nascosti con `useFeature`, come nella tabella del Task 1. «Rimborsi da effettuare» resta.
  - Lingue: `LanguageSelect`, `ProfileSection` e `NewCustomerPage` offrono `de`/`fr` solo con `extra_languages`.
    Quando le funzioni sono pronte, se la lingua attiva è `de` o `fr` e `extra_languages` è spento, passa a `en`. Dove
    `AuthContext` applica la lingua del cliente usa `effectiveLocale`.
  - `test/render.tsx`: `renderApp` monta `FeaturesProvider`. `featuresOn` restituisce `{ body: { enabled: names } }`.
    Senza la route nel `mockApi` la risposta è 404, quindi tutto spento.
  - Aggiorna i test esistenti che usano le funzioni spente (registrazione, assistenza, contestazioni, chiusure,
    prezzi, orari, account, strike manuali, sostituzione tessera, cliente nell'evento speciale, informazioni della
    struttura, tedesco e francese). Aggiungi `'GET /api/public/features': featuresOn(...FEATURES)` al loro `mockApi`.

- [ ] **Step 4: Esegui:** `npm test -w @palle/frontend -- src/features` → PASS.

- [ ] **Step 5: Pagina di accesso:** l'etichetta del campo diventa «Email» / «Email» (anche `de`/`fr`). Aggiorna
  `login.test.tsx` (`findByLabelText('Email')`) e aggiungi un test: «la pagina di accesso senza registration non ha il
  link alla registrazione».

- [ ] **Step 6: Esegui tutto il frontend:** `npm test -w @palle/frontend` → PASS.

- [ ] **Step 7: Commit:** `feat(interfaccia): menu e pagine seguono gli interruttori; accesso con email`

---

### Task 4: Privacy

**Files:**
- Create: `apps/backend/src/db/migrations/0007_privacy_read.sql`, `apps/backend/src/modules/customers/privacy.ts`,
  `apps/frontend/src/content/privacy.ts`, `apps/frontend/src/pages/PrivacyPage.tsx`,
  `apps/frontend/src/auth/PrivacyGate.tsx`, `apps/frontend/src/pages/privacy.test.tsx`
- Modify: `db/database.ts`, `security/sessions.ts`, `modules/accounts/service.ts`, `http/types.ts`, `http/hooks.ts`,
  `http/routes/auth.ts`, `http/routes/me.ts`, `domain/errors.ts`, `http/errors.ts`, `test/helpers/fixtures.ts`;
  frontend `auth/types.ts`, `test/render.tsx` (`meAs`), `router.tsx`, `components/AppLayout.tsx`, locale; `docs/checklist-rilascio.md`
- Test: `apps/backend/test/http/me.test.ts` (o un nuovo `privacy.test.ts` in `test/http`), `pages/privacy.test.tsx`

**Interfaces:**
- Produces:
  - Colonna `customers.privacy_read_at timestamptz` (nulla = da leggere).
  - `SessionInfo.privacyPending: boolean` e `LoginUser.privacyPending: boolean` (vero solo per i clienti con
    `privacy_read_at` nullo). `user.privacyPending` nelle risposte di login e `/api/auth/me`.
  - `FastifyContextConfig.allowWhilePrivacyPending?: boolean`.
  - Codice d'errore `PRIVACY_NOTICE_REQUIRED` → 403.
  - `markPrivacyRead(ctx: ServiceContext, actor: Actor): Promise<void>`, rotta `POST /api/me/privacy/read` → 204.
  - Frontend `AuthUser.privacyPending: boolean`; `PRIVACY_NOTICE: Record<'it' | 'en', { title: string; paragraphs: string[] }>`.

- [ ] **Step 1: Migrazione**

```sql
-- Informativa privacy letta dal cliente (spec allineamento §6.2). NULL = da mostrare al prossimo accesso.
ALTER TABLE customers ADD COLUMN privacy_read_at timestamptz;
GRANT UPDATE (privacy_read_at) ON customers TO palle_app;
```

  Aggiorna `CustomersTable`. In `insertCustomer` (fixture) aggiungi l'opzione `privacyRead?: boolean`, predefinita
  `true` (imposta `privacy_read_at`), così i test esistenti non cambiano.

- [ ] **Step 2: Test HTTP**

```ts
it('un cliente che non ha letto l\'informativa riceve 403 PRIVACY_NOTICE_REQUIRED su /api/me/status', ...);
it('/api/auth/me risponde e dice privacyPending: true', ...);
it('POST /api/me/privacy/read → 204, poi /api/me/status 200 e privacyPending: false; la data è salvata una volta sola', ...);
it('con password temporanea il cambio password funziona; dopo il cambio serve ancora l\'informativa', ...); // Review Focus
it('lo staff non ha mai privacyPending', ...);
```

- [ ] **Step 3: Esegui** → FAIL.

- [ ] **Step 4: Implementa**
  - `resolveSession` e `authenticate` leggono `customers.privacy_read_at` con un left join.
  - Hook: dopo il controllo di `mustChangePassword`, se `session.privacyPending` e la route non ha
    `allowWhilePrivacyPending` → 403 `PRIVACY_NOTICE_REQUIRED`. Hanno `allowWhilePrivacyPending: true`:
    `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/me/privacy/read`.
  - `markPrivacyRead`: solo cliente. Imposta la data solo se è nulla e scrive l'audit `customer.privacy_read`.

- [ ] **Step 5: Esegui:** `npm test -w @palle/backend` → PASS.

- [ ] **Step 6: Test frontend in `privacy.test.tsx`**

```ts
it('/privacy si apre senza accesso e mostra il titolo dell\'informativa', ...);
it('il fondo della bacheca ha il link «Privacy»', ...);
it('un cliente con privacyPending su /area vede l\'informativa e il pulsante «Ho letto», non le prenotazioni', ...);
it('«Ho letto» chiama POST /api/me/privacy/read, ricarica l\'utente e mostra l\'area', ...);
```

- [ ] **Step 7: Esegui** → FAIL.

- [ ] **Step 8: Implementa**
  - `content/privacy.ts` contiene solo il testo, uno per lingua. Il primo paragrafo provvisorio comincia con
    «TESTO PROVVISORIO — da sostituire con l'informativa dell'ASD» (`en`: «PROVISIONAL TEXT — to be replaced with the
    club's privacy notice»).
  - `PrivacyPage` è la route pubblica `privacy` dentro `AppLayout`. `AppLayout` ha un `<footer>` con il link «Privacy».
  - `PrivacyGate` avvolge le route del cliente (`area`, `area/assistenza`). Con `user.privacyPending` mostra
    l'informativa e il pulsante «Ho letto» / «I have read it». Dopo il POST chiama `refresh()` di `AuthContext`.
  - Messaggio di `PRIVACY_NOTICE_REQUIRED`: «Prima di continuare leggi l'informativa privacy nella tua area.» / «Before
    continuing, read the privacy notice in your area.».
  - `meAs(role, mustChangePassword = false, privacyPending = false)`.
  - `docs/checklist-rilascio.md`: «[ ] Il testo in `apps/frontend/src/content/privacy.ts` è l'informativa fornita
    dall'ASD: nessun "TESTO PROVVISORIO". Senza, non si va online.»

- [ ] **Step 9: Esegui:** `npm test -w @palle/frontend` → PASS.

- [ ] **Step 10: Commit:** `feat(privacy): informativa con «Ho letto» al primo accesso del cliente`

---

### Task 5: Tessere con scadenza, lato server

**Files:**
- Create: `packages/shared/src/cards.ts`, `packages/shared/src/cards.test.ts`,
  `apps/backend/src/db/migrations/0008_card_validity.sql`, `apps/backend/test/migrations/card-validity.test.ts`
- Modify: `packages/shared/src/index.ts`, `db/migrate.ts`, `db/database.ts`, `domain/errors.ts`, `http/errors.ts`,
  `modules/cards/service.ts`, `modules/customers/{eligibility,queries,service}.ts`,
  `modules/bookings/{standard,special,series}.ts`, `http/routes/staff-customers.ts`, `test/helpers/{db,fixtures}.ts`,
  i test che chiamano `checkEligibility` (`eligibility.test.ts`, `payments/service.test.ts`, `strikes/service.test.ts`)
- Test: `cards.test.ts`, `card-validity.test.ts`, `eligibility.test.ts`, `cards/service.test.ts` (o il test esistente
  del servizio tessere), `test/http/staff-customers.test.ts`

**Interfaces:**
- Produces (shared, date ISO `yyyy-MM-dd`):
  - `cardValidUntil(validFrom: string): string`;
  - `renewCardValidity(current: { validFrom: string; validUntil: string }, today: string): { validFrom: string; validUntil: string }`;
  - `isCardExpired(validUntil: string, today: string): boolean`;
  - `CARD_EXPIRY_WARNING_DAYS = 30` e `cardExpiresSoon(validUntil: string, today: string): boolean`.
- Produces (backend):
  - colonne `cards.valid_from date`, `cards.valid_until date`;
  - `IneligibilityReason` aggiunge `'CARD_EXPIRED'`;
  - `checkEligibility(db, customerId, rules, now: Date)` e `assertEligible(trx, customerId, rules, now: Date)`
    (parametro `now` nuovo, obbligatorio);
  - `assertCardCoversSlot(trx: Kysely<Database>, customerId: string, startsAt: Date): Promise<void>`;
  - codici `CARD_EXPIRED` (422, `details: { validUntil }`) e `CARD_EXPIRES_BEFORE_SLOT` (422, `details: { validUntil }`);
  - `renewCard(ctx, actor, cardId): Promise<{ validFrom: string; validUntil: string }>`, rotta
    `POST /api/staff/cards/:id/renew` (accesso `admin`) → 200 `{ validFrom, validUntil }`;
  - `CustomerOverview.card` aggiunge `validFrom: string | null`, `validUntil: string | null`, `expired: boolean`,
    `expiresSoon: boolean`;
  - `NewCustomerResult.cardValidUntil: string | null` e `cardValidUntil` nella risposta di `POST /api/staff/customers`;
  - `migrateTo(db, migrationName: string): Promise<string[]>` in `db/migrate.ts`; `createEmptyDatabase()` in
    `test/helpers/db.ts` (database senza template, stessa forma di `TestDatabase`).

- [ ] **Step 1: Test delle funzioni pure (`cards.test.ts`)**

```ts
expect(cardValidUntil('2026-12-14')).toBe('2027-12-13');
expect(cardValidUntil('2027-03-01')).toBe('2028-02-29');
expect(cardValidUntil('2028-02-29')).toBe('2029-02-28');
expect(renewCardValidity({ validFrom: '2026-12-14', validUntil: '2027-12-13' }, '2027-06-01')).toEqual({ validFrom: '2026-12-14', validUntil: '2028-12-13' });
expect(renewCardValidity({ validFrom: '2026-12-14', validUntil: '2027-12-13' }, '2027-12-13')).toEqual({ validFrom: '2026-12-14', validUntil: '2028-12-13' });
expect(renewCardValidity({ validFrom: '2026-12-14', validUntil: '2027-12-13' }, '2028-01-10')).toEqual({ validFrom: '2028-01-10', validUntil: '2029-01-09' });
expect(isCardExpired('2027-12-13', '2027-12-13')).toBe(false);
expect(isCardExpired('2027-12-13', '2027-12-14')).toBe(true);
expect(cardExpiresSoon('2027-12-13', '2027-11-13')).toBe(true);   // 30 giorni prima
expect(cardExpiresSoon('2027-11-12', '2027-10-12')).toBe(true);
expect(cardExpiresSoon('2027-12-13', '2027-11-12')).toBe(false);  // 31 giorni prima
expect(cardExpiresSoon('2027-12-13', '2027-12-14')).toBe(false);  // già scaduta: è un altro messaggio
```

- [ ] **Step 2: Esegui:** `npm test -w @palle/shared -- src/cards.test.ts` → FAIL.

- [ ] **Step 3: Implementa `cards.ts` con luxon.** La regola è «stesso giorno dell'anno dopo, meno un giorno». Per
  chi comincia il 29 febbraio, «stesso giorno» vale il 28 febbraio dell'anno dopo, senza togliere il giorno (lo fissa
  il terzo test). Il rinnovo di una tessera non scaduta aggiunge un anno alla fine; di una scaduta riparte da `today`.

- [ ] **Step 4: Esegui** → PASS.

- [ ] **Step 5: Test della migrazione (`card-validity.test.ts`)**: database vuoto, `migrateTo(db, '0007_privacy_read')`,
  inserimento diretto di dati, poi `migrateToLatest`.

```ts
it('le tessere attive e bloccate prendono le date dal giorno di attivazione a Roma', ...);
  // activated_at = 2026-12-14T22:30:00Z (23:30 a Roma) → valid_from '2026-12-14', valid_until '2027-12-13'  (Review Focus)
it('una tessera attivata più di un anno fa risulta scaduta', ...);       // activated_at 2025-11-01 → valid_until '2026-10-31'
it('senza activated_at si usa created_at', ...);
it('le tessere in attesa restano senza date', ...);
it('il vincolo vieta una tessera attiva senza date', ...);              // UPDATE a NULL → errore 23514
```

- [ ] **Step 6: Esegui:** `npm test -w @palle/backend -- test/migrations` → FAIL.

- [ ] **Step 7: Scrivi `0008_card_validity.sql`**
  - Colonne `valid_from date`, `valid_until date`.
  - `CHECK ((valid_from IS NULL) = (valid_until IS NULL) AND (valid_until IS NULL OR valid_until >= valid_from))`.
  - `CHECK (status NOT IN ('active', 'blocked') OR valid_until IS NOT NULL)`.
  - Riempimento per le tessere non `pending`: `d = (COALESCE(activated_at, created_at) AT TIME ZONE 'Europe/Rome')::date`,
    `valid_from = d`, `valid_until = (d + interval '1 year')::date - 1`. Coincide con `cardValidUntil` tranne che per
    un inizio il 29 febbraio, che nei dati della v1 (2026) non esiste.
  - `GRANT UPDATE (valid_from, valid_until) ON cards TO palle_app`.

  Implementa `migrateTo` (con `Migrator.migrateTo`) e `createEmptyDatabase`. Aggiorna `CardsTable`. In
  `insertCustomer` (fixture): per tessere attive o bloccate `valid_from '2020-01-01'` e `valid_until '2099-12-31'`;
  nuova opzione `cardValidUntil?: string`.

- [ ] **Step 8: Esegui** → PASS.

- [ ] **Step 9: Test delle regole**

```ts
// eligibility.test.ts
it('tessera scaduta → { eligible: false, reason: \'CARD_EXPIRED\' }', ...);  // cardValidUntil '2026-12-13', now rome('2026-12-14T08:00')
it('l\'ultimo giorno di validità la tessera vale, alle 00:30 del giorno dopo (ora di Roma) è scaduta', ...); // Review Focus
// standard booking (test del servizio di prenotazione)
it('si prenota la partita del giorno di scadenza alle 21:00', ...);  // cardValidUntil '2027-12-13', partita rome('2027-12-13T21:00')
it('una partita il giorno dopo la scadenza → CARD_EXPIRES_BEFORE_SLOT con details.validUntil', ...);
it('lo spostamento del cliente verso una data dopo la scadenza è rifiutato e la prenotazione resta', ...);
it('con tessera scaduta la prenotazione è rifiutata con CARD_EXPIRED, prima di ogni altro controllo sullo slot', ...);
// cards service
it('activateCard fissa inizio oggi (Roma) e fine un anno meno un giorno', ...);  // now = 2026-12-14T22:30Z → '2026-12-14'/'2027-12-13'
it('createCustomerInPresence restituisce cardValidUntil', ...);
it('renewCard da admin: non scaduta allunga di un anno dalla fine; scaduta riparte da oggi; stesso numero', ...);
it('renewCard rifiuta una tessera bloccata o in attesa con INVALID_STATE e lo fa solo l\'admin', ...);
it('replaceCard copia le date della tessera sostituita', ...);
// http
it('POST /api/staff/cards/:id/renew da admin → 200 { validFrom, validUntil }; la reception riceve 403', ...);
it('GET /api/staff/customers/:id riporta validUntil, expired ed expiresSoon', ...);
```

- [ ] **Step 10: Esegui** → FAIL.

- [ ] **Step 11: Implementa**
  - `insertNewCard(trx, customerId, status, activatedBy, now, validity?)`: per `'active'` usa `validity` se data,
    altrimenti calcola da `localDateOf(now)`.
  - `activateCard` imposta le date. `replaceCard` passa le date della tessera vecchia (calcolate da oggi se non ne
    aveva).
  - `renewCard`: `requireAdmin`, `withLockedCard`, solo `status === 'active'`. Scrive l'audit `card.renewed` con
    `details: { previousValidUntil, validUntil }`.
  - `checkEligibility`: dopo il controllo dello stato della tessera, `CARD_EXPIRED` se scaduta rispetto a
    `localDateOf(now)`. `assertEligible` mette `details.validUntil` su `CARD_EXPIRED`.
  - `assertCardCoversSlot`: tessera `active` (altrimenti `CARD_NOT_ACTIVE`) e `localDateOf(startsAt) <= valid_until`
    (altrimenti `CARD_EXPIRES_BEFORE_SLOT`).
  - Chiamata dopo `assertEligible` in `assertStandardBookable` (prenotazione e spostamento del cliente), in `special.ts`
    con cliente e in `series.ts` per ogni occorrenza.
  - Passa `now` a tutti i chiamanti di `checkEligibility` e `assertEligible`, test compresi.
  - Overview: campi nuovi della tessera, con `today = localDateOf(now)`.

- [ ] **Step 12: Esegui:** `npm test -w @palle/backend` e `npm test -w @palle/shared` → PASS.

- [ ] **Step 13: Commit:** `feat(tessere): scadenza annuale, rinnovo e controllo alla prenotazione`

---

### Task 6: Tessere con scadenza, lato interfaccia, e stampa

**Files:**
- Modify: `lib/types.ts` e `lib/staffTypes.ts` (campi nuovi della tessera), `lib/errors.ts`, `pages/area/StatusSection.tsx`,
  `pages/staff/CustomerPage.tsx`, `pages/staff/customer/CardDialogs.tsx`, `pages/staff/NewCustomerPage.tsx`,
  `pages/staff/CardPrintPage.tsx`, `pages/staff/forms.test.tsx`, locale; rimuovi `components/QrCode.tsx` e le
  dipendenze `qrcode` e `@types/qrcode` da `apps/frontend/package.json`
- Test: `pages/area.test.tsx`, `pages/staff/customer.test.tsx`, `pages/staff/forms.test.tsx`

**Interfaces:**
- Consumes: campi `card.validFrom`, `validUntil`, `expired` ed `expiresSoon`; `POST /api/staff/cards/:id/renew`;
  `cardValidUntil` nella creazione; codici `CARD_EXPIRED` e `CARD_EXPIRES_BEFORE_SLOT` con `details.validUntil`
  (Task 5).
- Produces: `errorMessage(t, error)` interpola `details.validUntil` (data) e `details.openDebtCents` (importo), che il
  Task 12 riusa.

- [ ] **Step 1: Test**

```ts
// area.test.tsx
it('l\'area mostra numero della tessera e «Valida fino al 13/12/2027»', ...);
it('a 30 giorni dalla scadenza mostra l\'avviso «La tua tessera scade il 13/12/2027: rinnovala in reception.»', ...);
it('con tessera scaduta mostra «Tessera scaduta il 13/12/2027: rinnovala in reception per prenotare.»', ...);
it('un errore CARD_EXPIRES_BEFORE_SLOT mostra la data di scadenza', ...);
// customer.test.tsx
it('l\'admin vede la scadenza e «Rinnova»; dopo la conferma chiama POST /api/staff/cards/c1/renew e mostra la nuova data', ...);
it('«Rinnova» non c\'è per una tessera bloccata o in attesa', ...);
// forms.test.tsx
it('la schermata finale del nuovo cliente mostra «Tessera valida fino al 13/12/2027»', ...);
it('la tessera stampata ha nome, cognome, data di nascita e codice, e nessun QR', ...);
it('nessun testo chiede di verificare o portare un documento', ...); // nessun /document/i nei testi delle schermate
```

- [ ] **Step 2: Esegui:** `npm test -w @palle/frontend` → FAIL sui nuovi.

- [ ] **Step 3: Implementa**
  - Messaggi: `errors.CARD_EXPIRED` «Tessera scaduta: rinnovala in reception per prenotare.» / «Card expired: renew it
    at reception to book.». `errors.CARD_EXPIRES_BEFORE_SLOT` «La tua tessera scade il {{validUntil}}: non puoi
    prenotare una partita dopo quella data.» / «Your card expires on {{validUntil}}: you can't book a match after that
    date.».
  - `errorMessage` formatta i dettagli con `createFormatters(i18n.language)` e `centsToEuroText`.
  - `StatusSection`: numero, scadenza, avviso a 30 giorni, messaggio di scaduta.
  - `CustomerPage` e `CardDialogs`: scadenza e pulsante «Rinnova» (solo admin, solo tessera `active`), con
    `ConfirmDialog`. Il testo spiega la nuova fine prima della conferma.
  - `NewCustomerPage`: scadenza nella schermata finale.
  - `CardPrintPage`: niente QR, aggiunge la data di nascita. Nessuna email e nessuna scadenza sulla tessera.
  - Testi che chiedono il documento: cercali con `grep -rni "document" apps/frontend/src/i18n` e toglili da tutte le
    lingue (con `registration` spento non si vedono comunque; il testo esce lo stesso, come vuole la spec).

- [ ] **Step 4: Esegui:** `npm test -w @palle/frontend` e `npm run typecheck` → PASS.

- [ ] **Step 5: Commit:** `feat(tessere): scadenza e rinnovo nelle schermate, stampa senza QR`

---

### Task 7: Blocco al secondo strike cancella le prenotazioni future non pagate (M6)

**Files:**
- Create: `apps/backend/src/modules/strikes/block.ts`, `apps/backend/src/modules/strikes/block.test.ts`
- Modify: `modules/strikes/service.ts` (`afterStrikeAdded`), `modules/strikes/end-of-slot.ts`,
  `modules/payments/service.ts` (`voidPayment`), `domain/outbox.ts`, `modules/customers/queries.ts`,
  `modules/bookings/queries.ts` (dettaglio), frontend `lib/types.ts`, `pages/area/BookingsSection.tsx`,
  `pages/staff/BookingDetailDialog.tsx`, locale
- Test: `block.test.ts`, `pages/area.test.tsx`

**Interfaces:**
- Produces:
  - `cancelFutureUnpaidOnBlock(trx: Trx, actor: Actor, customerId: string, now: Date): Promise<string[]>` (id
    cancellati, vuoto se il cliente non è bloccato);
  - `afterStrikeAdded(trx, actor: Actor, customerId, strikeId, bookingId, now)`, con `actor` nuovo come secondo
    parametro, restituisce anche `cancelledBookingIds: string[]`;
  - `cancel_reason = 'strike_blocked'`; `TEMPLATES.bookingsCancelledOnBlock = 'bookings.cancelled_on_block'`;
  - `CustomerBookingView.cancelReason: string | null`; il dettaglio staff della prenotazione espone `cancelReason`.

- [ ] **Step 1: Test (`block.test.ts`)**

```ts
it('il secondo strike dal job di fine fascia cancella le future non pagate e lascia le pagate', ...);
  // 1 strike attivo; A futura 'due', B futura 'paid', C finita 'due' → processEndedSlots
  // C 'unpaid_strike'; A state 'cancelled', payment 'none', cancel_reason 'strike_blocked'; B invariata
it('con un solo strike non cancella nulla', ...);
it('una partita in corso non pagata non si cancella', ...);   // starts_at <= now < ends_at
it('lo strike manuale che porta a 2 cancella le future non pagate', ...);
it('l\'annullo di un pagamento che riattiva il secondo strike cancella le future non pagate', ...);
it('dopo «Salda tutto» il blocco cade ma le prenotazioni cancellate restano cancellate', ...);
it('scrive l\'audit bookings.cancelled_on_block con gli id', ...);
```

- [ ] **Step 2: Esegui:** `npm test -w @palle/backend -- src/modules/strikes/block.test.ts` → FAIL.

- [ ] **Step 3: Implementa `cancelFutureUnpaidOnBlock`**
  - Se `countActiveStrikes >= rules.strikeBlockThreshold`, porta a `cancelled`/`none` ogni prenotazione del cliente con
    `state 'active'`, `payment_state 'due'` e `starts_at > now`. Imposta `cancelled_at`,
    `cancelled_by = actorUserId(actor)` e `cancel_reason 'strike_blocked'`.
  - Poi l'audit e una notifica `bookingsCancelledOnBlock` con il numero di prenotazioni.
  - Il cliente è già bloccato dal chiamante. Il lock del campo non serve: l'uscita dallo stato `active` non rivaluta
    il vincolo EXCLUDE, come in `cancelBooking`.
  - Chiamala in `afterStrikeAdded`, quindi per gli strike manuali e per quelli del job (attore `SYSTEM_ACTOR`), e in
    `voidPayment` quando `restoredIds` non è vuoto e la prenotazione ha un cliente.

- [ ] **Step 4: Esegui:** `npm test -w @palle/backend` → PASS.

- [ ] **Step 5: Interfaccia: test e implementazione.** Nell'area la prenotazione cancellata con `strike_blocked` dice
  «Cancellata: con 2 strike non puoi prenotare» / «Cancelled: with 2 strikes you can't book». Il dettaglio staff mostra
  lo stesso motivo. Test in `area.test.tsx`.

- [ ] **Step 6: Esegui:** `npm test -w @palle/frontend` → PASS.

- [ ] **Step 7: Commit:** `feat(strike): al blocco si cancellano le prenotazioni future non pagate`

---

### Task 8: Avviso di pagamento (M4)

**Files:**
- Create: `apps/backend/src/db/migrations/0009_payment_reminder.sql`, `apps/backend/src/modules/payments/reminder.ts`,
  `apps/backend/src/modules/payments/reminder.test.ts`
- Modify: `db/database.ts`, `modules/payments/service.ts` (`registerPayment`, `settleAllDebts`),
  `modules/strikes/service.ts` (`waiveBookingDebtInTrx`), `modules/customers/queries.ts`,
  `modules/bookings/queries.ts` (`UnpaidEntry`), `http/routes/staff-customers.ts`; frontend `lib/types.ts`,
  `lib/staffTypes.ts`, `pages/area/StatusSection.tsx`, `pages/staff/UnpaidPage.tsx`, `pages/staff/CustomerPage.tsx`, locale
- Test: `reminder.test.ts`, `test/http/staff-customers.test.ts`, `pages/area.test.tsx`, `pages/staff/customer.test.tsx`

**Interfaces:**
- Produces:
  - Colonna `customers.payment_reminder_at timestamptz`.
  - `sendPaymentReminder(ctx, actor, customerId): Promise<{ remindedAt: string }>`.
  - `clearPaymentReminderIfSettled(trx: Kysely<Database>, customerId: string): Promise<void>`.
  - Rotta `POST /api/staff/customers/:id/payment-reminder` (accesso `admin`) → 200 `{ remindedAt }`.
  - `CustomerOverview.paymentReminder: { remindedAt: string; totalCents: number; bookings: Array<{ id: string; courtName: string; startsAt: string; priceCents: number }> } | null`.
  - `UnpaidEntry.remindedAt: string | null`.

- [ ] **Step 1: Migrazione**

```sql
-- Ultimo avviso di pagamento dell'admin, mostrato nell'area finché c'è un debito (spec allineamento §7.2).
ALTER TABLE customers ADD COLUMN payment_reminder_at timestamptz;
GRANT UPDATE (payment_reminder_at) ON customers TO palle_app;
```

- [ ] **Step 2: Test**

```ts
it('con un debito l\'avviso salva la data; premere di nuovo la aggiorna', ...);
it('senza debito è rifiutato con PAYMENT_NOT_DUE', ...);
it('solo l\'admin: la reception riceve FORBIDDEN', ...);
it('l\'overview riporta importo e prenotazioni interessate', ...);
it('dopo «Salda tutto» l\'avviso sparisce (payment_reminder_at nullo)', ...);
it('dopo il pagamento di una sola multa su due l\'avviso resta', ...);
it('il condono dell\'ultimo debito toglie l\'avviso', ...);
it('la lista dei non pagati riporta remindedAt per il cliente e null per le prenotazioni con etichetta', ...);
it('POST /api/staff/customers/:id/payment-reminder → 200 { remindedAt }', ...);
```

- [ ] **Step 3: Esegui** → FAIL.

- [ ] **Step 4: Implementa**
  - `sendPaymentReminder`: `requireAdmin` e lock del cliente. Rifiuta con `PAYMENT_NOT_DUE` se
    `getOpenDebt(...).totalCents === 0`. Scrive l'audit `customer.payment_reminded` con `{ totalCents }`.
  - `clearPaymentReminderIfSettled` azzera la data quando il debito aperto è 0. Va chiamata alla fine di
    `registerPayment`, `settleAllDebts` e `waiveBookingDebtInTrx`, quando c'è un cliente.
  - Nell'overview, `paymentReminder` è valorizzato solo se c'è la data e il debito aperto è maggiore di 0.

- [ ] **Step 5: Esegui:** `npm test -w @palle/backend` → PASS.

- [ ] **Step 6: Interfaccia: test e implementazione**
  - Area: riquadro in evidenza in cima con «Hai {{amount}} da pagare in reception: [prenotazioni]. Con 2 strike non
    potrai più prenotare.» / «You owe {{amount}}, to pay at reception: [bookings]. With 2 strikes you won't be able to
    book.». Le prenotazioni sono elencate come campo, data e ora.
  - `UnpaidPage` e `CustomerPage`: pulsante «Avvisa» (solo admin, solo righe con cliente) e «Avvisato il {{date}} alle
    {{time}}» / «Reminded on {{date}} at {{time}}».
  - Test: il riquadro compare con `paymentReminder` e non senza; «Avvisa» chiama la rotta e mostra la data.

- [ ] **Step 7: Esegui:** `npm test -w @palle/frontend` → PASS.

- [ ] **Step 8: Commit:** `feat(pagamenti): avviso di pagamento dell'admin nell'area del cliente`

---

### Task 9: Cancellazione e spostamento straordinari dell'admin, lato server (M7)

**Files:**
- Create: `apps/backend/src/db/migrations/0010_admin_interventions.sql`,
  `apps/backend/src/modules/bookings/admin-interventions.ts`,
  `apps/backend/src/modules/bookings/admin-interventions.test.ts`,
  `apps/backend/src/modules/bookings/cancellation-kind.ts`
- Modify: `db/database.ts`, `domain/outbox.ts`, `modules/bookings/cancel.ts`, `modules/bookings/queries.ts`
  (`getBookingWithPayments`), `modules/customers/queries.ts` (`listCustomerBookings`),
  `packages/shared/src/schemas/api.ts`, `http/routes/staff-bookings.ts`
- Test: `admin-interventions.test.ts`, `test/http/staff-bookings.test.ts`

**Interfaces:**
- Consumes: `assertCardCoversSlot` (Task 5); `findSlot`, `localDateOf` da `@palle/shared`; `lockCourtForBooking`,
  `hasOverlappingClosure`, `withBookingConstraints`.
- Produces:
  - Colonna `bookings.cancel_note text` (1–500). Tabella `booking_moves(id, booking_id, from_court_id, from_starts_at,
    from_ends_at, to_court_id, to_starts_at, to_ends_at, reason, moved_by, moved_at)`.
  - `adminCancelBooking(ctx, actor, input: { bookingId: string; reason: string }): Promise<Booking>`.
  - `adminMoveBooking(ctx, actor, input: { bookingId: string; courtId: string; startsAt: Date; reason: string }): Promise<Booking>`.
  - `cancellationKindFor(booking: Booking, movedByAdmin: boolean, now: Date, rules: BookingRules): CancellationKind`
    in `cancellation-kind.ts`, usata da `cancelBooking` e da `listCustomerBookings`.
  - `cancel_reason = 'admin_cancelled'`. `TEMPLATES.bookingCancelledByAdmin = 'booking.cancelled_by_admin'`,
    `TEMPLATES.bookingMovedByAdmin = 'booking.moved_by_admin'`.
  - `adminMoveRequestSchema = bookingRequestSchema.extend({ reason: z.string().trim().min(1).max(500) }).strict()`;
    la cancellazione usa `reasonRequestSchema`.
  - Rotte (accesso `admin`): `POST /api/staff/bookings/:id/admin-cancel` `{ reason }` e
    `POST /api/staff/bookings/:id/admin-move` `{ courtId, startsAt, reason }`, che restituiscono la prenotazione come
    le rotte vicine.
  - `CustomerBookingView` aggiunge `adminNote: string | null` e `adminMove: { reason: string; fromCourtName: string; fromStartsAt: string } | null`
    (l'ultimo spostamento). Il dettaglio staff aggiunge `cancelNote: string | null` e
    `moves: Array<{ fromCourtName: string; fromStartsAt: string; toCourtName: string; toStartsAt: string; reason: string; movedAt: string }>`.

- [ ] **Step 1: Migrazione**
  - `ALTER TABLE bookings ADD COLUMN cancel_note text CHECK (cancel_note IS NULL OR char_length(cancel_note) BETWEEN 1 AND 500)`.
  - `CREATE TABLE booking_moves` con le colonne sopra: `reason NOT NULL`, lunghezza 1–500, indice su
    `(booking_id, moved_at)`.
  - `GRANT SELECT, INSERT ON booking_moves`.
  - `GRANT UPDATE (cancel_note, court_id, starts_at, ends_at) ON bookings`.

  Lo spostamento dell'admin aggiorna la prenotazione sul posto, a differenza di quello del cliente (riga nuova con
  `rescheduled_from`). Così il pagamento, gli strike e lo storico restano attaccati alla stessa prenotazione.

- [ ] **Step 2: Test (`admin-interventions.test.ts`)**

```ts
// cancellazione straordinaria
it('a meno di 2 ore dall\'inizio cancella senza costi: cancelled/none, cancel_reason admin_cancelled, cancel_note = motivo', ...);
it('una prenotazione pagata finisce nei rimborsi: closure_cancelled/paid', ...);
it('dopo l\'inizio → CANCEL_NOT_ALLOWED', ...);
it('motivo vuoto → INVALID_INPUT; non admin → FORBIDDEN; prenotazione con etichetta → INVALID_STATE', ...);
it('non crea strike né debito: il job di fine fascia la ignora', ...);
// spostamento straordinario
it('ignora 2 ore, 14 giorni e limite di 3: sposta a 30 minuti dall\'inizio verso un giorno a 20 giorni', ...);
it('rispetta il campo occupato (SLOT_TAKEN) e le sovrapposizioni del cliente (CUSTOMER_OVERLAP), lasciando tutto com\'era', ...);
it('rispetta la scadenza della tessera (CARD_EXPIRES_BEFORE_SLOT) e le chiusure (COURT_CLOSED)', ...);
it('da Tennis 1 (60 min) a Calcio (90 min): la fine segue il campo nuovo, il prezzo resta quello originale', ...); // Review Focus
it('una prenotazione pagata si sposta e il pagamento resta valido (stesso id)', ...);
it('salva il movimento in booking_moves con il motivo', ...);
it('dopo l\'inizio, motivo vuoto, stesso campo e stessa ora → errori (MODIFY_NOT_ALLOWED, INVALID_INPUT)', ...);
// cancellazione del cliente dopo uno spostamento dell'admin
it('il cliente cancella gratis la prenotazione spostata a meno di 2 ore, purché prima dell\'inizio', ...);
it('listCustomerBookings riporta adminNote, adminMove e cancellation \'free\' per la prenotazione spostata', ...);
```

- [ ] **Step 3: Esegui:** `npm test -w @palle/backend -- src/modules/bookings/admin-interventions.test.ts` → FAIL.

- [ ] **Step 4: Implementa**
  - `adminCancelBooking`: `requireAdmin`, motivo 1–500, lock del cliente poi della prenotazione. Serve
    `customer_id` non nullo, `state 'active'` e `now < starts_at`. Esiti: `due` → `cancelled`/`none`; `paid` →
    `closure_cancelled`/`paid`; altro → `INVALID_STATE`. Poi l'audit `booking.admin_cancelled` con `reason` e la
    notifica.
  - `adminMoveBooking`: dentro `withBookingConstraints`.
    - Lock dei due campi in ordine di id, poi del cliente, poi della prenotazione.
    - Controlli sulla prenotazione: deve essere `standard`, `active`, non iniziata, con pagamento `due` o `paid`.
    - Controlli sullo slot di arrivo: campo attivo, slot sulla griglia (`findSlot`), nel futuro, nessuna chiusura,
      `assertCardCoversSlot`, diverso dalla posizione attuale.
    - Aggiorna `court_id`, `starts_at`, `ends_at` e `reminder_sent_at = null`.
    - Inserisce la riga in `booking_moves`, poi scrive l'audit `booking.admin_moved` e la notifica.
  - `cancellationKindFor`: con `movedByAdmin` → `'free'` se `now < starts_at`, altrimenti `'not_allowed'`; senza →
    `classifyCancellation`. `cancelBooking` la usa e legge `movedByAdmin` da `booking_moves`.
  - Query: `listCustomerBookings` e `getBookingWithPayments` con i campi nuovi.

- [ ] **Step 5: Test HTTP:** le due rotte rispondono 200 da admin, 403 dalla reception, 400 senza motivo.

- [ ] **Step 6: Esegui:** `npm test -w @palle/backend` → PASS.

- [ ] **Step 7: Commit:** `feat(prenotazioni): cancellazione e spostamento straordinari dell'admin`

---

### Task 10: Interventi straordinari nelle schermate (M7)

**Files:**
- Create: `apps/frontend/src/pages/staff/AdminMoveDialog.tsx`
- Modify: `lib/types.ts`, `lib/staffTypes.ts`, `lib/staffQueries.ts`, `pages/staff/BookingDetailDialog.tsx`,
  `pages/area/BookingsSection.tsx`, locale
- Test: `pages/staff/agenda.test.tsx` (o il test che apre `BookingDetailDialog`), `pages/area.test.tsx`

**Interfaces:**
- Consumes: le rotte e i campi del Task 9; la disponibilità che usa già `BookForCustomerDialog`.

- [ ] **Step 1: Test**

```ts
it('il dettaglio di una prenotazione cliente non iniziata offre «Cancellazione straordinaria» e «Sposta (straordinario)» all\'admin', ...);
it('la cancellazione straordinaria chiede il motivo e chiama admin-cancel con { reason }', ...);
it('lo spostamento straordinario sceglie giorno, campo e fascia libera, chiede il motivo e chiama admin-move', ...);
it('il dettaglio mostra «Cancellata dall\'ASD: motivo» e l\'elenco degli spostamenti', ...);
it('nell\'area: «Tennis 1 del 15/12/2026 alle 18:00 cancellata dall\'ASD: campo allagato»', ...);
it('nell\'area: la prenotazione spostata mostra il motivo e la posizione di prima, e «Cancella» gratuita', ...);
```

- [ ] **Step 2: Esegui** → FAIL.

- [ ] **Step 3: Implementa.**
  - `ReasonConfirmDialog` esistente per la cancellazione.
  - `AdminMoveDialog`: giorno con `DayPicker`, campo e fasce libere dalla stessa query di `BookForCustomerDialog`,
    senza il limite dei 14 giorni, poi il motivo.
  - Testi:
    - «{{court}} del {{date}} alle {{time}} cancellata dall'ASD: {{reason}}» / «{{court}} on {{date}} at {{time}}
      cancelled by the club: {{reason}}»;
    - «Spostata dall'ASD: {{reason}} (prima: {{court}} il {{date}} alle {{time}})» / «Moved by the club: {{reason}}
      (was: {{court}} on {{date}} at {{time}})».

  Interfaccia minima: la fase 2 la rifà con impeccable.

- [ ] **Step 4: Esegui:** `npm test -w @palle/frontend` → PASS.

- [ ] **Step 5: Commit:** `feat(interfaccia): cancellazione e spostamento straordinari nelle schermate`

---

### Task 11: Prenotazioni con etichetta: cambio prezzo, 0 €, cancellazione libera (E7)

**Files:**
- Create: `apps/backend/src/db/migrations/0011_booking_price_changes.sql`,
  `apps/backend/src/modules/bookings/price-change.ts`, `apps/backend/src/modules/bookings/price-change.test.ts`
- Modify: `db/database.ts`, `modules/bookings/cancellation-kind.ts`, `modules/bookings/queries.ts` (`listUnpaid`,
  `getBookingWithPayments`), `modules/strikes/end-of-slot.ts`, `packages/shared/src/schemas/api.ts`,
  `http/routes/staff-bookings.ts`; frontend `lib/staffTypes.ts`, `lib/staffQueries.ts`,
  `pages/staff/BookingDetailDialog.tsx`, `pages/staff/BookingBadges.tsx`, locale
- Test: `price-change.test.ts`, test di `cancelBooking`, test di `listUnpaid` e del job, `test/http/staff-bookings.test.ts`,
  `pages/staff/agenda.test.tsx`

**Interfaces:**
- Consumes: `cancellationKindFor` (Task 9).
- Produces:
  - Tabella `booking_price_changes(id, booking_id, old_price_cents, new_price_cents, note, changed_by, changed_at)`.
  - `changeBookingPrice(ctx, actor, input: { bookingId: string; priceCents: number; note: string }): Promise<Booking>`.
  - `bookingPriceChangeRequestSchema = z.object({ priceCents: z.number().int().min(0).max(10_000_000), note: z.string().trim().min(1).max(500) }).strict()`.
  - Rotta `PATCH /api/staff/bookings/:id/price` (accesso `admin`).
  - Dettaglio staff: `priceChanges: Array<{ oldPriceCents: number; newPriceCents: number; note: string; changedAt: string }>`.

- [ ] **Step 1: Migrazione:** tabella con `note NOT NULL` lunga 1–500, i due prezzi `integer` tra 0 e 10000000, indice
  su `(booking_id, changed_at)`. `GRANT SELECT, INSERT ON booking_price_changes`; `GRANT UPDATE (price_cents) ON bookings`.

- [ ] **Step 2: Test**

```ts
it('l\'admin cambia il prezzo di una prenotazione con etichetta non pagata e resta la traccia (vecchio, nuovo, data, nota)', ...);
it('senza nota → INVALID_INPUT; stesso prezzo → INVALID_INPUT; pagata → ALREADY_PAID; prenotazione di un cliente → INVALID_STATE; non admin → FORBIDDEN', ...);
it('una prenotazione con etichetta a 0 € finita non compare tra i non pagati e non genera l\'avviso al personale', ...);
it('portata a 0 € dopo la creazione esce dalla lista dei non pagati', ...);
it('a 0 € una prenotazione con etichetta finita resta senza strike', ...);
it('l\'admin cancella gratis una prenotazione con etichetta a 30 minuti dall\'inizio e anche in corso: cancelled/none', ...);
it('dopo la fine la cancellazione è CANCEL_NOT_ALLOWED', ...);
it('una prenotazione con etichetta con prezzo, finita e non pagata, compare tra i non pagati come oggi', ...);
it('PATCH /api/staff/bookings/:id/price → 200 da admin; il dettaglio riporta priceChanges', ...);
```

- [ ] **Step 3: Esegui** → FAIL.

- [ ] **Step 4: Implementa**
  - `changeBookingPrice`: `requireAdmin`. Lock del campo poi della prenotazione (come `registerPayment`). Servono
    `customer_id` nullo, `state 'active'` e `payment_state 'due'`. Aggiorna `price_cents`, inserisce la traccia e
    scrive l'audit `booking.price_changed`.
  - `cancellationKindFor`: con `customer_id` nullo → `'free'` se `now < ends_at`, altrimenti `'not_allowed'`. Il ramo
    `paid` di `cancelBooking` registra il rimborso come oggi.
  - `price_cents > 0` nei criteri di `listUnpaid`, dell'avviso al personale per le prenotazioni speciali non pagate e
    dei candidati del job di fine fascia.

- [ ] **Step 5: Esegui:** `npm test -w @palle/backend` → PASS.

- [ ] **Step 6: Interfaccia: test e implementazione**
  - `BookingDetailDialog`, per le prenotazioni con etichetta non pagate: «Cambia prezzo» con importo e nota
    obbligatoria, poi l'elenco «Cambi di prezzo»: «18,00 € → 25,00 € il 14/12/2026 alle 10:30: nota» / «€18.00 →
    €25.00 on 14/12/2026 at 10:30: note».
  - `BookingBadges` non mostra «da pagare» per 0 €.

- [ ] **Step 7: Esegui:** `npm test -w @palle/frontend` → PASS.

- [ ] **Step 8: Commit:** `feat(prenotazioni): prezzo modificabile con traccia e cancellazione libera per le etichette`

---

### Task 12: Cancellazione dell'account rifiutata con un debito aperto

**Files:**
- Modify: `modules/account-deletion/service.ts`, `domain/errors.ts`, `http/errors.ts`, `packages/shared/src/schemas/api.ts`
  (`DeletionOutcome`), i test della cancellazione, frontend `pages/area/DeleteAccountSection.tsx`, locale
- Test: `account-deletion/service.test.ts` (o il test esistente), `test/http/me.test.ts`, `pages/delete-account.test.tsx`

**Interfaces:**
- Consumes: `deletionDebtCents` (invariata); `errorMessage` con `details.openDebtCents` (Task 6).
- Produces: codice `OPEN_DEBT` → 409 con `details: { openDebtCents }`; `DeletionOutcome = { status: 'anonymized' }`.

- [ ] **Step 1: Test**

```ts
it('con un debito aperto la richiesta è rifiutata con OPEN_DEBT e l\'importo; lo stato resta active', ...);
it('con una partita iniziata e non pagata il rifiuto conta anche quella', ...);
it('senza debito anonimizza subito come oggi', ...);
it('un cliente già in deletion_pending (fixture) viene anonimizzato dal job al saldo e può ritirare la richiesta', ...);
// frontend
it('il rifiuto mostra «Non puoi cancellare l\'account: hai 18,00 € da pagare in reception.»', ...);
```

- [ ] **Step 2: Esegui** → FAIL.

- [ ] **Step 3: Implementa**
  - In `requestAccountDeletion`, con `openDebtCents > 0` → `DomainError('OPEN_DEBT', …, { openDebtCents })`. Il ramo
    `deletion_pending` sparisce. Restano il job, il ritiro e la vista di chi è già in attesa.
  - I test esistenti che creavano l'attesa con la richiesta la creano con `insertCustomer(db, { status: 'deletion_pending' })`.
  - Messaggio `errors.OPEN_DEBT`: «Non puoi cancellare l'account: hai {{amount}} da pagare in reception.» / «You can't
    delete your account: you owe {{amount}}, to pay at reception.».

- [ ] **Step 4: Esegui:** `npm test -w @palle/backend` e `npm test -w @palle/frontend` → PASS.

- [ ] **Step 5: Commit:** `feat(account): cancellazione rifiutata finché c'è un debito`

---

### Task 13: E2E con le funzioni spente

**Files:**
- Modify: `e2e/helpers/fixture-data.ts`, `e2e/helpers/prepare-data.ts`, `e2e/helpers/ui.ts`,
  `e2e/tests/full-journey.spec.ts`, `e2e/tests/unpaid-strike.spec.ts`, `e2e/tests/board-privacy.spec.ts`,
  `e2e/playwright.config.ts`

**Interfaces:**
- Consumes: tutto quanto sopra, con lo stack Docker avviato senza `FEATURES` (tutte spente).
- Produces: variabili `E2E_ADMIN_EMAIL` ed `E2E_ADMIN_PASSWORD`, documentate nel Task 14.

- [ ] **Step 1: Prepara i dati senza reception**
  - `prepare-data.ts` non crea più l'account reception. Lavora come admin (cercato per ruolo) e verifica che il suo
    login sia `E2E_ADMIN_EMAIL`; altrimenti si ferma con un messaggio che rimanda a `admin:set-email`.
  - Il cliente nasce con `createCustomerInPresence` e ha `privacy_read_at` impostato. Il percorso completo crea il suo
    cliente dall'interfaccia.
  - `ui.ts` usa l'etichetta «Email».

- [ ] **Step 2: Riscrivi lo scenario 2**, «cliente creato al gabbiotto, primo accesso, privacy, prenotazione,
  pagamento»:
  - l'admin (contesto desktop) crea il cliente da «Nuovo cliente» e legge la password temporanea e la scadenza;
  - il cliente (mobile) accede, cambia la password, preme «Ho letto» e prenota dalla bacheca;
  - l'admin registra il pagamento.

  Aggiorna il commento di `playwright.config.ts` sul limite delle registrazioni.

- [ ] **Step 3: Scenario 3 e scenario 1.** Nello scenario 3 entra l'admin invece della reception. Nello scenario 1
  aggiungi: «il fondo della bacheca ha il link Privacy e nessun link Registrati».

- [ ] **Step 4: Esegui**, con lo stack avviato come in `docs/operations.md` e le due variabili impostate:
  `npm run e2e` → PASS.

- [ ] **Step 5: Commit:** `test(e2e): percorsi con le funzioni spente e l'admin unico`

---

### Task 14: Documenti

**Files:**
- Modify: `docs/guida-admin.md`, `docs/guida-reception.md`, `docs/operations.md`, `docs/checklist-rilascio.md`,
  `docs/proposte-per-cliente.md`

- [ ] **Step 1: `guida-admin.md`**
  - Assorbe i compiti della reception: nuovo cliente, stampa, attivazione, pagamenti, «Salda tutto», rimborsi.
  - Aggiunge: rinnovo della tessera, «Avvisa», cancellazione e spostamento straordinari, cambio del prezzo delle
    prenotazioni con etichetta, accesso con email.
  - Toglie ogni verifica del documento.

- [ ] **Step 2: `guida-reception.md`:** in testa, «Valida solo con l'interruttore `reception` acceso
  (`docs/operations.md`)».

- [ ] **Step 3: `operations.md`**
  - Sezione «Interruttori delle funzioni»: `FEATURES`, tabella nome → funzione → effetto, «vuoto = tutte spente»,
    riavvio del backend dopo una modifica.
  - Passaggio dell'aggiornamento: `npm run admin:set-email -w @palle/backend` (o il comando equivalente nel container,
    sullo stesso modello di `admin:create`), da lanciare una volta.
  - `admin:create` ora chiede l'email.
  - Variabili `E2E_ADMIN_EMAIL` ed `E2E_ADMIN_PASSWORD`.

- [ ] **Step 4: `checklist-rilascio.md`**
  - Tolta la rilettura di tedesco e francese. La voce sulla privacy l'ha aggiunta il Task 4.
  - Aggiunte: «[ ] `FEATURES` vuota, salvo funzioni concordate col cliente» e «[ ] l'admin accede con la sua email
    (`admin:set-email` eseguito)».

- [ ] **Step 5: `proposte-per-cliente.md`**
  - «Chiusura dei campi»: senza i rimborsi, che restano accesi.
  - Ogni funzione nascosta indica il suo nome in `FEATURES`.

- [ ] **Step 6: Verifica finale:** `npm run verify` → tutto verde.

- [ ] **Step 7: Commit:** `docs: guide, operazioni e checklist per l'allineamento alle specifiche`
