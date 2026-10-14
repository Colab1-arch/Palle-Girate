# Palle Girate

Web app per la gestione delle prenotazioni del centro sportivo Palle Girate: campi, tessere, pagamenti in contanti, strike e notifiche.

- Specifica: `docs/superpowers/specs/2026-10-13-palle-girate-design.md`
- Piani di implementazione: `docs/superpowers/plans/`

## Stato

Piani 1 e 2 completati: database, regole di dominio e API HTTP sicura, con test su PostgreSQL reale.
Job automatici, contestazioni, cancellazione dell'account, frontend e deploy arriveranno nei piani 3–5.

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

Note sulle richieste che modificano dati (POST, PUT, PATCH, DELETE):

- L'header `origin` viene controllato **solo se presente** (i browser lo inviano sempre): deve essere uguale ad `APP_ORIGIN`,
  altrimenti 403 `CSRF_FAILED`. Senza `origin` (curl, script) la richiesta passa, a meno che `sec-fetch-site` la dichiari cross-site.
- Con una sessione attiva serve anche `x-csrf-token` (restituito da `/api/auth/login` e `/api/auth/me`).
- Una POST senza corpo (per esempio la cancellazione di una prenotazione) **non deve** inviare `content-type: application/json`:
  con quell'header e un corpo vuoto Fastify risponde 400.

### Frontend in sviluppo

Il frontend (React + Vite) gira su http://localhost:5173 e inoltra le chiamate `/api` al backend su 127.0.0.1:3000:
il browser vede una sola origine, quindi nel `.env` serve `APP_ORIGIN=http://localhost:5173`.

Servono due terminali, uno per il backend e uno per il frontend:

```bash
npm run dev -w @palle/backend       # terminale 1: API su http://127.0.0.1:3000
npm run dev -w @palle/frontend      # terminale 2: app su http://localhost:5173
```

Altri comandi del frontend: `npm run build -w @palle/frontend` (build in `apps/frontend/dist`),
`npm run preview -w @palle/frontend`, `npm test -w @palle/frontend`.

### Comandi di amministrazione

| Comando | Quando |
|---|---|
| `npm run admin:create -w @palle/backend` | Primo avvio: crea l'unico amministratore |
| `npm run admin:emergency-reset -w @palle/backend` | L'admin ha perso l'accesso: tre conferme, password temporanea, sessioni chiuse |
| `npm run keys:rotate -w @palle/backend` | Dopo aver aggiunto una nuova chiave in `ENCRYPTION_KEYS` e averla resa attiva |

`admin:emergency-reset` va lanciato in un **terminale vero** (interattivo): da script, pipe o redirezione non fa nulla e termina con errore.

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
- `apps/backend`: database, migrazioni, servizi di dominio, API HTTP e comandi di amministrazione
- `apps/frontend`: interfaccia web (React, Vite, Tailwind), tradotta in italiano, inglese, tedesco e francese
- `docs/`: specifica e piani
