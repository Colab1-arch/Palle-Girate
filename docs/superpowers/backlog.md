# Backlog: punti rinviati dalle revisioni (piani 1 e 2)

Aggiornato al 2026-10-14. Sono punti minori emersi dalle revisioni dei piani 1 e 2, nessuno bloccante. Vanno ripresi nel piano indicato.

## Da confermare con il cliente (regole di business)

- **Chiusura dopo una cancellazione tardiva.** Una cancellazione tardiva non pagata dentro una chiusura decisa dopo resta dovuta e genera lo strike. Va condonata automaticamente?
- **Tessera bloccata per «altro motivo».** Se la reception la sostituisce, la nuova tessera nasce attiva. Il blocco deve passare alla nuova tessera?
- **Speciali con sola etichetta non pagate.** Oggi l'admin non può condonarle (solo multe e cancellazioni tardive).
- **Assunzioni A1–A7 della spec.** Ancora da confermare formalmente.

## Piano 3 (job automatici, contestazioni, cancellazione dell'account; niente Telegram per D21)

- **Job di fine fascia:**
  - lo scheduler deve chiamare `processEndedSlots` dentro `pg_try_advisory_lock`;
  - registrare la causa dei `failedBookingIds`, oggi scartata da un `catch` vuoto.
- **Cancellazione dell'account:** l'anonimizzazione deve rispettare l'ordine dei lock (cliente → utenti).

## Piano 4 (frontend)

- **Rotte admin mancanti:** modifica dei testi `facility_info`; nome e attivazione dei campi.
- **Elenchi senza paginazione:** `listUnpaid` tronca a 500 righe senza segnalarlo; le prenotazioni del cliente non sono paginate.
- **Ricerca clienti:** un cognome di 10 lettere fatto solo di caratteri Crockford viene trattato come numero di tessera. Se nessuna tessera corrisponde, ricadere sulla ricerca per nome.
- **Note libere dello staff nello storico:** possono contenere dati personali, serve un'avvertenza nell'interfaccia.
- **Richieste POST senza corpo:** non inviare `content-type: application/json` (vedi README).

## Piano 5 (Docker, deploy, hardening)

- **Proxy:** `TRUST_PROXY` come numero di hop (es. `1`) o indirizzo del proxy, non `true`. Senza proxy fidato tutti i limiti per IP si sommano su un solo IP.
- **Container:** `HOST=0.0.0.0` nel container e CSP del frontend su Caddy.
- **Pulizia periodica:** sessioni scadute o revocate e righe vecchie di `notification_outbox` (serve un `GRANT DELETE` dedicato).
- **Limiti anti-abuso:**
  - rate limit delle prenotazioni per route (oggi 30 + 30 + 30, non un totale condiviso);
  - eviction del throttle di login «fail-open» quando la mappa è piena di blocchi (resta il tetto di 50 per login).
- **Migrazioni e backup:**
  - `ALTER ROLE ... PASSWORD` appare nei log del server se `log_statement` è `ddl` o `all`: documentarlo;
  - `CREATE EXTENSION` richiede il proprietario appropriato.
- **README:** la frase su `sec-fetch-site` deve dire che anche `same-site` è rifiutato.
- **Logout con sessione scaduta:** oggi risponde 401 e non cancella il cookie.

## Copertura dei test (quando si tocca il codice relativo)

- **Prenotazioni:**
  - prenotazione esattamente a 2 ore;
  - giorno del cambio d'ora nell'agenda;
  - conflitti di serie `COURT_CLOSED` e `SLOT_IN_PAST`.
- **Chiusure:** casi limite (intervalli adiacenti, fascia in corso).
- **Permessi:** denial per ruolo sulle operazioni delle tessere (blocco, sblocco, sostituzione).
- **Errori:** percorsi `NOT_FOUND` di vari servizi.
- **CLI:**
  - il test di annullamento del reset di emergenza deve verificare che nulla sia cambiato;
  - prompt su un terminale reale.
