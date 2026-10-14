# Backlog: punti rinviati dalle revisioni (piani 1–4)

Aggiornato al 2026-10-15. Sono punti minori emersi dalle revisioni, nessuno bloccante. Vanno ripresi nel piano indicato.

## Da confermare con il cliente (regole di business)

- **Chiusura dopo una cancellazione tardiva.** Una cancellazione tardiva non pagata dentro una chiusura decisa dopo resta dovuta e genera lo strike. Va condonata automaticamente?
- **Tessera bloccata per «altro motivo».** Se la reception la sostituisce, la nuova tessera nasce attiva. Il blocco deve passare alla nuova tessera?
- **Speciali con sola etichetta non pagate.** Oggi l'admin non può condonarle (solo multe e cancellazioni tardive).
- **Assunzioni A1–A7 della spec.** Ancora da confermare formalmente.
- **Cancellazione dell'account (piano 3):**
  - le prenotazioni future già pagate vanno nei «Rimborsi da effettuare», ma il cliente è già anonimizzato: la reception rimborsa solo se il cliente si presenta;
  - con un debito aperto le prenotazioni future restano valide finché non salda (spec §2.9); l'app glielo dice, ma va confermato che è il comportamento voluto.

## Piano 3, dopo la v1 (rinviati dalla revisione)

- **Job:**
  - nessun `statement_timeout`/`lock_timeout` sulle transazioni dei job, nessun watchdog: un giro bloccato blocca i successivi e lo spegnimento (`stop()` non ha limite di tempo);
  - una prenotazione «avvelenata» scrive una riga info e una error a ogni minuto.
- **Dati personali residui dopo l'anonimizzazione:**
  - `sessions.user_agent` resta sulle sessioni revocate (serve un nuovo `GRANT UPDATE`);
  - i testi liberi dello staff restano: `strikes.reason`, `strikes.clear_note`, `payments.note`/`void_reason`, `bookings.price_note`, `audit_log.reason`.
- **Contestazioni:**
  - il limite «5» è scritto nei testi tradotti e duplicato in `MAX_OPEN_REQUESTS`;
  - `listMyDisputes` non ha un limite di righe; il contatore nel menu dello staff arriva al massimo a 200;
  - `requiredText` duplicato (strike e contestazioni); `DisputeType` e gli stati definiti sia nei tipi del DB sia in shared.
- **Interfaccia:**
  - un cliente anonimizzato appare come «Cliente cancellato #<uuid>» (come da spec, ma lungo);
  - se le prenotazioni non si caricano, il modulo Assistenza mostra solo «Nessuna» senza avviso;
  - `AppLayout` aggiorna lo stato durante il render per l'avviso di account cancellato: funziona ma è poco leggibile.
- **Test:** il percorso «3 tentativi esauriti» della cancellazione non è testato; alcuni test del gestionale hanno asserzioni deboli (errore API, contatore).

## Piano 4 (frontend)

- **Rotte admin mancanti:** modifica dei testi `facility_info`; nome e attivazione dei campi.
- **Elenchi senza paginazione:** `listUnpaid` tronca a 500 righe senza segnalarlo; le prenotazioni del cliente non sono paginate.
- **Ricerca clienti:** un cognome di 10 lettere fatto solo di caratteri Crockford viene trattato come numero di tessera. Se nessuna tessera corrisponde, ricadere sulla ricerca per nome.
- **Note libere dello staff nello storico:** possono contenere dati personali, serve un'avvertenza nell'interfaccia.
- **Richieste POST senza corpo:** non inviare `content-type: application/json` (vedi README).

## Frontend dopo la v1 (rinviati dalla revisione del piano 4)

- **Prima del rilascio (obbligatori, nel piano 5):** prova su un telefono vero (scorrimento della bacheca, prenotazione) e stampa reale della tessera ID-1.
- **Avvisi preventivi:**
  - banner sulla bacheca per la tessera in attesa, letto da `/api/me/status`, invece di scoprirlo all'ultimo passo;
  - in reception, «Prenota per questo cliente» deve mostrare il motivo se il cliente non può prenotare.
- **Prestazioni:** caricare in modo pigro le rotte `/gestionale` (il pacchetto unico è 722 kB; `chunkSizeWarningLimit` alzato a 800).
- **Struttura:** `ConfirmDialog` sta nei componenti condivisi ma importa hook dello staff; spostarlo o iniettare le dipendenze.
- **Accessibilità:** `<title>` per pagina, link «salta al contenuto», `Modal` con sfondo `inert` e test di Esc/focus.
- **Testi che invecchiano:** gratuita/tardiva può diventare sbagliata se la pagina resta aperta oltre la scadenza delle 2 ore (attenuato dall'aggiornamento ogni 60 s).
- **Cambio password obbligatorio:** perde il percorso di ritorno alla bacheca (riguarda solo i clienti creati in reception).
- **Test:** fallback di `errorMessage`; il test D22 con regex è debole.
- **Da valutare con il cliente:**
  - email obbligatoria anche per i clienti creati in reception, scomoda per chi non ha email;
  - la password temporanea di 16 caratteri maiuscoli e minuscoli è difficile da digitare sul telefono.
- **Traduzioni:** DE e FR vanno rilette da un madrelingua (D23).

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
- **Minori dalla revisione delle correzioni finali:**
  - l'avviso «Password cambiata.» ricompare se si ricarica la pagina o si torna indietro (sta nello stato della cronologia);
  - nell'elenco post-chiusura, se una prenotazione non si carica, la riga non dice quale; manca un test;
  - le pagine di stampa con nome (`page: card`) non funzionano su Safari vecchi e Firefox prima del 110 (stampano su formato standard);
  - nel modulo dell'evento speciale, orari pubblici non validi farebbero fallire `slotsForDay` e il modulo;
  - il test «clic sullo sfondo non chiude» della password temporanea non prova nulla.
