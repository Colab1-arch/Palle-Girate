# Checklist di rilascio

**Obbligatoria prima di mettere online l'app.** Spunta ogni voce. Se una voce non è a posto, non si va online.

## 1. Prova su un telefono vero

Usa un telefono vero (non il simulatore del PC), con il sito aperto da HTTPS o dalla rete locale.

- [ ] **Bacheca** («Campi liberi»): si legge bene, i prezzi e gli orari sono giusti.
- [ ] **Scorrimento** della tabella delle fasce: si scorre con il dito, senza spostare tutta la pagina.
- [ ] **Prenotazione**: dalla bacheca prenoto una fascia, confermo, la vedo in «Le mie prenotazioni».
- [ ] **Area cliente**: prenotazioni, «Il mio stato», profilo, cambio password, cancellazione di una prenotazione.
- [ ] **Lingue**: italiano e English. Nessun testo tagliato o in un'altra lingua.

## 2. Stampa reale della tessera

- [ ] Stampa una tessera dal gestionale («Stampa tessera», poi «Stampa») su un cartoncino.
- [ ] Le **dimensioni** sono quelle di una carta ID-1: 85,6 × 54 mm. Misura con un righello.
- [ ] La tessera riporta nome, cognome, data di nascita e codice (nessun QR).
- [ ] Lo **sfondo è bianco** (niente grigi o colori dietro il testo).
- [ ] Provato sul browser che userà la reception. I browser molto vecchi (Safari vecchi, Firefox prima del 110) stampano su formato standard.

## 3. Regole aperte con il cliente

Fai confermare al cliente, per iscritto, queste regole (vedi `docs/superpowers/backlog.md`):

- [ ] Cancellazione tardiva dentro una chiusura decisa dopo: va condonata in automatico?
- [ ] Tessera bloccata per «altro motivo» e poi sostituita: il blocco passa alla nuova tessera?
- [ ] Prenotazioni speciali con la sola etichetta non pagate: l'admin deve poterle condonare?
- [ ] Le assunzioni A1–A7 della specifica.
- [ ] Cancellazione dell'account con debito aperto: le prenotazioni future restano valide finché non salda?

## 4. Controllo del `.env`

- [ ] **Nessun valore di esempio** rimasto (cerca `sostituisci`).
- [ ] `POSTGRES_OWNER_PASSWORD` e `APP_DB_PASSWORD` sono lunghe e casuali.
- [ ] `ENCRYPTION_KEYS` è una chiave vera e **copiata in un posto sicuro** insieme ai backup.
- [ ] `APP_ORIGIN` è l'indirizzo vero (`https://<dominio>`), senza barra finale.
- [ ] `COOKIE_SECURE=true` (solo in LAN senza HTTPS: `false` con `FRONTEND_BIND=0.0.0.0`, sapendo il rischio).
- [ ] `TRUST_PROXY` è coerente con i proxy: `1` con nginx da solo, `2` con Caddy + nginx (profilo `production`).
- [ ] `DOMAIN` è impostato se usi Caddy. Le porte 80 e 443 sono aperte.
- [ ] `COMPOSE_PROFILES=production` se usi Caddy (così Caddy riparte con ogni `docker compose up -d`).
- [ ] La porta del backend **non** è pubblicata (`docker compose ps` non mostra porte per `backend`).
- [ ] `.env` non è in git (`git status` non lo mostra).
- [ ] `FEATURES` vuota, salvo funzioni concordate col cliente.

## 5. Primo backup e prova di ripristino

- [ ] Primo backup: `bash scripts/backup.sh`.
- [ ] Una copia del backup **e** della chiave di cifratura è fuori dal server.
- [ ] Prova di ripristino su un database di prova, non su quello vero. Segui «Prova di ripristino» in `docs/operations.md` (ferma il backend per qualche minuto: fallo a centro chiuso).
- [ ] Hai deciso **chi** fa il backup settimanale e dove lo conserva.

## 6. Ultimi controlli

- [ ] Il testo in `apps/frontend/src/content/privacy.ts` è l'informativa fornita dall'ASD: nessun "TESTO PROVVISORIO". Senza, non si va online.
- [ ] Creato l'amministratore (`docker compose exec backend npm run admin:create`) e cambiata la sua password temporanea.
- [ ] L'admin accede con la sua email (`admin:set-email` eseguito).
- [ ] Prezzi e orari controllati in bacheca (tariffe 60/18/25/10 €, apertura 08:00–23:00). «Prezzi» e «Orari» esistono solo con `price_hours` acceso.
- [ ] `docker compose ps`: tutti i servizi `healthy`.
- [ ] Lo smoke test passa: `npm run smoke`.
