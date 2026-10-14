# Palle Girate — Piano 3: job automatici, contestazioni, cancellazione dell'account

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Piano compatto come il piano 4, per richiesta del cliente: ogni task dà requisiti, interfacce, file e criteri di accettazione. Il codice lo scrive l'implementatore seguendo le convenzioni del repository, con TDD (test che fallisce → codice → test verde).

**Goal:**
- il server esegue da solo, ogni minuto, il job di fine fascia (strike automatici) e le cancellazioni d'account in attesa;
- i clienti inviano contestazioni e richieste di aiuto dall'app;
- i clienti cancellano il proprio account (anonimizzazione).

**Architettura:**
- **Scheduler:** gira dentro il processo del backend. Ogni giro prende `pg_try_advisory_lock` su una connessione dedicata, così più istanze o giri sovrapposti non lavorano mai in parallelo.
- **Nuovi moduli di dominio:** `disputes` e `account-deletion`, con le stesse convenzioni degli altri: una transazione per flusso, ordine dei lock, audit e outbox.
- **Frontend:** due schermate per il cliente (Assistenza, Cancella account) e una per lo staff (Richieste dei clienti).
- **Notifiche (D21):** nessun Telegram, nessuna email. Gli eventi vanno solo in `notification_outbox`.

**Spec:** `docs/superpowers/specs/2026-10-13-palle-girate-design.md`:
- §2.7–§2.10 e §5.2 (`disputes`, `customers`);
- §6.6, §6.9, §6.10;
- D19, D21, D22, D23.

La parte su Telegram di §2.8, §2.9 e §6.10 è superata da D21: si accoda nell'outbox, non si invia.

**Base:** `main` @ `3fd14fe`, branch `feat/piano-3`.

## Global Constraints

- **TypeScript e repository:**
  - TypeScript strict, ESM, fine riga LF;
  - commenti e messaggi in italiano, come nel resto del codice;
  - `npm run verify` dalla radice deve passare, con lint a 0 errori e 0 avvisi.
- **Test del backend:** girano contro il PostgreSQL di sviluppo in Docker (`127.0.0.1:5432`), come quelli esistenti. Le nuove migrazioni si applicano con lo script `migrate`.
- **Orologio:** si usa solo `ctx.now()` / `app.deps.now`. L'unico `new Date()` di sistema resta in `server.ts`.
- **Transazioni e lock:** ogni flusso è una transazione. L'ordine dei lock è campo (`lockCourtForBooking`, in ordine di id) → cliente (`lockCustomerOrFail`) → riga `users` → prenotazione o contestazione.
- **Storico:** `audit_log` riceve solo ID e valori non identificativi, mai il testo delle contestazioni.
- **Outbox (D21):** i template nuovi si aggiungono a `TEMPLATES` in `apps/backend/src/domain/outbox.ts`. Nessun invio esterno.
- **Errori:**
  - i nuovi codici di dominio vanno in `DomainErrorCode`, con lo stato HTTP in `HTTP_STATUS`;
  - ogni codice ha il suo messaggio `errors.<CODICE>` nelle 4 lingue del frontend (il test di parità lo impone).
- **Frontend:**
  - stesse regole del piano 4: testo base 18 px, aree di tocco di 44 px, errori in parole semplici, conferme esplicite «Sì, …» / «No, …» per le azioni irreversibili;
  - cliente in IT/EN/DE/FR, gestionale solo in italiano;
  - D22: niente funzioni avanzate a vista.
- **Permessi (§2.10):**
  - il cliente invia e vede solo le proprie richieste;
  - reception e admin le vedono tutte;
  - solo l'admin accoglie o respinge una contestazione;
  - reception e admin chiudono le richieste di aiuto.

## Decisioni del piano (da riportare nel ledger)

- **Riesame delle richieste in attesa:**
  - spec §6.10: «ogni pagamento o condono che azzera il debito riesamina la richiesta»;
  - lo fa il job ogni minuto, non il pagamento stesso. Anonimizzare dentro la transazione del pagamento obbligherebbe a prendere i lock dei campi dopo quello del cliente, invertendo l'ordine dei lock;
  - costo: fino a un minuto di ritardo.
- **Prenotazioni future già pagate di un account cancellato:**
  - passano a `closure_cancelled` + `paid` con `cancel_reason='account_deleted'`, così compaiono nei «Rimborsi da effettuare» esistenti (§2.9 punto 1) senza nuovi stati;
  - quelle non pagate passano a `cancelled` + `none`.
- **Prenotazione in corso e non pagata:** conta come debito aperto (§2.9). L'account resta `deletion_pending` finché il job di fine fascia non la trasforma in multa e la multa non viene saldata o condonata.
- **Ritiro della richiesta:** il cliente può ritirare la richiesta di cancellazione finché è `deletion_pending`. La spec non lo vieta, e senza questa possibilità un cliente che ha sbagliato resterebbe bloccato.
- **Collegamento di una contestazione:** dal frontend solo a una prenotazione (strike e pagamenti si raggiungono dalla prenotazione). Il backend accetta anche `strikeId` e `paymentId` (§5.2), al massimo uno dei tre.
- **«Accogli e condona»:** se la contestazione accolta è collegata a qualcosa di condonabile, l'admin può applicare il condono nella stessa transazione (§6.9). Il condono di un pagamento non esiste: per un pagamento sbagliato l'admin usa «Annulla pagamento».

## Review Focus

1. **Server fermo per ore, poi riavviato:** al primo giro il job recupera tutti gli arretrati senza strike doppi. Va testato che lo scheduler esegue subito un giro all'avvio.
2. **Giro lento o due istanze:**
   - un giro più lungo dell'intervallo non ne fa partire un secondo in parallelo;
   - con il lock già preso altrove il giro viene saltato;
   - un errore in un job non ferma lo scheduler.
3. **Cancellazione con una prenotazione in corso non pagata:** l'account va in `deletion_pending`, non viene anonimizzato.
4. **Prenotazione, pagamento o strike di un altro cliente collegati a una contestazione:** `NOT_FOUND`, senza rivelare se l'oggetto esiste.
5. **«Accogli e condona» su un debito pagato nel frattempo:** `INVALID_STATE` e nessuna modifica, nemmeno allo stato della contestazione.

---

### Task 1: Scheduler dei job (fine fascia) nel processo del backend

**Files:**
- Create: `apps/backend/src/jobs/scheduler.ts`, `apps/backend/src/jobs/scheduler.test.ts`
- Modify:
  - `apps/backend/src/modules/strikes/end-of-slot.ts` e il suo test: causa dei fallimenti;
  - `apps/backend/src/server.ts`;
  - `apps/backend/src/server-lifecycle.ts` e il suo test.

**Interfaces (Produces):**
```ts
export interface Job { name: string; run(ctx: ServiceContext): Promise<Record<string, unknown>> }
export interface JobLogger { info(obj: object, msg: string): void; error(obj: object, msg: string): void }
/** Un giro: prende pg_try_advisory_lock(JOBS_LOCK_KEY) su UNA connessione (db.connection()), esegue i job in ordine,
 *  rilascia il lock in finally. Un job che lancia viene registrato e non ferma gli altri. */
export async function runJobsOnce(ctx: ServiceContext, jobs: Job[], log: JobLogger): Promise<{ ran: boolean }>;
/** Primo giro subito, poi ogni intervalMs (default 60_000). Mai due giri sovrapposti nello stesso processo
 *  (se il precedente è ancora in corso il tick si salta). stop() ferma il timer e attende il giro in corso. */
export function startScheduler(opts: { ctx: ServiceContext; jobs: Job[]; log: JobLogger; intervalMs?: number }): { stop(): Promise<void> };
export const endOfSlotJob: Job; // chiama processEndedSlots
export const JOBS_LOCK_KEY: bigint; // costante documentata
```

**Requisiti:**
- **Cause dei fallimenti in `processEndedSlots`:** il risultato aggiunge `failures: { bookingId: string; error: string }[]` (messaggio dell'errore, senza dati personali) e mantiene `failedBookingIds`. Il `catch` vuoto sparisce. Il job registra a livello `error` ogni fallimento.
- **Log dei giri:** si registra a livello `info` solo se c'è qualcosa (strike assegnati, avvisi, fallimenti), per non riempire il log ogni minuto.
- **Avvio:** `server.ts` avvia lo scheduler dopo `startServer`, solo se l'ascolto è riuscito, con `jobs: [endOfSlotJob]`. Per questo `startServer` deve restituire l'esito (`Promise<boolean>`).
- **Arresto:** `shutdownServer` accetta uno scheduler opzionale e chiama `stop()` prima di chiudere app e database.
- **Variabile `JOBS_ENABLED`:** facoltativa, default `true`. Va in `parseServerEnv` e in `.env.example`, con un commento.

**Criteri di accettazione (test):**
- un giro con il lock già preso da un'altra connessione (`SELECT pg_advisory_lock(...)` su un client separato) restituisce `{ ran: false }` e non esegue i job;
- dopo un giro il lock è rilasciato: un `pg_try_advisory_lock` da un'altra connessione riesce;
- il lock si rilascia anche se un job lancia;
- un job che lancia viene registrato con `log.error`, e il job successivo del giro viene eseguito;
- lo scheduler con fake timers:
  - esegue subito un giro;
  - ne esegue un altro dopo `intervalMs`;
  - non sovrappone i giri (job finto lento);
  - dopo `stop()` non ne esegue altri;
- **recupero degli arretrati:** con tre prenotazioni `due` finite in giorni diversi, un solo `runJobsOnce` assegna 3 strike. Un secondo giro ne assegna 0;
- `processEndedSlots` restituisce la causa in `failures` quando una prenotazione fallisce. Si simula con uno stub che lancia per un id; va seguito lo stile dei test esistenti;
- `shutdownServer` con uno scheduler chiama `stop()` prima di `db.destroy()`.

**Commit:** `feat(backend): scheduler dei job con advisory lock e job di fine fascia`

---

### Task 2: Contestazioni e richieste di aiuto (backend)

**Files:**
- Create:
  - `apps/backend/src/db/migrations/0005_disputes.sql`;
  - `apps/backend/src/modules/disputes/service.ts` e `service.test.ts`;
  - `apps/backend/src/http/routes/disputes.ts` e il test HTTP, nello stile dei test di route esistenti.
- Modify:
  - `apps/backend/src/db/database.ts` (tipi);
  - `apps/backend/src/domain/errors.ts`, `HTTP_STATUS`;
  - `apps/backend/src/domain/outbox.ts`;
  - `apps/backend/src/modules/strikes/service.ts`: estrarre gli helper di transazione;
  - registrazione delle route in `http/app.ts`;
  - `packages/shared/src/schemas/api.ts`.

**Migrazione `0005_disputes.sql`:**
```sql
CREATE TABLE disputes (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  customer_id     uuid NOT NULL REFERENCES customers (user_id),
  type            text NOT NULL CHECK (type IN ('dispute', 'support')),
  booking_id      uuid REFERENCES bookings (id),
  payment_id      uuid REFERENCES payments (id),
  strike_id       uuid REFERENCES strikes (id),
  message         text CHECK (message IS NULL OR char_length(message) BETWEEN 1 AND 2000), -- NULL solo dopo l'anonimizzazione
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected', 'closed')),
  resolution_note text CHECK (resolution_note IS NULL OR char_length(resolution_note) BETWEEN 1 AND 1000),
  resolved_by     uuid REFERENCES users (id),
  resolved_at     timestamptz,
  created_at      timestamptz NOT NULL,
  CONSTRAINT disputes_one_link CHECK (num_nonnulls(booking_id, payment_id, strike_id) <= 1),
  CONSTRAINT disputes_resolution_consistent CHECK ((status = 'open') = (resolved_at IS NULL) AND (status = 'open') = (resolved_by IS NULL)),
  CONSTRAINT disputes_outcome_by_type CHECK (
    status = 'open' OR (type = 'dispute' AND status IN ('accepted', 'rejected')) OR (type = 'support' AND status = 'closed'))
);
CREATE INDEX disputes_open ON disputes (created_at) WHERE status = 'open';
CREATE INDEX disputes_customer ON disputes (customer_id, created_at);
GRANT SELECT, INSERT ON disputes TO palle_app;
GRANT UPDATE (status, resolution_note, resolved_by, resolved_at, message) ON disputes TO palle_app;
```
`resolution_note` può diventare `NULL` all'anonimizzazione (task 3), quindi `disputes_resolution_consistent` non lo include.

**Interfaces (Produces):**
```ts
// modules/disputes/service.ts
export type DisputeType = 'dispute' | 'support';
export type DisputeStatus = 'open' | 'accepted' | 'rejected' | 'closed';
export async function submitDispute(ctx: ServiceContext, actor: Actor, input: {
  type: DisputeType; message: string; bookingId?: string | null; paymentId?: string | null; strikeId?: string | null;
}): Promise<{ disputeId: string }>;
export async function listMyDisputes(db: Kysely<Database>, customerId: string): Promise<CustomerDisputeDto[]>;
export async function listDisputes(db: Kysely<Database>, filter: { status: 'open' | 'all' }): Promise<StaffDisputeDto[]>;
export async function resolveDispute(ctx: ServiceContext, actor: Actor, input: {
  disputeId: string; outcome: 'accepted' | 'rejected' | 'closed'; note: string; waive?: boolean;
}): Promise<{ waived: 'booking' | 'strike' | null }>;
// modules/strikes/service.ts — estratti dalle funzioni esistenti, che diventano wrapper (comportamento invariato):
export async function clearStrikeInTrx(trx: Trx, actor: UserActor, strikeId: string, note: string, now: Date): Promise<void>;
export async function waiveBookingDebtInTrx(trx: Trx, actor: UserActor, bookingId: string, note: string, now: Date): Promise<{ strikesCleared: number }>;
```

**DTO in `packages/shared`** (schemi Zod e tipi esportati):
- `disputeRequestSchema`: `{ type, message (trim, 1–2000), bookingId?, paymentId?, strikeId? }`, `.strict()`, al massimo un collegamento;
- `disputeResolveSchema`: `{ outcome, note (trim, 1–1000), waive?: boolean }`;
- `CustomerDisputeDto`: `{ id, type, status, message, createdAt, resolvedAt, resolutionNote, booking: { id, courtName, startsAt } | null }`;
- `StaffDisputeDto`: `CustomerDisputeDto` più `customer: { id, firstName, lastName }`, `linkKind: 'booking'|'payment'|'strike'|null`, `waivable: boolean`. `waivable` è vero se il collegamento è uno strike attivo, oppure una prenotazione `unpaid_strike` o `late_cancelled` + `due`.

**Route:**
| Metodo e percorso | Accesso | Note |
|---|---|---|
| `POST /api/me/disputes` | cliente | rate limit 10/ora per cliente; 201 `{ disputeId }` |
| `GET /api/me/disputes` | cliente | le proprie, dalla più recente |
| `GET /api/staff/disputes?status=open\|all` | reception/admin | default `open`; `open` dalla più vecchia, `all` dalla più recente, massimo 200 |
| `POST /api/staff/disputes/:id/resolve` | reception/admin | admin per `accepted`/`rejected`; staff per `closed` |

**Requisiti:**
- **`submitDispute`:**
  - lo usa solo un cliente, per sé. Il collegamento deve appartenere al cliente, altrimenti `NOT_FOUND`;
  - se il cliente ha già 5 richieste `open`, risponde con il nuovo codice `TOO_MANY_OPEN_REQUESTS` (HTTP 429);
  - un cliente `anonymized` riceve `INVALID_STATE`;
  - accoda `staff.dispute_opened` con `{ disputeId, type }` e scrive l'audit `dispute.opened` con `{ type, linkKind }`, senza il messaggio.
- **`resolveDispute`:**
  - **permessi:** `accepted`/`rejected` solo per l'admin e solo per `type='dispute'`; `closed` per reception o admin e solo per `type='support'`. Le combinazioni sbagliate rispondono `INVALID_INPUT`, i permessi mancanti `FORBIDDEN`;
  - **stato:** la contestazione deve essere `open`, altrimenti `INVALID_STATE`;
  - **lock:** cliente, poi la contestazione `FOR UPDATE`;
  - **condono:** `waive: true` è ammesso solo con `accepted`. Si applica `clearStrikeInTrx` (strike collegato) oppure `waiveBookingDebtInTrx` (prenotazione), con la nota della contestazione come motivazione;
  - **niente da condonare:** collegamento a un pagamento, nessun collegamento, o debito non più condonabile. Risposta `INVALID_STATE` e la transazione non cambia nulla.
  - **esito:** accoda `dispute.resolved` per il cliente con `{ disputeId, outcome }` e scrive l'audit `dispute.resolved` con `{ outcome, waived }`.

**Criteri di accettazione (test):**
- **Invio:**
  - funziona con e senza collegamento;
  - collegamenti a prenotazioni, pagamenti o strike di un altro cliente rispondono `NOT_FOUND`;
  - due collegamenti insieme rispondono `INVALID_INPUT`, sia dallo schema sia dal `CHECK` del database;
  - alla sesta richiesta aperta arriva `TOO_MANY_OPEN_REQUESTS`.
- **Visibilità:**
  - il cliente vede solo le proprie richieste;
  - la reception le vede tutte, anche con il filtro `open`.
- **Permessi e stati:**
  - la reception chiude una richiesta di aiuto, ma non può accogliere una contestazione (`FORBIDDEN`);
  - `closed` su una contestazione risponde `INVALID_INPUT`;
  - risolvere due volte risponde `INVALID_STATE`.
- **Condono:**
  - l'admin accoglie con `waive` su una prenotazione `unpaid_strike`: la prenotazione diventa `waived`, lo strike automatico è azzerato e la contestazione è `accepted`, tutto in un'unica transazione;
  - **Review Focus 5:** si accoglie con `waive` una prenotazione già pagata. Risposta `INVALID_STATE`, la contestazione resta `open` e la prenotazione non cambia.
- **Rifattorizzazione:** `removeStrike` e `waiveBookingDebt` continuano a passare i loro test, che non vanno modificati.
- **Route:** la suite HTTP copre CSRF, permessi per ruolo, rate limit e forma delle risposte.

**Commit:** `feat(backend): contestazioni e richieste di aiuto (D19)`

---

### Task 3: Cancellazione dell'account e anonimizzazione (backend)

**Files:**
- Create: `apps/backend/src/modules/account-deletion/service.ts`, `service.test.ts`
- Modify:
  - `apps/backend/src/http/routes/me.ts` e il suo test;
  - `apps/backend/src/jobs/scheduler.ts`: nuovo job;
  - `apps/backend/src/server.ts`;
  - `apps/backend/src/domain/outbox.ts`;
  - `packages/shared/src/schemas/api.ts`;
  - eventualmente una migrazione `0006_*.sql`, solo se un `CHECK` esistente impedisce `cancel_reason='account_deleted'` (va verificato in `0002_bookings.sql`).

**Interfaces (Produces):**
```ts
export type DeletionOutcome = { status: 'anonymized' } | { status: 'deletion_pending'; openDebtCents: number };
/** Cliente per sé. Una transazione: lock dei campi delle sue prenotazioni future attive (ordine di id), lock cliente,
 *  calcolo del debito; con debito → deletion_pending, altrimenti anonimizza. */
export async function requestAccountDeletion(ctx: ServiceContext, actor: Actor): Promise<DeletionOutcome>;
/** Solo da deletion_pending: torna active. */
export async function withdrawAccountDeletion(ctx: ServiceContext, actor: Actor): Promise<void>;
/** Job: per ogni cliente deletion_pending senza debito esegue l'anonimizzazione (una transazione per cliente). */
export async function processPendingDeletions(ctx: ServiceContext): Promise<{ anonymized: number; failures: { customerId: string; error: string }[] }>;
export const pendingDeletionsJob: Job;
```

**Requisiti:**
- **Debito aperto ai fini della cancellazione:**
  - `getOpenDebt(...).totalCents`;
  - più le prenotazioni del cliente `active` + `due` già iniziate (`starts_at <= now`), cioè in corso o finite ma non ancora elaborate dal job.
- **Anonimizzazione:** una transazione, nell'ordine di §2.9 adattato a D21.
  1. **Prenotazioni future** del cliente (`state='active'`, `starts_at > now`):
     - `due` → `cancelled` + `none`;
     - `paid` → `closure_cancelled` + `paid`. Compaiono nei «Rimborsi da effettuare».
     - Per entrambe: `cancelled_at=now`, `cancelled_by` = l'utente se l'ha chiesta lui, `NULL` se l'ha eseguita il job, `cancel_reason='account_deleted'`.
  2. **Messaggio finale:** accoda `account.deleted` per il cliente, prima di toccare i dati.
  3. **`customers`:**
     - `first_name='Cliente cancellato'`, `last_name='#'||user_id`;
     - `birth_date`, `email` e `phone_enc` a `NULL`;
     - `status='anonymized'`, `anonymized_at=now`.
  4. **`disputes` del cliente:** `message` e `resolution_note` a `NULL`.
  5. **Tessere** `pending`/`active`/`blocked` → `deactivated`, con `block_reason` e `block_note` a `NULL`.
  6. **Sessioni:** tutte revocate (`revoked_at=now` dove è `NULL`).
  7. **`users`:**
     - si blocca la riga dopo quella del cliente (backlog: ordine cliente → utenti);
     - `login='deleted:'||id`, `status='disabled'`;
     - `password_hash` sostituito con un valore che nessuna password può verificare. Va controllato che il login con quel valore risponda `INVALID_CREDENTIALS` senza eccezioni.
  8. **Audit** `customer.anonymized` con `{ cancelledBookings, refundsDue }`.
- **Corsa con una nuova prenotazione:** se, dopo aver preso il lock del cliente, le prenotazioni future comprendono un campo non bloccato, si annulla il tentativo e si riprova, fino a 3 volte, poi `INVALID_STATE`.
- **Richiesta con debito:**
  - `status='deletion_pending'`, `deletion_requested_at=now`;
  - accoda `account.deletion_pending` con `{ openDebtCents }`;
  - audit `customer.deletion_requested`;
  - l'idoneità esistente blocca già le nuove prenotazioni (`ACCOUNT_NOT_ACTIVE`).
- **Ritiro della richiesta:** da `deletion_pending` torna `active`, con `deletion_requested_at` a `NULL` e audit `customer.deletion_withdrawn`. Negli altri stati risponde `INVALID_STATE`.
- **Route:**
  - `POST /api/me/account/delete` → `DeletionOutcome`. Se l'esito è `anonymized`, la risposta cancella anche il cookie di sessione, come il logout;
  - `POST /api/me/account/delete/withdraw` → 204;
  - `GET /api/me/status` espone già `status`: va verificato che `deletion_pending` arrivi al frontend, insieme al debito aperto.
- **Avvio:** `server.ts` usa `jobs: [endOfSlotJob, pendingDeletionsJob]`.

**Criteri di accettazione (test):**
- **Cliente senza debito:**
  - `anonymized`, con tutti i campi come sopra;
  - prenotazioni future: quella `due` diventa `cancelled`/`none`, quella `paid` diventa `closure_cancelled`/`paid` e compare in `listRefundsDue`;
  - le prenotazioni passate, i pagamenti e gli strike restano;
  - le sessioni sono revocate e una richiesta con il vecchio cookie risponde 401;
  - il login con vecchia email o password risponde `INVALID_CREDENTIALS`;
  - il cliente non compare più in `searchCustomers`.
- **Con debito:**
  - lo stato diventa `deletion_pending`;
  - dopo il pagamento in reception, `processPendingDeletions` lo anonimizza;
  - senza pagamento, il job non lo tocca.
- **Review Focus 3:** con una prenotazione `due` in corso l'account va in `deletion_pending`.
- **Ritiro:** funziona da `deletion_pending`; da `active` risponde `INVALID_STATE`.
- **Contestazioni:** dopo l'anonimizzazione le contestazioni del cliente hanno testi `NULL` ma restano, con il loro esito.
- **Concorrenza:** con due richieste di cancellazione simultanee, una anonimizza e l'altra riceve `INVALID_STATE` o un esito coerente. Nessun deadlock e nessuna eccezione non gestita.
- **Route:** suite HTTP con cookie cancellato e permessi (staff → `FORBIDDEN`).

**Commit:** `feat(backend): cancellazione dell'account con anonimizzazione (D11)`

---

### Task 4: Frontend cliente — Assistenza e cancellazione dell'account

**Files (indicativi, seguendo la struttura di `apps/frontend/src/pages/area`):**
- Create: pagina Assistenza (`/area/assistenza`) con il suo test.
- Modify:
  - router;
  - area cliente: link «Assistenza» e sezione «Cancella il mio account»;
  - query e API client;
  - `i18n/locales/{it,en,de,fr}/public.json`.

**Requisiti:**
- **Pagina Assistenza:**
  - **modulo:**
    - scelta tra «Contestazione» e «Ho bisogno di aiuto», con radio grandi;
    - campo facoltativo «Riguarda la prenotazione…», con l'elenco delle sue prenotazioni recenti e future (data, ora, campo) da `/api/me/bookings` (passate e future) e la voce «Nessuna»;
    - messaggio di massimo 2000 caratteri, con il contatore;
    - pulsante «Invia»;
  - **dopo l'invio:** «Abbiamo ricevuto la tua richiesta. La reception ti risponderà qui.», e l'elenco si aggiorna;
  - **elenco «Le tue richieste»:** tipo, data, stato in testo e colore (Aperta / Accolta / Respinta / Risolta), messaggio e risposta dello staff se presente.
- **Sezione «Cancella il mio account» nell'area cliente:**
  - **spiegazione** in parole semplici: cosa si perde, che le prenotazioni future vengono annullate, che quelle già pagate si rimborsano in reception, che con un debito la cancellazione aspetta il saldo;
  - **conferma:** «Sì, cancella il mio account» / «No, tienilo»;
  - **se la cancellazione avviene subito:** stato di autenticazione azzerato, ritorno alla bacheca con l'avviso «Il tuo account è stato cancellato.»;
  - **se va in attesa:** avviso fisso nell'area cliente, «Il tuo account sarà cancellato quando avrai saldato {{importo}} in reception.», con il pulsante «Annulla la richiesta di cancellazione»;
  - **con `status='deletion_pending'` al caricamento:** stesso avviso; non si offre la prenotazione, perché l'idoneità esistente la rifiuta già.
- **Testi ed errori:** tutti i testi nelle 4 lingue. Il nuovo errore `TOO_MANY_OPEN_REQUESTS` è tradotto: «Hai già 5 richieste aperte: aspetta una risposta prima di inviarne altre.»

**Criteri di accettazione (test, con API simulata):**
- invio con e senza prenotazione collegata: il corpo della richiesta è corretto e non contiene `bookingId` quando si sceglie «Nessuna»;
- messaggio vuoto: errore neutro, nessuna chiamata all'API;
- l'elenco mostra lo stato in testo;
- la cancellazione immediata porta alla bacheca con l'avviso e allo stato anonimo;
- la cancellazione in attesa mostra l'importo, e «Annulla la richiesta» chiama `withdraw` e toglie l'avviso;
- la parità delle chiavi nelle 4 lingue resta verde.

**Commit:** `feat(frontend): assistenza e cancellazione dell'account per i clienti`

---

### Task 5: Frontend gestionale — Richieste dei clienti

**Files (indicativi, seguendo la struttura di `apps/frontend/src/pages/staff`):**
- Create: pagina `/gestionale/richieste` con il suo test.
- Modify:
  - router;
  - menu dello staff, con la voce «Richieste dei clienti» e il numero delle aperte;
  - `staffQueries`;
  - `CustomerPage`: badge `deletion_pending`;
  - `i18n/locales/it/staff.json`.

**Requisiti:**
- **Elenco:**
  - filtro «Aperte» (predefinito) / «Tutte»;
  - ogni voce mostra:
    - data;
    - tipo («Contestazione» / «Richiesta di aiuto»);
    - cliente, con link alla scheda;
    - prenotazione collegata (data, ora, campo), se c'è;
    - messaggio;
    - stato ed eventuale risposta.
  - **Aggiornamento:** ogni 60 s e al ritorno sulla scheda, come l'agenda (`LIVE_DATA`).
- **Azioni:**
  - **richiesta di aiuto aperta:** «Segna come risolta», con una nota obbligatoria. Reception e admin;
  - **contestazione aperta, admin:** «Accogli» e «Respingi», con una nota obbligatoria. Se `waivable`, con «Accogli» compare la casella «Condona anche il debito o lo strike collegato» (spuntata di default) e la conferma dice cosa verrà condonato;
  - **contestazione aperta, reception:** la scritta «La decide l'amministratore», senza pulsanti.
- **Note:** sotto ogni campo nota, l'avvertenza «La risposta la legge il cliente. Non scrivere dati personali di altre persone.» (backlog: note libere).
- **Scheda cliente:**
  - con `status='deletion_pending'` compare il badge «Ha chiesto la cancellazione: in attesa del saldo»;
  - con `anonymized` compare «Account cancellato» e nessuna azione.
- **Errori:** quelli dell'API passano dal normale percorso `errors.<CODICE>`.

**Criteri di accettazione (test, con API simulata):**
- la reception chiude una richiesta di aiuto: corpo `{ outcome: 'closed', note }`;
- la reception non vede «Accogli» o «Respingi»;
- l'admin accoglie con il condono: corpo `{ outcome: 'accepted', note, waive: true }`;
- l'admin accoglie senza condono: `waive: false`;
- l'admin respinge: `{ outcome: 'rejected', note }`;
- nota vuota: errore neutro, nessuna chiamata;
- dopo la risoluzione l'elenco «Aperte» si aggiorna e il contatore del menu scende;
- il badge `deletion_pending` compare nella scheda cliente;
- il test D22 resta verde.

**Commit:** `feat(frontend): richieste dei clienti nel gestionale`
