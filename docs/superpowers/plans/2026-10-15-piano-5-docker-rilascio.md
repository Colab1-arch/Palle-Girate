# Palle Girate — Piano 5: Docker completo, sicurezza di produzione, backup, E2E, documentazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Piano compatto come i piani 3 e 4, per richiesta del cliente: ogni task dà requisiti, interfacce, file e criteri di accettazione. Il codice lo scrive l'implementatore seguendo le convenzioni del repository, con TDD dove c'è codice testabile.

**Goal:** con `cp .env.example .env`, i segreti compilati e `docker compose up -d --build`, l'app completa gira in sicurezza su `http://localhost:8080` (e su HTTPS con Caddy quando ci sarà il dominio).

Per gestirla in modo sicuro servono anche:
- script di backup e ripristino;
- test end-to-end;
- documentazione in italiano per chi la gestisce.

**Architettura:**
- **Container `db`:** PostgreSQL 18, come ora.
- **Container `migrate`:** one-shot con il ruolo proprietario; esegue migrazioni e seed.
- **Container `backend`:** Fastify, eseguito con `tsx` come in sviluppo, utente non-root.
- **Container `frontend`:** nginx non privilegiato. Serve la build di Vite, fa da proxy per `/api` verso il backend e aggiunge la CSP.
- **Container `caddy`:** solo nel profilo `production`, gestisce HTTPS.
- **Backend:**
  - legge `TRUST_PROXY` come numero di passaggi;
  - ha un job di pulizia periodica;
  - mette tempi massimi alle query.

**Spec:** `docs/superpowers/specs/2026-10-13-palle-girate-design.md`:
- §4.2 (servizi), §7.4 (protezioni HTTP e container), §7.5 (segreti);
- §10, §10.1 (backup), §10.2 (documentazione), §11 (E2E e backup);
- D15, D21.

Telegram ed email restano esclusi (D21): nessun servizio per il bot, e la documentazione non ne parla se non per dire che non c'è.

**Base:** `main` @ `534b3db`, branch `feat/piano-5`.

**Backlog:** `docs/superpowers/backlog.md`, sezioni «Piano 5» e «Piano 3, dopo la v1». Questo piano chiude i punti elencati nei task; gli altri restano nel backlog.

## Global Constraints

- **TypeScript e verifica:**
  - TypeScript strict, ESM, fine riga LF, commenti e messaggi in italiano;
  - `npm run verify` deve restare verde, con lint a 0 errori e 0 avvisi;
  - **i test E2E e lo smoke test di Docker non entrano in `verify`:** richiedono lo stack in esecuzione. Si lanciano con script dedicati: `npm run e2e`, `npm run smoke`.
- **Immagini Docker (§10):**
  - multi-stage, versioni base fissate a un tag esatto e verificato con `docker pull`;
  - utente non-root, `security_opt: [no-new-privileges:true]`, `cap_drop: [ALL]`;
  - `read_only: true` dove possibile, con `tmpfs` solo dove serve.
- **Dipendenze npm:** versioni esatte, mai `^` o `~`. Una versione nuova va pubblicata da almeno due settimane, e va verificato con `npm view <pkg> time`.
- **Segreti (§7.5):**
  - solo nel `.env`, mai nel codice o nelle immagini;
  - `.env` e `backups/` esclusi da git e dal contesto di build (`.dockerignore`);
  - `gitleaks`/`secrets:scan` deve restare pulito.
- **D21:** nessun Telegram, nessuna email. L'outbox resta solo un registro.
- **Ambiente:** gli script shell sono bash e funzionano anche da Git Bash su Windows. Sono testati su questo PC con Docker Desktop.
- **Database:**
  - il database di sviluppo è il container `palle-girate-db-1` su `127.0.0.1:5432` (`compose.yaml` + `compose.dev.yaml`);
  - **non va mai cancellato il volume `pgdata`**: niente `down -v` negli script né nei test.

## Decisioni del piano (da riportare nel ledger)

- **Il backend in produzione gira con `tsx`, non compilato:**
  - `@palle/shared` si consuma dai sorgenti con `--conditions=development`, come in sviluppo e nella CLI;
  - `tsx` passa da `devDependencies` a `dependencies` del backend;
  - costo: avvio di poco più lento, in cambio di zero differenze tra sviluppo e produzione.
- **Il frontend lo serve nginx con la CSP**, come da §4.2. Caddy, nel profilo `production`, aggiunge solo HTTPS e HSTS davanti a nginx.
- **`TRUST_PROXY`:**
  - è il **numero** di proxy fidati: `0` senza proxy, `1` dietro nginx, `2` dietro Caddy + nginx;
  - si accettano anche i vecchi `false`/`true`: `false` diventa 0; `true` viene **rifiutato** con un messaggio chiaro, perché era il caso pericoloso del backlog.
- **Script separati:** gli E2E girano contro lo stack Docker su `http://localhost:8080` (`npm run e2e`), non dentro `verify`. Lo smoke test (`npm run smoke`) verifica container, header e health.
- **Pulizia periodica (un job nello scheduler esistente):**
  - sessioni scadute o revocate da più di 30 giorni;
  - righe dell'outbox più vecchie di 90 giorni. Con D21 non vengono mai inviate e altrimenti crescerebbero per sempre.

## Review Focus

1. **Password del `.env` con caratteri speciali** (`@`, `:`, `/`, `#`) dentro gli URL di connessione:
   - `migrate` e `backend` devono fallire subito con un messaggio in italiano che dice quale variabile correggere, non con un errore criptico di `pg`;
   - test nel task 1, sulla validazione dell'env.
2. **`TRUST_PROXY` sbagliato:**
   - con `TRUST_PROXY=1` e una catena `X-Forwarded-For: <falso>, <client>` il backend usa il client reale, non il valore falsificato;
   - con `0` usa l'IP del socket;
   - test HTTP nel task 1.
3. **`COOKIE_SECURE=true` su `http://<IP-della-LAN>`:** il login fallisce senza spiegazioni. All'avvio il backend registra un avviso quando `APP_ORIGIN` è `http://` diverso da `localhost` e `COOKIE_SECURE=true`. Test nel task 1.
4. **Ripristino di un dump di una versione precedente dello schema:** `restore.sh` esegue `migrate` prima di riavviare il backend, quindi lo schema torna aggiornato. Test nel task 3.
5. **La CSP blocca qualcosa del frontend in produzione** (stili in linea, script, immagini `data:`): l'E2E fallisce se la console del browser registra una violazione della CSP. Test nel task 4.

---

### Task 1: Backend pronto per la produzione

**Files (indicativi, seguendo la struttura esistente):**
- `apps/backend/src/config/env.ts` e il suo test;
- `apps/backend/src/http/app.ts`, `http/types.ts`;
- `apps/backend/src/http/routes/auth.ts` (logout);
- `apps/backend/src/http/routes/me.ts` (rate limit condiviso);
- il modulo del throttle di login (cercare dove sta la mappa dei tentativi);
- `apps/backend/src/db/connection.ts`;
- `apps/backend/src/db/migrations/0006_cleanup_grants.sql`;
- `apps/backend/src/jobs/cleanup.ts`, `cleanup.test.ts`;
- `apps/backend/src/modules/account-deletion/service.ts`;
- `apps/backend/src/server.ts`;
- `apps/backend/package.json` (`tsx` in `dependencies`);
- `.env.example`.

**Interfaces (Produces):**
```ts
// config/env.ts
TRUST_PROXY: number              // 0..5; 'false'→0; 'true'→errore; default 0
// db/connection.ts
createDb(url, { maxConnections, statementTimeoutMs?, lockTimeoutMs? }) // opzioni passate a pg come -c statement_timeout/lock_timeout
// jobs/cleanup.ts
export const cleanupJob: Job; // { name: 'cleanup', run } → { sessionsDeleted, outboxDeleted }
```

**Requisiti:**
1. **`TRUST_PROXY` come numero di passaggi.**
   - `parseServerEnv` accetta un intero da 0 a 5.
   - `false` diventa 0. `true` viene rifiutato con il messaggio: «TRUST_PROXY=true non è sicuro: indica il numero di proxy davanti al backend (1 con nginx, 2 con Caddy + nginx).»
   - Fastify riceve il numero come `trustProxy` (gli hop).
2. **Validazione degli URL del database.**
   - `DATABASE_URL` e `DATABASE_URL_OWNER` vanno controllati con `new URL()`: protocollo `postgres:`/`postgresql:`, host, utente e database presenti.
   - In caso di errore, il messaggio nomina la variabile e suggerisce di usare nelle password solo lettere e numeri o di codificarle (`encodeURIComponent`). Il messaggio non deve contenere la password.
3. **Avviso sul cookie.** All'avvio si registra `warn` se `COOKIE_SECURE=true` e `APP_ORIGIN` inizia con `http://` ma non è `localhost` né `127.0.0.1`. Il testo spiega che il browser non salverà il cookie su HTTP.
4. **Ascolto.** `HOST` resta configurabile (in Docker sarà `0.0.0.0`). In `.env.example` va un commento che lo spiega.
5. **Tempi massimi delle query.**
   - `createDb` accetta `statementTimeoutMs` e `lockTimeoutMs`.
   - Il server li imposta a 30 000 e 10 000 ms. Le migrazioni e la CLI non li usano.
   - Così un giro dei job o una richiesta non restano bloccati per sempre (backlog del piano 3).
6. **Migrazione `0006_cleanup_grants.sql`:**
   ```sql
   GRANT DELETE ON sessions TO palle_app;
   GRANT DELETE ON notification_outbox TO palle_app;
   GRANT UPDATE (user_agent) ON sessions TO palle_app;
   ```
7. **Job di pulizia `cleanupJob`.** Usa `ctx.now()` e scrive un audit `system` solo se ha cancellato qualcosa (con i conteggi). Cancella:
   - le sessioni con `expires_at < now - 30 giorni` oppure `revoked_at < now - 30 giorni`;
   - le righe dell'outbox con `scheduled_for < now - 90 giorni`.

   `server.ts` lo aggiunge in coda: `jobs: [endOfSlotJob, pendingDeletionsJob, cleanupJob]`.
8. **Anonimizzazione:** imposta anche `sessions.user_agent = NULL` per le sessioni del cliente (backlog del piano 3).
9. **Logout con sessione scaduta o revocata:** risponde come il logout normale, cancellando il cookie, invece di 401 senza cancellarlo (backlog).
10. **Rate limit delle prenotazioni del cliente.** Le tre route di scrittura di `me.ts` (creazione, cancellazione, modifica) condividono **un solo** contatore di 30 ogni 10 minuti per cliente (`groupId` di `@fastify/rate-limit`, o equivalente), invece di 30 + 30 + 30 (backlog).
11. **Throttle del login a mappa piena.** Oggi l'eviction è «fail-open» quando la mappa è piena di blocchi: va letto il codice e cambiata la logica.
    - Si eliminano prima le chiavi non bloccate più vecchie.
    - Se sono tutte bloccate, una chiave nuova non entra nella mappa e la richiesta riceve `TOO_MANY_ATTEMPTS` (fail-closed solo per le chiavi nuove).
    - Resta il tetto esistente di 50 per login.
12. **`tsx`** passa in `dependencies` di `@palle/backend`, con la stessa versione esatta.

**Criteri di accettazione (test):**
- **Env:**
  - `TRUST_PROXY`: `0`, `1` e `2` vengono accettati, `false` diventa 0, `true` e `abc` sono rifiutati con il messaggio;
  - un URL con una password contenente `#` non valido dà un errore che nomina `DATABASE_URL` e non contiene la password.
- **HTTP (Review Focus 2):** un endpoint che espone `request.ip`, o il limitatore stesso, risponde così:
  - con `trustProxy: 1` e `X-Forwarded-For: 6.6.6.6, 1.2.3.4`, l'IP è `1.2.3.4`;
  - con `trustProxy: 0`, l'IP è quello del socket (`127.0.0.1` in `inject`).
- **Avviso sul cookie** (Review Focus 3): presente con `http://192.168.1.10` + `COOKIE_SECURE=true`; assente con `http://localhost:8080` o `https://…`.
- **Pulizia:**
  - cancella le sessioni vecchie e lascia le recenti e quelle attive;
  - cancella l'outbox oltre i 90 giorni e lascia il resto;
  - gira con il ruolo `palle_app`, quindi verifica anche i GRANT.
- **Timeout:** con `statementTimeoutMs: 100`, `SELECT pg_sleep(1)` fallisce con l'errore di timeout (codice `57014`).
- **Anonimizzazione:** `user_agent` è `NULL` sulle sessioni del cliente.
- **Logout:** con una sessione scaduta risponde con `set-cookie` che azzera `__Host-pg_session`.
- **Rate limit:** 30 scritture miste (create, cancel, modify) da uno stesso cliente danno 429 alla trentunesima; un altro cliente non è toccato.
- **Throttle:** con la mappa piena di chiavi bloccate, una chiave nuova riceve `TOO_MANY_ATTEMPTS` e non sostituisce un blocco esistente.

**Commit:** `feat(backend): pronto per la produzione (proxy, timeout, pulizia, limiti)`

---

### Task 2: Immagini Docker, compose completo, CSP del frontend, Caddy

**Files:**
- Create:
  - `docker/backend.Dockerfile`, `docker/frontend.Dockerfile`;
  - `docker/nginx.conf`, `docker/Caddyfile`;
  - `.dockerignore`;
  - `scripts/smoke.mjs` (script `smoke` nel `package.json` della radice).
- Modify: `compose.yaml`, `compose.dev.yaml`, `.env.example`, `.gitignore`.

**Requisiti:**
- **`backend.Dockerfile`:**
  - base `node:24.<x>.<y>-alpine`, con il tag esatto verificato;
  - stage `deps` con `npm ci` dei workspace necessari (shared, backend), stage finale con `node_modules`, `packages/shared/src` e `apps/backend/src`;
  - utente `node` (non-root);
  - `CMD` che lancia `tsx --conditions=development src/server.ts` dalla cartella del backend;
  - `argon2` ha binari nativi: verificare che si installi su Alpine (musl), altrimenti usare `node:24-<x>-slim`.
- **`frontend.Dockerfile`:**
  - stage di build con `npm ci` e `npm run build -w @palle/frontend`;
  - stage finale `nginxinc/nginx-unprivileged:<tag esatto>-alpine` (porta 8080, utente non-root) con la `dist` e `docker/nginx.conf`.
- **`nginx.conf`:**
  - `listen 8080`;
  - `/api/` va in proxy verso `http://backend:3000`, con `X-Forwarded-For $proxy_add_x_forwarded_for`, `X-Forwarded-Proto` e `Host`;
  - `client_max_body_size 64k`;
  - SPA: `try_files $uri /index.html`;
  - `/assets/` con cache lunga e `immutable`; `index.html` con `no-cache`;
  - `gzip` attivo;
  - `server_tokens off`;
  - **header** su tutte le risposte del frontend (`always`):
    - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
    - `X-Content-Type-Options: nosniff`;
    - `Referrer-Policy: strict-origin-when-cross-origin`;
    - `X-Frame-Options: DENY`;
    - `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **`compose.yaml`** (resta compatibile con `compose.dev.yaml`):
  - **`db`:** come ora, con il tag esatto di `postgres:18.<x>-alpine`;
  - **`migrate`:**
    - immagine del backend, `command` che esegue `db:migrate`;
    - `DATABASE_URL_OWNER` costruito da `POSTGRES_*` verso l'host `db`, più `APP_DB_PASSWORD`;
    - `depends_on: db (service_healthy)`, `restart: "no"`;
  - **`backend`:**
    - `depends_on: migrate (service_completed_successfully)`;
    - `DATABASE_URL` verso `db`, `HOST=0.0.0.0`, `TRUST_PROXY=${TRUST_PROXY:-1}`;
    - `APP_ORIGIN` dal `.env`, con default `http://localhost:8080`;
    - healthcheck su `/api/ready` con `node -e "fetch(...)"`;
    - `read_only: true` + `tmpfs: /tmp`;
    - nessuna porta pubblicata;
  - **`frontend`:** porta `127.0.0.1:${FRONTEND_PORT:-8080}:8080`, healthcheck su `/`, `depends_on: backend (service_healthy)`, `read_only` con i `tmpfs` che servono a nginx;
  - **`caddy`:**
    - `profiles: [production]`, porte 80 e 443, volumi `caddy_data`/`caddy_config`;
    - `docker/Caddyfile`: `{$DOMAIN}` in `reverse_proxy frontend:8080`, `Strict-Transport-Security "max-age=31536000"`, `-Server`;
    - con Caddy attivo, `.env` deve avere `TRUST_PROXY=2` (va spiegato nel commento).
- **`.dockerignore`:** esclude `node_modules`, `.env*` (tranne `.env.example`), `backups`, `.git`, `.superpowers`, `docs`, `**/dist`, i file di test.
- **`.env.example`:** nuove variabili `FRONTEND_PORT`, `DOMAIN`. Commenti chiari:
  - in Docker gli URL del database li costruisce `compose.yaml`; quelli nel `.env` servono solo allo sviluppo locale;
  - nelle password vanno usate solo lettere e numeri.
- **`scripts/smoke.mjs`** (`npm run smoke`):
  - presuppone lo stack avviato con `docker compose up -d --build`;
  - fallisce con codice ≠ 0 e un messaggio chiaro per ogni controllo mancato.

**Criteri di accettazione (eseguiti dall'implementatore su questo PC, con l'output nel report):**
- `docker compose up -d --build` parte da zero (volume esistente: si usa quello di sviluppo, senza cancellarlo) e tutti i servizi diventano `healthy`. `migrate` termina con 0.
- `npm run smoke` passa e verifica:
  - `GET http://localhost:8080/` risponde 200, HTML, con la CSP esatta e gli altri header;
  - `/api/health` e `/api/ready` rispondono 200;
  - una rotta SPA (`/area`) restituisce `index.html`;
  - `docker compose exec backend id -u` e `docker compose exec frontend id -u` non sono 0;
  - il backend non è raggiungibile dall'host su 3000.
- `docker compose --profile production config` è valido (Caddy non si avvia senza dominio, ed è giusto così).
- `npm run verify` resta verde.
- Lo sviluppo continua a funzionare: `docker compose -f compose.yaml -f compose.dev.yaml up -d db`, poi `npm run dev -w @palle/backend` e `npm run dev -w @palle/frontend`. Va documentato nel README nel task 5; qui si verifica solo che il DB parta da solo.

**Commit:** `feat(docker): stack completo con nginx, CSP, Caddy di produzione e smoke test`

---

### Task 3: Backup e ripristino manuali, con test automatico

**Files:**
- Create: `scripts/backup.sh`, `scripts/restore.sh`, `apps/backend/test/backup/backup.test.ts` (o la cartella di test di integrazione esistente).
- Modify: `.gitignore` (`backups/`), `package.json` della radice (script `backup` e `restore`, facoltativi).

**Requisiti (§10.1):**
- **`backup.sh`:**
  - esegue `docker compose exec -T db pg_dump -Fc -U <owner> <db>` e salva in `backups/palle_girate_<YYYYMMDD-HHMMSS>.dump` (crea la cartella);
  - a fine lavoro stampa percorso e dimensione, e ricorda: «Conserva anche la chiave di cifratura (ENCRYPTION_KEYS nel .env) insieme ai backup.»;
  - con `BACKUP_DB` (default `POSTGRES_DB`) si può indicare un altro database, per il test;
  - esce con errore se il dump è vuoto o se `pg_dump` fallisce (`set -euo pipefail`).
- **`restore.sh <file>`:**
  1. controlla che il file esista;
  2. mostra database e file, e chiede di digitare esattamente `RIPRISTINA`; qualsiasi altra risposta annulla con codice 1;
  3. esegue `docker compose stop backend` (va bene anche se il backend non c'è);
  4. esegue `pg_restore --clean --if-exists --no-owner -U <owner> -d <db>` dentro il container `db`, con il file passato via stdin;
  5. esegue `docker compose run --rm migrate`, così lo schema torna aggiornato (Review Focus 4). Con `RESTORE_SKIP_MIGRATE=1` il passo si salta, solo per il test se serve;
  6. esegue `docker compose start backend`;
  - accetta `RESTORE_DB` per il test;
  - legge le variabili da `.env` nella radice, senza mai stamparle.
- **Test automatico** (§11, gira in `verify` perché `verify` richiede già Docker):
  - crea un database temporaneo nel container di sviluppo e lo popola con una tabella e una riga;
  - esegue `backup.sh` con `BACKUP_DB`, poi modifica la riga;
  - esegue `restore.sh` con `RESTORE_DB` e la conferma `RIPRISTINA` su stdin;
  - verifica che la riga sia tornata com'era;
  - controlla che una risposta diversa da `RIPRISTINA` annulli senza toccare nulla;
  - cancella il database temporaneo e il file di dump, anche se il test fallisce;
  - non tocca mai `palle_girate` né il volume.

**Criteri di accettazione:**
- il test passa in `npm run verify`;
- un backup e un ripristino manuali del database di sviluppo, eseguiti dall'implementatore con l'output nel report, lasciano l'app funzionante. Prima si fa un backup di sicurezza, che si conserva in `backups/`.

**Commit:** `feat(ops): backup e ripristino manuali con test automatico`

---

### Task 4: Test end-to-end con Playwright

**Files:**
- Create:
  - `e2e/playwright.config.ts`, `e2e/global-setup.ts`;
  - `e2e/helpers/*.ts`, `e2e/tests/*.spec.ts`;
  - `e2e/tsconfig.json` (se serve al lint e al typecheck).
- Modify: `package.json` della radice (`@playwright/test` con versione esatta, script `e2e`), `eslint.config.js` se serve.

**Requisiti (§11 riga E2E, adattata a D21 e D22):**
- **Ambiente:**
  - si gira contro lo stack Docker del task 2 su `http://localhost:8080` (`baseURL` configurabile con `E2E_BASE_URL`);
  - progetti `mobile` (Pixel 7) e `desktop` (Chrome 1280×800), solo Chromium.
- **`global-setup.ts`** prepara i dati con il database di sviluppo esposto (`127.0.0.1:5432`, `DATABASE_URL_OWNER` del `.env`), importando le funzioni di servizio del backend con `tsx`/import diretto:
  - crea, se non esiste, un account reception `e2e-reception` con una password nota solo al test, senza cambio obbligatorio al primo accesso. Non crea un secondo admin;
  - prepara un cliente e una prenotazione già finita e non pagata, per lo scenario 3;
  - tutti i dati E2E hanno un prefisso riconoscibile (`e2e-`) e le email usano il dominio di esempio `@example.test`.
- **Scenari:**
  1. **Bacheca pubblica senza dati personali** (mobile): da anonimi la bacheca mostra campi e fasce, e il testo della pagina non contiene né nomi né email dei clienti E2E.
  2. **Percorso completo:**
     - registrazione da mobile;
     - la reception (desktop, altro contesto del browser) cerca il cliente e attiva la tessera;
     - il cliente prenota una fascia libera da mobile e la vede nell'area;
     - la reception registra il pagamento;
     - il cliente vede la prenotazione come pagata.
  3. **Strike da mancato pagamento:**
     - la prenotazione già finita del cliente E2E riceve lo strike dal job del container entro 90 s; si fanno ricariche, nessuna attesa fissa;
     - nell'area cliente compaiono il debito e lo strike, in testo.
- **CSP (Review Focus 5):** in tutti gli scenari un listener su `page.on('console')` e `pageerror` fa fallire il test per ogni messaggio che contiene «Content Security Policy» o «Refused to».
- **Isolamento e ripetibilità:** gli scenari sono indipendenti e ripetibili. Il nome del cliente di ogni esecuzione contiene un suffisso casuale; la fascia libera si cerca dalla bacheca, non a orario fisso.
- **Script:** `npm run e2e` esegue `playwright test`. Il README (task 5) spiega `npx playwright install chromium` una tantum.

**Criteri di accettazione:**
- con lo stack avviato, `npm run e2e` passa due volte di seguito (ripetibilità), con l'output nel report;
- `npm run verify` resta verde: gli E2E non ci entrano, ma lint e typecheck coprono anche `e2e/`.

**Commit:** `test(e2e): percorsi principali con Playwright su mobile e desktop`

---

### Task 5: Documentazione in italiano e checklist di rilascio

**Files:**
- Create: `docs/operations.md`, `docs/guida-admin.md`, `docs/guida-reception.md`, `docs/checklist-rilascio.md`.
- Modify: `README.md`, `docs/superpowers/backlog.md` (chiude i punti fatti nel piano 5).

**Requisiti (§10.2):** linguaggio semplice, frasi brevi, comandi copiabili, avvisi evidenti.
- **`README.md`:**
  - panoramica;
  - sviluppo locale: DB con `compose.dev.yaml`, backend e frontend con `npm run dev`, `npm run verify`, `npm run e2e` (con `playwright install`), `npm run smoke`;
  - la frase su `sec-fetch-site` corretta: è rifiutato anche `same-site` (backlog).
- **`docs/operations.md`:**
  - primo avvio: `.env`, segreti con i comandi per generarli, `docker compose up -d --build`, `admin:create` con `docker compose exec backend npm run admin:create`;
  - aggiornamento: prima il backup, poi `git pull` e `up -d --build`;
  - arresto, con l'avviso evidente: **mai `docker compose down -v`**, che cancella tutti i dati;
  - backup e ripristino, con:
    - i rischi di §10.1 (guasto del disco, `down -v`, ransomware, errore umano: si perde tutto quello che è successo dopo l'ultimo backup);
    - le raccomandazioni: un backup alla settimana e prima di ogni aggiornamento, una copia fuori dal server, una prova di ripristino ogni tanto;
    - la chiave di cifratura conservata con i backup;
  - rotazione delle chiavi (`keys:rotate`);
  - reset di emergenza dell'admin;
  - attivazione di HTTPS: `DOMAIN`, `TRUST_PROXY=2`, `APP_ORIGIN=https://…`, `COOKIE_SECURE=true`, `docker compose --profile production up -d`, porte 80 e 443 aperte;
  - uso in LAN senza HTTPS (`COOKIE_SECURE=false`, con il rischio spiegato);
  - note tecniche dal backlog:
    - `ALTER ROLE ... PASSWORD` compare nei log del server PostgreSQL se `log_statement` è `ddl` o `all`;
    - `CREATE EXTENSION` richiede il proprietario;
    - i lavori automatici: cosa fanno ogni minuto, compresa la pulizia;
  - Telegram ed email non ci sono (D21).
- **`docs/guida-admin.md` e `docs/guida-reception.md`:** passo per passo, riferiti alle schermate reali del gestionale (nomi delle voci di menu presi dal codice):
  - reception:
    - cercare un cliente, creare un cliente in presenza, attivare e stampare la tessera;
    - prenotare per un cliente, registrare un pagamento, «Salda tutto»;
    - chiudere un campo e avvisare i clienti, che non ricevono avvisi automatici;
    - rimborsi, richieste dei clienti, password temporanea;
  - admin, in aggiunta:
    - prezzi, orari, account della reception;
    - annullare un pagamento, condonare, rimuovere strike;
    - accogliere o respingere contestazioni;
    - clienti che chiedono la cancellazione.
- **`docs/checklist-rilascio.md`** (obbligatoria prima di mettere online, dal backlog):
  - prova su un telefono vero: bacheca, scorrimento, prenotazione, area cliente, lingue;
  - stampa reale della tessera ID-1: dimensioni, QR leggibile con un telefono, sfondo bianco;
  - rilettura da parte di un madrelingua dei testi DE e FR (D23);
  - conferma delle regole aperte del backlog con il cliente;
  - primo backup e prova di ripristino;
  - controllo di `.env` (nessun valore di esempio rimasto, `TRUST_PROXY` coerente con i proxy).
- **Backlog:** i punti chiusi dai task 1–4 si tolgono; quelli rimasti si lasciano con una nota.

**Criteri di accettazione:**
- ogni comando citato nei documenti è stato eseguito almeno una volta dall'implementatore, oppure è marcato come «da eseguire sul server»;
- i nomi delle voci di menu e dei pulsanti corrispondono al codice (controllati con grep su `staff.json`/`public.json`);
- `npm run verify` resta verde.

**Commit:** `docs: guida operativa, guide per admin e reception, checklist di rilascio`
