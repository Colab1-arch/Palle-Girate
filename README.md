# Palle Girate

Web app per la gestione delle prenotazioni del centro sportivo Palle Girate: campi, tessere, pagamenti in contanti e strike.
Il gestionale ha un solo account, l'admin del gabbiotto. Non ci sono notifiche automatiche (né Telegram né email): è
l'admin ad avvisare i clienti.

- Specifica: `docs/superpowers/specs/2026-10-13-palle-girate-design.md`, aggiornata da
  `docs/superpowers/specs/2026-12-14-allineamento-specifiche-design.md` (che prevale)
- Piani di implementazione: `docs/superpowers/plans/`

## Documentazione

- `docs/operations.md`: installazione, aggiornamento, backup e ripristino, HTTPS (per chi gestisce il server)
- `docs/guida-admin.md`: guida passo per passo per il gestionale (`docs/guida-reception.md` vale solo con l'interruttore `reception` acceso)
- `docs/checklist-rilascio.md`: controlli obbligatori prima di mettere online l'app

## Prerequisiti

- Node.js 24 LTS
- Docker Desktop (o Docker Engine) in esecuzione: serve per il database, per i test e per l'app completa

## App completa in Docker

```bash
cp .env.example .env        # poi sostituisci TUTTI i valori (vedi i commenti nel file)
docker compose up -d --build
docker compose exec backend npm run admin:create     # chiede l'email dell'admin
```

Su un'installazione che esiste già, dopo l'aggiornamento lancia **una volta** `docker compose exec backend npm run admin:set-email`:
l'admin di prima entrava con un nome utente, ora tutti entrano con l'email (vedi `docs/operations.md`).

L'app è su http://localhost:8080. Aggiornamento, backup e HTTPS sono in `docs/operations.md`.
`.env.example` è il modello per Docker e produzione (`APP_ORIGIN=http://localhost:8080`, `TRUST_PROXY=1`).

## Sviluppo locale

Il database gira in Docker. `compose.dev.yaml` lo pubblica su 127.0.0.1:5432 (solo su questo computer).

```bash
npm install
cp .env.example .env        # poi sostituisci TUTTI i valori (vedi i commenti nel file)
docker compose -f compose.yaml -f compose.dev.yaml up -d db
npm run db:migrate -w @palle/backend
```

Per arrestare il database: `docker compose down`.
**Non usare `docker compose down -v`**: il flag `-v` cancella il volume e quindi **tutti i dati**.

### Backend e frontend con `npm run dev`

Servono due terminali:

```bash
npm run dev -w @palle/backend       # terminale 1: API su http://127.0.0.1:3000 (ricarica automatica)
npm run dev -w @palle/frontend      # terminale 2: app su http://localhost:5173
```

Il frontend (React + Vite) inoltra le chiamate `/api` al backend: il browser vede una sola origine, quindi il backend
deve avere `APP_ORIGIN=http://localhost:5173` (nel `.env.example` c'è invece l'indirizzo di Docker, `http://localhost:8080`).
Il modo più semplice è una variabile della shell: **ha la precedenza** sul valore del `.env`.

```bash
# Git Bash / Linux
APP_ORIGIN=http://localhost:5173 npm run dev -w @palle/backend
```

```powershell
# PowerShell
$env:APP_ORIGIN = "http://localhost:5173"; npm run dev -w @palle/backend
```

In alternativa cambia `APP_ORIGIN` nel `.env`, ma poi ricordati di rimetterlo prima di usare Docker.
Se nel frattempo gira anche il backend in Docker (`docker compose up`), fermalo con `docker compose stop backend`:
due backend sullo stesso database funzionano, ma è confusionario.

Altri comandi del frontend: `npm run build -w @palle/frontend` (build in `apps/frontend/dist`),
`npm run preview -w @palle/frontend`, `npm test -w @palle/frontend`.

Prova rapida dell'API:

```bash
curl http://127.0.0.1:3000/api/health
curl "http://127.0.0.1:3000/api/public/availability?days=2"
```

### Note sulle richieste che modificano dati (POST, PUT, PATCH, DELETE)

- L'header `origin` viene controllato **solo se presente** (i browser lo inviano sempre): deve essere uguale ad `APP_ORIGIN`,
  altrimenti 403 `CSRF_FAILED`. Senza `origin` (curl, script) la richiesta passa, **a meno che `sec-fetch-site` sia diverso da
  `same-origin` e `none`**: sono rifiutati sia `cross-site` sia `same-site`.
- Con una sessione attiva serve anche `x-csrf-token` (restituito da `/api/auth/login` e `/api/auth/me`).
- Una POST senza corpo (per esempio la cancellazione di una prenotazione) **non deve** inviare `content-type: application/json`:
  con quell'header e un corpo vuoto Fastify risponde 400.

### Comandi di amministrazione

In Docker (app completa):

| Comando | Quando |
|---|---|
| `docker compose exec backend npm run admin:create` | Primo avvio: crea l'unico amministratore (chiede la sua email) |
| `docker compose exec backend npm run admin:set-email` | Una volta, dopo l'aggiornamento: assegna l'email all'admin che entrava con il nome utente |
| `docker compose exec backend npm run admin:emergency-reset` | L'admin ha perso l'accesso: tre conferme, password temporanea, sessioni chiuse |
| `docker compose exec backend npm run keys:rotate` | Dopo aver aggiunto una nuova chiave in `ENCRYPTION_KEYS` e averla resa attiva |

In sviluppo, fuori da Docker, gli stessi comandi sono `npm run admin:create -w @palle/backend` e simili.
`admin:emergency-reset` va lanciato in un **terminale vero** (interattivo): da script, pipe o redirezione non fa nulla e termina con errore.

### Backup e ripristino

Dalla radice del progetto (Git Bash su Windows, shell del server su Linux):

```bash
bash scripts/backup.sh
bash scripts/restore.sh backups/palle_girate_<data>.dump
```

Il ripristino sovrascrive i dati attuali e chiede di scrivere `RIPRISTINA`. Dettagli e rischi in `docs/operations.md`.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm test` | Tutti i test (avvia da solo un PostgreSQL 18 temporaneo in Docker) |
| `npm run lint` | ESLint con regole di sicurezza |
| `npm run typecheck` | Controllo dei tipi TypeScript |
| `npm run secrets:scan` | Cerca segreti nella storia git (gitleaks) |
| `npm run verify` | Tutti i controlli: da eseguire prima di ogni commit importante |
| `npm run smoke` | Smoke test dello stack Docker già avviato (non fa parte di `verify`) |
| `npm run e2e` | Test end-to-end con Playwright su telefono e desktop (non fa parte di `verify`) |

### Smoke test ed E2E

Entrambi richiedono lo stack in esecuzione, con il database pubblicato in locale. Gli E2E vogliono anche l'email e la
password dell'admin: il suo accesso deve coincidere con `E2E_ADMIN_EMAIL` (dettagli in `docs/operations.md`,
«Sviluppo e test E2E»).

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d --build
npm run smoke
npx playwright install chromium     # una volta sola
E2E_ADMIN_EMAIL=admin@example.it E2E_ADMIN_PASSWORD='<password>' npm run e2e
```

Attenzione ai test E2E:

- la preparazione dei dati usa l'admin esistente (non ne cambia la password) e crea un cliente `e2e-` con tessera attiva,
  una prenotazione futura e una fascia già finita e non pagata, che diventa uno strike; il percorso completo crea un
  altro cliente dal gestionale. Questi dati restano nel database di sviluppo;
- due esecuzioni non devono sovrapporsi: si contendono le fasce libere e il file delle credenziali in `e2e/.auth/`.

## Struttura

- `packages/shared`: regole pure condivise (fasce orarie, finestre temporali, schemi di validazione)
- `apps/backend`: database, migrazioni, servizi di dominio, API HTTP, job automatici e comandi di amministrazione
- `apps/frontend`: interfaccia web (React, Vite, Tailwind) in italiano e inglese; tedesco e francese solo con
  l'interruttore `extra_languages` (spento di base)
- `docker/`, `compose.yaml`, `compose.dev.yaml`: immagini e stack (db, migrate, backend, frontend, caddy con il profilo `production`)
- `scripts/`: backup, ripristino, smoke test, scansione dei segreti
- `e2e/`: test end-to-end
- `docs/`: specifica, piani e guide
