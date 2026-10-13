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
