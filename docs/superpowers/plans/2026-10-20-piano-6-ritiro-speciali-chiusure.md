# Piano 6 — Ritiro degli eventi speciali e chiusure su più giorni

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ogni prenotazione è standard (con cliente): spariscono prenotazioni speciali e serie ricorrenti dall'interfaccia al database, e la reception può chiudere un campo per più giorni.

**Architecture:**
- Si tolgono prima le rotte e il dominio che scrivono speciali e serie, poi una migrazione 0007 elimina le colonne `kind`, `label`, `series_id` e la tabella `booking_series`, ricreando a mano i vincoli che PostgreSQL elimina con le colonne.
- Il frontend perde la pagina e i campi relativi.
- La chiusura su più giorni è solo una modifica del modulo `ClosurePage`: il server accetta già qualsiasi intervallo.

**Tech Stack:** TypeScript, Fastify 5, Kysely 0.29, PostgreSQL 18 (Testcontainers nei test), React 19, Vitest 5, Testing Library.

**Spec:** `docs/superpowers/specs/2026-10-20-eventi-chiusure-restyling-design.md` (Parte A). Spec di base: `docs/superpowers/specs/2026-10-13-palle-girate-design.md`.

## Global Constraints

- Branch `debug/2026-10-20`, solo commit locali: niente push.
- Le migrazioni già applicate (0001–0006) non si modificano. Si aggiunge solo `0007_retire_special_bookings.sql`.
- La 0007 non cancella né converte dati: se trova righe speciali o serie si ferma con un errore chiaro.
- I nomi dei vincoli `bookings_court_no_overlap` e `bookings_customer_no_overlap` restano identici, perché `modules/bookings/constraints.ts` li riconosce per nome.
- Gli errori di dominio restano `SLOT_TAKEN` e `CUSTOMER_OVERLAP`.
- Il gestionale resta solo in italiano (`staff.json`).
- `price_note` resta: non è nella lista delle cose da togliere.
- A fine piano `npm run verify` è verde e `npm run smoke` passa (Docker Desktop acceso).
- Messaggi di commit in italiano, stile `tipo(ambito): descrizione`, chiusi da `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Database di sviluppo con dati speciali:** la 0007 deve fallire con un messaggio che dica cosa fare (README), senza lasciare lo schema a metà. È una sola transazione: il migratore Kysely esegue ogni file in transazione su PostgreSQL. Test nel Task 2.
2. **Vincolo per cliente perso in silenzio:** dopo la 0007, due prenotazioni attive sovrapposte dello stesso cliente su campi diversi devono dare ancora `CUSTOMER_OVERLAP`. Test nel Task 2 (schema) e nel Task 1 (rotta, invariato).
3. **Doppia prenotazione dello stesso campo dopo la migrazione:** i test di concorrenza esistenti (`test/concurrency/booking-race.test.ts`) devono passare invariati. Verifica nel Task 2.
4. **Chiusura a cavallo del cambio dell'ora (domenica 25 ottobre 2026):** con «Giornate intere» dal 24 al 26 ottobre, gli istanti inviati sono `2026-10-24T06:00:00.000Z` e `2026-10-26T22:00:00.000Z`. Test nel Task 4.
5. **Indirizzi vecchi:** `/gestionale/evento-speciale` porta alla bacheca (rotta `*` → `/`) e non a una pagina rotta. Le tre rotte API rimosse rispondono 404. Test nei Task 1 e 3.

---

### Task 1: Togliere rotte, schemi e dominio di speciali e serie (backend)

**Files:**
- Delete: `apps/backend/src/modules/bookings/special.ts`, `special.test.ts`, `series.ts`, `series.test.ts`
- Modify: `apps/backend/src/http/routes/staff-bookings.ts` (togliere le righe 34–48: speciale, anteprima e creazione serie, più gli import)
- Modify: `packages/shared/src/schemas/api.ts` (togliere `specialBookingRequestSchema` e `seriesRequestSchema`, righe 29–46 circa, e i loro export)
- Modify: `apps/backend/src/modules/strikes/end-of-slot.ts` (togliere `alertUnpaidSpecials`, il campo `unpaidSpecialAlerts` e la condizione `customer_id is not null`)
- Modify: `apps/backend/src/domain/outbox.ts` (togliere `staffSpecialUnpaid`)
- Modify: `apps/backend/src/http/dto.ts` (togliere `label`, `kind`, `seriesId`; `customerId: string`)
- Modify: `apps/backend/src/modules/bookings/queries.ts` e `apps/backend/src/modules/customers/queries.ts` (togliere `kind` e `label` dalle righe restituite)
- Modify: `apps/backend/src/modules/bookings/cancel.ts:25`, `modify.ts:25` (togliere i controlli su `kind`)
- Test: `apps/backend/test/http/staff-bookings.test.ts`, `src/modules/strikes/end-of-slot.test.ts`, `src/modules/payments/service.test.ts:234`, `test/concurrency/strike-race.test.ts:26`, `src/modules/bookings/queries.test.ts`, `src/modules/board/service.test.ts:19`, `test/http/public.test.ts:15`

**Interfaces:**
- Produces:
  - `EndOfSlotResult = { strikesAssigned: number; failedBookingIds: string[]; failures: { bookingId: string; error: string }[] }`;
  - `BookingDto` senza `label`, `kind` e `seriesId`, e con `customerId: string`;
  - le righe dell'agenda e dei non pagati in `bookings/queries.ts` senza `kind` e `label`;
  - le prenotazioni del cliente in `customers/queries.ts` senza `kind`.
- In questo task il database ha ancora le colonne: `standard.ts` e `modify.ts` continuano a inserire `kind: 'standard'`, che sparirà nel Task 2.

- [ ] **Step 1: Scrivere il test che fallisce**

In `staff-bookings.test.ts` sostituire il test «speciale con etichetta, serie con anteprima dei conflitti, chiusura con rimborsi» con due test:
- «le rotte degli eventi speciali e delle serie non esistono più»:
  ```ts
  for (const url of ['/api/staff/bookings/special', '/api/staff/series/preview', '/api/staff/series']) {
    expect((await call('POST', url, {})).statusCode).toBe(404);
  }
  ```
- «chiusura con rimborsi»: la parte di chiusura del vecchio test, con le prenotazioni preparate tramite `POST /api/staff/bookings` per un cliente invece che con speciali.

In `end-of-slot.test.ts`:
- togliere il test dell'avviso agli speciali (righe ~40–53);
- nelle asserzioni `toEqual` restanti togliere `unpaidSpecialAlerts`. Stessa modifica in `payments/service.test.ts:234` e `strike-race.test.ts:26`.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/backend -- test/http/staff-bookings.test.ts src/modules/strikes/end-of-slot.test.ts`
Expected: FAIL. Le rotte rispondono 400 (corpo non valido) invece di 404, e il risultato del job contiene ancora `unpaidSpecialAlerts`.

- [ ] **Step 3: Togliere il codice**
- Cancellare i quattro file di `special` e `series`, le rotte, gli schemi condivisi, l'avviso, il template, i campi del DTO e quelli delle query, e i controlli `kind !== 'standard'` in `cancel.ts` e `modify.ts`. Un cliente cancella o modifica solo le sue prenotazioni: resta il controllo `customer_id`.
- Nei test che preparavano prenotazioni con `label` senza cliente (`queries.test.ts:13-17`, `board/service.test.ts:19`, `public.test.ts:15`), usare un cliente (`insertCustomer`) e confrontare `customerName`.
- `queries.test.ts:14` (`kind: 'special'`) va riscritto come prenotazione standard di un altro cliente.

- [ ] **Step 4: Eseguire i test del backend e il typecheck**

Run: `npm test -w @palle/backend && npm run typecheck -w @palle/backend && npm run typecheck -w @palle/shared --if-present`
Expected: tutto PASS. Gli errori di tipo nel frontend sui campi rimossi sono attesi: li sistema il Task 3.

- [ ] **Step 5: Commit**

```bash
git add -A apps/backend packages/shared
git commit -m "refactor(backend): ritirate prenotazioni speciali e serie ricorrenti"
```

---

### Task 2: Migrazione 0007 e tipi del database

**Files:**
- Create: `apps/backend/src/db/migrations/0007_retire_special_bookings.sql`
- Modify: `apps/backend/src/db/database.ts:109-135,224` (togliere `BookingKind`, `BookingSeriesTable`, `label`, `kind`, `series_id` e `booking_series`; `customer_id: string`)
- Modify: `apps/backend/test/helpers/fixtures.ts:89-120` (`BookingRowOptions` senza `label` e `kind`; `customerId` obbligatorio)
- Modify: `apps/backend/src/modules/bookings/standard.ts:75`, `modify.ts:47` (togliere `kind: 'standard'` dagli insert)
- Modify: ogni test che passa `kind:` o `label:` agli insert (`standard.test.ts:24,90`, `account-deletion/service.test.ts:320`, `test/concurrency/closure-race.test.ts:42` e gli altri che il typecheck segnala)
- Modify: `README.md` (sezione sviluppo: che cosa fare se la 0007 si ferma)
- Modify: `apps/backend/src/db/migrate.ts` (`migrateUpTo`), `apps/backend/test/helpers/db.ts` (`createEmptyDatabase`)
- Test: `apps/backend/src/db/schema-bookings.test.ts`, Create: `apps/backend/src/db/migration-0007.test.ts`

**Interfaces:**
- Consumes: il Task 1, cioè nessun codice che legge o scrive `kind`, `label`, `series_id` o `booking_series`.
- Produces: `BookingsTable.customer_id: string`; `insertBookingRow(db, { customerId: string, startsAt, courtName?, minutes?, state?, paymentState?, priceCents? })`.

- [ ] **Step 1: Scrivere i test che falliscono**

In `schema-bookings.test.ts`:
- togliere «le prenotazioni speciali dello stesso cliente possono sovrapporsi»;
- sostituire «una prenotazione standard richiede un cliente…» con «una prenotazione senza cliente viene rifiutata»: un insert con `customer_id: null` dà `23502`;
- aggiungere «dopo la 0007 esistono ancora i vincoli delle priorità assolute»:
  ```ts
  const names = await sql<{ conname: string }>`
    SELECT conname FROM pg_constraint WHERE conrelid = 'bookings'::regclass ORDER BY conname`.execute(ownerDb);
  expect(names.rows.map((r) => r.conname)).toEqual(expect.arrayContaining([
    'bookings_court_no_overlap', 'bookings_customer_no_overlap', 'bookings_state_payment', 'bookings_valid_period',
  ]));
  ```
- in un file nuovo `src/db/migration-0007.test.ts`, il test «la 0007 si ferma se trova prenotazioni speciali e non tocca lo schema»:
  1. `createEmptyDatabase()` (helper nuovo, vedi sotto);
  2. `migrateUpTo(db, '0006_cleanup_grants')`, poi `seedInitialData(db)`;
  3. inserire con SQL grezzo una prenotazione `kind = 'special'`, `label = 'x'`, `customer_id = NULL` su un campo del seed;
  4. `await expect(migrateToLatest(db)).rejects.toThrow(/0007.*prenotazioni speciali/s)`;
  5. la colonna `bookings.kind` esiste ancora (`information_schema.columns`);
  6. un secondo test, «senza dati speciali la 0007 passa», ripete i passi 1–2 e poi `migrateToLatest` va a buon fine.

Helper nuovi:
- `migrateUpTo(db: Kysely<any>, name: string): Promise<string[]>` in `src/db/migrate.ts`, come `migrateToLatest` ma con `migrator.migrateTo(name)`;
- `createEmptyDatabase(): Promise<TestDatabase>` in `test/helpers/db.ts`, come `createTestDatabase` ma con `TEMPLATE template0`. Il ruolo `palle_app` esiste già nel cluster, creato dal global setup.

Il test esistente «lo stesso cliente non può avere prenotazioni standard sovrapposte su campi diversi» resta così com'è: è il test della regressione da evitare.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/backend -- src/db/schema-bookings.test.ts`
Expected: FAIL. L'insert senza cliente dà `23514` e non `23502`, e la migrazione non si ferma.

- [ ] **Step 3: Scrivere `0007_retire_special_bookings.sql`**

Contenuto, nell'ordine:
1. Un blocco `DO $$ … $$` che fa `RAISE EXCEPTION` se `EXISTS (SELECT 1 FROM bookings WHERE kind <> 'standard')` oppure `EXISTS (SELECT 1 FROM booking_series)`. Testo del messaggio: `0007: esistono prenotazioni speciali o serie ricorrenti. Vedi README, «Database di sviluppo e migrazione 0007».`
2. `ALTER TABLE bookings DROP CONSTRAINT bookings_customer_no_overlap, DROP CONSTRAINT bookings_owner;`
3. `ALTER TABLE bookings DROP COLUMN series_id, DROP COLUMN label, DROP COLUMN kind;`
4. `ALTER TABLE bookings ALTER COLUMN customer_id SET NOT NULL;`
5. Ricreare `bookings_customer_no_overlap` con la stessa definizione della 0002 e la condizione `WHERE (state = 'active')`.
6. `REVOKE ALL ON booking_series FROM palle_app; DROP TABLE booking_series;`

- [ ] **Step 4: Aggiornare i tipi, le fixture, gli insert e i test che il typecheck segnala**

Togliere i rami ormai morti sul cliente nullo dove `customer_id` è diventato `string` (per esempio `if (!c.customer_id) continue;` in `end-of-slot.ts`): ESLint con `no-unnecessary-condition` li segnalerebbe.

- [ ] **Step 5: Scrivere la sezione del README**

Titolo: «Database di sviluppo e migrazione 0007». Spiega che la 0007 ritira le prenotazioni speciali e si ferma se il database di sviluppo ne contiene. Rimedio, **solo sul computer di sviluppo**:
1. `docker compose down -v`. È l'unico caso in cui il README permette `-v`: cancella tutti i dati di **quel** database. Dirlo in grassetto vicino all'avvertenza già presente alla riga 43.
2. `docker compose up -d --build`.
3. `docker compose exec backend npm run admin:create`.

In produzione la procedura non serve: non ci sono dati speciali, perché l'app non è mai stata installata.

- [ ] **Step 6: Eseguire tutti i test del backend, compresi quelli di concorrenza**

Run: `npm test -w @palle/backend && npm run typecheck -w @palle/backend && npm run lint`
Expected: PASS, compresi `booking-race.test.ts` e il test del vincolo per cliente.

- [ ] **Step 7: Commit**

```bash
git add -A apps/backend README.md
git commit -m "feat(db): migrazione 0007, tolte le colonne degli eventi speciali"
```

---

### Task 3: Togliere gli eventi speciali dal frontend

**Files:**
- Delete: `apps/frontend/src/pages/staff/SpecialEventPage.tsx`
- Modify: `apps/frontend/src/router.tsx` (togliere l'import e la rotta `evento-speciale`)
- Modify: `apps/frontend/src/pages/staff/StaffLayout.tsx:10` (togliere la voce del menu)
- Modify: `apps/frontend/src/lib/staffTypes.ts` (togliere `BookingKind`, `kind` e `label`; `customerId: string` in `AgendaEntry`, `UnpaidEntry`, `RefundDue` e `BookingDetail.booking`), `apps/frontend/src/lib/types.ts:42` (togliere `kind` da `CustomerBooking`)
- Modify: `AgendaPage.tsx` (`whoOf` usa solo `customerName`), `BookingDetailDialog.tsx:65-75` (togliere la riga «Tipo» e il ramo `label`), `ClosureFollowUp.tsx:32` (sempre `CustomerLink`), `UnpaidPage.tsx` (stessa pulizia), `pages/area/BookingsSection.tsx:87` (togliere `b.kind === 'standard' &&`)
- Modify: `apps/frontend/src/i18n/locales/it/staff.json` (togliere `nav.special`, `booking.kind`, `detail.kind` e il blocco `special`) e `i18n/locales.test.ts:93`
- Test: `pages/staff/forms.test.tsx` (togliere il `describe('gestionale: evento speciale')`), `agenda.test.tsx`, `admin.test.tsx`, `board.test.tsx`, fixture in `src/test/`

**Interfaces:**
- Consumes: le risposte dell'API del Task 1, senza `kind`, `label` e `seriesId`.

- [ ] **Step 1: Aggiornare i test perché descrivano il nuovo comportamento**
- **Menu del personale** in `agenda.test.tsx:26` e `admin.test.tsx:33`: `['Agenda', 'Cerca cliente', 'Nuovo cliente', 'Chiudi campo', 'Non pagate', 'Rimborsi', 'Richieste dei clienti']`.
- **Nuovo test in `forms.test.tsx`,** «il vecchio indirizzo dell'evento speciale porta alla bacheca»: `renderApp('/gestionale/evento-speciale')` → la rotta `*` reindirizza a `/` e compare l'intestazione «Campi liberi».
- **Fixture:** togliere `label`, `kind` e `seriesId` (`agenda.test.tsx:49-50,136`, `admin.test.tsx:270`, `board.test.tsx:16-18`, `forms.test.tsx:352`). In `forms.test.tsx:365` la seconda prenotazione annullata diventa di un cliente; il controllo «senza link» si toglie.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend`
Expected: FAIL sul menu (c'è ancora «Evento speciale»).

- [ ] **Step 3: Togliere pagina, rotta, voce, tipi, testi e rami `label`/`kind`**

- [ ] **Step 4: Eseguire test, typecheck e lint**

Run: `npm test -w @palle/frontend && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A apps/frontend
git commit -m "refactor(frontend): tolta la pagina Evento speciale e i campi relativi"
```

---

### Task 4: Chiusura di un campo su più giorni

**Files:**
- Modify: `apps/frontend/src/pages/staff/ClosurePage.tsx` (`ClosureForm`)
- Modify: `apps/frontend/src/i18n/locales/it/staff.json` (blocco `closure`)
- Test: `apps/frontend/src/pages/staff/forms.test.tsx` (`describe('gestionale: chiudi campo')`)

**Interfaces:**
- Consumes:
  - `usePublicInfo()` da `lib/queries` per `hours.open` e `hours.close`;
  - `localDateTime(date, time)` da `@palle/shared`;
  - `POST /api/staff/closures { courtId, startsAt, endsAt, reason }`, invariato.

**Testi nuovi o cambiati in `staff.json` → `closure`:**
- `dayFrom`: «Dal giorno»; `dayTo`: «Al giorno»;
- `wholeDays`: «Giornate intere (dall'apertura alla chiusura)»;
- `from`: «Dalle ore (primo giorno)»; `to`: «Alle ore (ultimo giorno)»;
- `dayToInvalid`: «L'ultimo giorno non può essere prima del primo.»;
- `days`: «Giorni: {{count}}».
- `day` si toglie.

- [ ] **Step 1: Scrivere i test che falliscono**

Riscrivere `fill(user, opts)` così: sceglie il campo, scrive «Dal giorno» e «Al giorno», lascia attiva «Giornate intere» oppure la disattiva e scrive le ore, poi scrive il motivo. Test:
- **«di default chiude giornate intere: dall'apertura del primo giorno alla chiusura dell'ultimo».** Dal 2026-10-21 al 2026-10-22 → POST con `startsAt: rome('2026-10-21','08:00')`, `endsAt: rome('2026-10-22','23:00')`. La conferma mostra «Giorni: 2».
- **«a cavallo del cambio dell'ora».** Dal 2026-10-24 al 2026-10-26 → `startsAt '2026-10-24T06:00:00.000Z'`, `endsAt '2026-10-26T22:00:00.000Z'`, «Giorni: 3».
- **«senza giornate intere usa le ore: dalle sul primo giorno, alle sull'ultimo».** Dal 2026-10-21 10:00 al 2026-10-23 12:00 → istanti corrispondenti.
- **«un giorno solo con le ore funziona come prima».** È il test «avvisa che le prenotazioni coinvolte…» adattato, che deve continuare a passare con gli stessi testi di esito.
- **«l'ultimo giorno prima del primo è rifiutato senza conferma».** Messaggio `dayToInvalid` sul campo «Al giorno», nessun dialogo e nessun POST.
- **Il test esistente «non accetta una fine che non segue l'inizio»** si adatta: stesso giorno, ore 10:00 → 09:00, con «Giornate intere» disattivata.
- **«segnala i campi mancanti»:** con «Giornate intere» attiva, mancano solo il motivo (e il giorno se svuotato). Le ore non compaiono.

- [ ] **Step 2: Eseguire i test e verificare che falliscano**

Run: `npm test -w @palle/frontend -- src/pages/staff/forms.test.tsx`
Expected: FAIL (non trovano «Dal giorno»).

- [ ] **Step 3: Implementare il modulo**
- **Stato iniziale:** `dayFrom` e `dayTo` = oggi (Roma), `wholeDays` = `true`.
- **Precompilazione:** quando cambia `dayFrom` e `dayTo` è vuoto o precedente, `dayTo` prende lo stesso valore.
- **Calcolo degli istanti:** `startsAt = localDateTime(dayFrom, wholeDays ? hours.open : from)` e `endsAt = localDateTime(dayTo, wholeDays ? hours.close : to)`.
- **Numero di giorni:** si calcola dalle date locali, con la differenza in giorni di calendario più 1, non dai millisecondi, perché il cambio dell'ora sposterebbe il conto.
- **Ordine dei controlli:**
  1. campi mancanti;
  2. `dayTo < dayFrom` → `dayToInvalid` su «Al giorno»;
  3. `endsAt <= startsAt` → `toInvalid` su «Alle ore».
- **Conferma:** la riga «Quando» mostra `{giorno inizio}, {ora}` – `{giorno fine}, {ora}`, poi «Giorni: N».
- **Orari pubblici:** se non sono ancora caricati, il modulo mostra `<Loading />` al posto della casella «Giornate intere».

- [ ] **Step 4: Eseguire i test**

Run: `npm test -w @palle/frontend -- src/pages/staff/forms.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/frontend/src/pages/staff/ClosurePage.tsx apps/frontend/src/pages/staff/forms.test.tsx apps/frontend/src/i18n/locales/it/staff.json
git commit -m "feat(gestionale): chiusura di un campo su più giorni"
```

---

### Task 5: Documenti e verifica finale

**Files:**
- Modify: `docs/superpowers/specs/2026-10-13-palle-girate-design.md`:
  - §2.3: il paragrafo «Prenotazione speciale» diventa la nota «Ritirata il 2026-10-20 (vedi spec 2026-10-20)»;
  - §3, tabella dei permessi alla riga 225: diventa «Prenotazioni standard per conto di clienti»;
  - §4: D9, D10 e A6 vengono marcate «ritirate il 2026-10-20»;
  - §5: `booking_series`, `kind`, `label` e `series_id` diventano note «rimosse dalla 0007»;
  - §6.6 alla riga 582: si toglie l'avviso degli speciali;
  - §2.5: «per un intervallo, anche su più giorni».
- Modify: `docs/guida-reception.md`:
  - riga 7: il menu senza «Evento speciale»;
  - riga 48: il paragrafo sull'evento speciale si **toglie** senza sostituto. Nessun consiglio su come tenere libero un campo per un evento: è una richiesta esplicita del proprietario;
  - la sezione «Chiudi campo» descrive «Dal giorno», «Al giorno» e «Giornate intere». La guida è in italiano, per gli utenti finali.
- Modify: `docs/checklist-rilascio.md:35` (togliere la domanda sugli speciali) e `docs/superpowers/backlog.md` (righe 9 e 107: segnarle come chiuse dal piano 6).
- Modify: `HANDOFF_PalleGirate_v2.md`, sezione 0: aggiungere il piano 6 fatto e il remote GitHub.

- [ ] **Step 1: Aggiornare i documenti**

- [ ] **Step 2: Verifica completa**

Run: `npm run verify`
Expected: lint, typecheck, test, audit e scansione dei segreti tutti verdi, con il numero dei test stampato da Vitest.

Run: `npm run smoke` (Docker Desktop acceso)
Expected: ultima riga `Smoke test superato.`, exit 0.

- [ ] **Step 3: Commit**

```bash
git add docs HANDOFF_PalleGirate_v2.md
git commit -m "docs: eventi speciali ritirati, chiusure su più giorni"
```
