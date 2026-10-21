# Backlog: punti rinviati dalle revisioni (piani 1–5)

Aggiornato al 2026-10-20. Sono punti minori emersi dalle revisioni, nessuno bloccante. Vanno ripresi nel piano indicato.

## Da confermare con il cliente (regole di business)

- **Chiusura dopo una cancellazione tardiva.** Una cancellazione tardiva non pagata dentro una chiusura decisa dopo resta dovuta e genera lo strike. Va condonata automaticamente?
- **Tessera bloccata per «altro motivo».** Se la reception la sostituisce, la nuova tessera nasce attiva. Il blocco deve passare alla nuova tessera?
- ~~**Speciali con sola etichetta non pagate.**~~ Chiuso dal piano 6 (2026-10-20): le prenotazioni speciali sono state ritirate.
- **Assunzioni A1–A7 della spec.** Ancora da confermare formalmente.
- **Cancellazione dell'account (piano 3):**
  - le prenotazioni future già pagate vanno nei «Rimborsi da effettuare», ma il cliente è già anonimizzato: la reception rimborsa solo se il cliente si presenta;
  - con un debito aperto le prenotazioni future restano valide finché non salda (spec §2.9); l'app glielo dice, ma va confermato che è il comportamento voluto.

## Piano 3, dopo la v1 (rinviati dalla revisione)

- **Job:**
  - i timeout delle query ci sono (30 s, lock 10 s), ma manca un watchdog: `stop()` non ha un limite di tempo proprio;
  - una prenotazione «avvelenata» scrive una riga info e una error a ogni minuto.
- **Dati personali residui dopo l'anonimizzazione:**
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

- **Prima del rilascio (obbligatori, vedi `docs/checklist-rilascio.md`):** prova su un telefono vero (scorrimento della bacheca, prenotazione) e stampa reale della tessera ID-1.
- **Prima del rilascio: controllo del prezzo sul server (R17).** `POST /api/me/bookings` accetta un `expectedPriceCents` facoltativo; se il prezzo che il server memorizzerebbe è diverso risponde 409 `PRICE_CHANGED` e non prenota. `BookingDialog` lo gestisce come un cambio di campo a prezzo diverso: mostra il prezzo nuovo e chiede un nuovo «Sì, prenota».
  - Perché: la disponibilità può essere vecchia fino a 60 s e il nuovo tentativo automatico dopo `SLOT_TAKEN` confronta prezzi letti dal client. Oggi il dialogo avvisa dei cambi che vede, ma un prezzo cambiato tra l'ultimo aggiornamento e l'invio viene memorizzato senza che il cliente l'abbia visto.
- **Errore coperto dall'avviso di cambio (R19).** In una corsa rara (campo proposto preso, nuovo tentativo automatico che fallisce per un altro motivo, per esempio `CUSTOMER_OVERLAP`), `BookingDialog` mostra l'avviso di cambio di campo invece dell'errore vero, per un tocco. Nessuna prenotazione e nessun prezzo non visto; al tocco dopo compare l'errore giusto. Soluzione: se `book.error` non è `SLOT_TAKEN`, mostrarlo prima dell'avviso di cambio.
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

## Piano 5, dopo la v1 (rinviati dalla revisione)

- **Fotocamera (R11):** l'header `Permissions-Policy: camera=()` blocca il futuro lettore QR nel browser (spec §4.1). Quando si farà serve `camera=(self)` (nginx, Caddy e smoke test).
- **CLI:** `cli/io.ts` va in crash con `ERR_USE_AFTER_CLOSE` se lo stdin da pipe finisce prima della prima domanda.
- **Docker e nginx:**
  - un asset mancante in `/assets/` risponde 404 con `Cache-Control: immutable` di un anno;
  - le risposte generate da nginx (502, 504, 400, 414) non hanno gli header di sicurezza;
  - Caddy pubblica solo 443/tcp (manca udp per HTTP/3) e sta sulla stessa rete del database;
  - il servizio `db` non è `read_only`; Caddy non è mai stato provato con `read_only` e `cap_drop`; `admin:emergency-reset` con filesystem in sola lettura è provato solo fino al controllo del terminale;
  - dietro Caddy `X-Forwarded-Proto` arriva sempre `http` (il backend non lo legge);
  - `.env.example`: i valori di esempio hanno trattini, ma il commento chiede solo lettere e numeri.
- **Backup e ripristino:**
  - `lib-env.sh` legge il `.env` in modo più stretto di Compose (niente `export`, né commenti a fine riga) e ricade in silenzio sui nomi predefiniti; una variabile della shell vince sul `.env`;
  - due backup nello stesso secondo si sovrascrivono;
  - su Windows `COMPOSE_FILE` vuole il separatore `;` (o `COMPOSE_PATH_SEPARATOR`), non `:` come negli header degli script;
  - nel test: il `.env` è letto senza togliere le virgolette e senza guardare `process.env`; `afterAll` ignora un `dropdb` fallito; se l'output del backup non corrisponde alla regex il dump resta nella cartella;
  - `verify` ferma e riavvia il backend di sviluppo (via `restore.sh`);
  - il database `<db>_prima_<data>` lasciato da ogni ripristino va eliminato a mano (lo script stampa il comando): finché c'è occupa spazio e contiene i dati personali di prima.
- **Server:**
  - `npm run smoke` sul server richiede Node e `npm install` (non gira dentro i container);
  - da Git Bash su Windows `docker compose exec` (senza `-T`) può richiedere `winpty` per avere un terminale interattivo.
- **E2E:**
  - la guardia CSP è per pagina, non per contesto: pagine o popup aperti dopo non sono controllati;
  - il processo figlio del setup legge l'ambiente e crea il DB fuori dal `try`: un errore di configurazione mostra lo stack di ZodError (senza segreti);
  - ogni esecuzione lascia dati `e2e-` nel DB di sviluppo e due esecuzioni sovrapposte si disturbano (documentato nel README, da risolvere con un DB dedicato o una pulizia).
- **Login e pulizia:**
  - con la mappa dei blocchi piena, i nuovi accoppiamenti non possono accedere fino a 15 minuti (scelta del piano); l'eliminazione di un accoppiamento avviene anche se poi `makeRoom` rifiuta (commento esagerato);
  - `cleanup.ts`: le due DELETE e l'audit non sono in un'unica transazione.
- **Test:**
  - nessun test di regressione CSRF per il logout (sessione valida senza token o con origine estranea → 403, sessione intatta);
  - l'avviso del cookie in `server.ts` non è testato (la funzione pura sì);
  - test instabili sotto carico: `me.test` («prenotazione in corso non pagata»), `customer.test` e `disputes.test` del frontend (falliti solo con carico triplo voluto, mai in un'esecuzione normale; `delete-account` risolto nel piano 7: il costo d'avvio delle query per ruolo ora si paga in `src/test/setup.ts`, fuori dal primo `findBy*`);
  - nei test del frontend la data è fissa alle 12:00 e il fixture `rome()` usa `+02:00` (vale fino al 2026-10-25; innocuo perché le date sono fisse).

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
  - ~~nel modulo dell'evento speciale, orari pubblici non validi farebbero fallire `slotsForDay` e il modulo;~~ chiuso dal piano 6 (2026-10-20): il modulo è stato rimosso;
  - il test «clic sullo sfondo non chiude» della password temporanea non prova nulla.
