# Palle Girate

Web app per la gestione delle prenotazioni del centro sportivo Palle Girate: campi, tessere, pagamenti in contanti e strike.
Non ci sono notifiche automatiche (né Telegram né email): è la reception ad avvisare i clienti.

- Specifica: `docs/superpowers/specs/2026-10-13-palle-girate-design.md`
- Piani di implementazione: `docs/superpowers/plans/`

## Documentazione

- `docs/operations.md`: installazione, aggiornamento, backup e ripristino, HTTPS (per chi gestisce il server)
- `docs/guida-admin.md` e `docs/guida-reception.md`: guide passo per passo per il gestionale
- `docs/checklist-rilascio.md`: controlli obbligatori prima di mettere online l'app

## Prerequisiti

- Node.js 24 LTS
- Docker Desktop (o Docker Engine) in esecuzione: serve per il database, per i test e per l'app completa

## App completa in Docker

```bash
cp .env.example .env        # poi sostituisci TUTTI i valori (vedi i commenti nel file)
docker compose up -d --build
docker compose exec backend npm run admin:create
```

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
**Unica eccezione: il database di sviluppo fermato dalla migrazione 0007, solo sul computer di sviluppo** (vedi sotto).

### Database di sviluppo e migrazione 0007

La migrazione 0007 ritira le prenotazioni speciali e le serie ricorrenti: toglie le loro colonne e rende obbligatorio
il cliente di ogni prenotazione. Non cancella né converte dati: se il database contiene ancora prenotazioni speciali
o serie ricorrenti si ferma con l'errore `0007: esistono prenotazioni speciali o serie ricorrenti` e lascia lo schema
com'era (sia `npm run db:migrate` sia il servizio `migrate` di Docker).

Rimedio, **solo sul computer di sviluppo**:

1. `docker compose down -v`. È l'unico caso in cui questo README permette `-v`: **cancella tutti i dati di quel database**
   (clienti, prenotazioni, pagamenti).
2. `docker compose up -d --build`
3. `docker compose exec backend npm run admin:create`

Dopo il ripristino di un backup fatto **prima** della 0007 che contiene prenotazioni speciali o serie ricorrenti la
migrazione si ferma allo stesso modo. In quel caso **non** usare `docker compose down -v` (cancellerebbe i dati appena
ripristinati): usa un backup fatto dopo la 0007, oppure chiedi aiuto per togliere o convertire a mano quelle righe.
Il database precedente resta conservato dalla procedura di ripristino (vedi `docs/operations.md`).

In produzione la procedura non serve: non ci sono dati speciali, perché l'app non è mai stata installata.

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
| `docker compose exec backend npm run admin:create` | Primo avvio: crea l'unico amministratore |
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

Entrambi richiedono lo stack in esecuzione, con il database pubblicato in locale:

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d --build
npm run smoke
npx playwright install chromium     # una volta sola
npm run e2e
```

Attenzione ai test E2E:

- ogni esecuzione lascia dati con prefisso `e2e-` nel database di sviluppo (una prenotazione futura che poi diventa uno strike e due fasce occupate);
- due esecuzioni non devono sovrapporsi: si disturbano a vicenda (cambiano la password della reception).

## Struttura

- `packages/shared`: regole pure condivise (fasce orarie, finestre temporali, schemi di validazione)
- `apps/backend`: database, migrazioni, servizi di dominio, API HTTP, job automatici e comandi di amministrazione
- `apps/frontend`: interfaccia web (React, Vite, Tailwind), tradotta in italiano, inglese, tedesco e francese
- `docker/`, `compose.yaml`, `compose.dev.yaml`: immagini e stack (db, migrate, backend, frontend, caddy con il profilo `production`)
- `scripts/`: backup, ripristino, smoke test, scansione dei segreti
- `e2e/`: test end-to-end
- `docs/`: specifica, piani e guide
