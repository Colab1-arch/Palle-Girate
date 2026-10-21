# HANDOFF PROGETTO — PALLE GIRATE (v2)

> Requisiti aggiornati al 2026-10-13; stato del lavoro (sezione 0) aggiornato al 2026-10-21. Sostituisce `requirments.txt` (v1).
> Le decisioni della sezione 3 prevalgono su qualsiasi indicazione contraria della v1.
> Le sezioni 1–7 sono la fotografia della fase di progettazione: da allora fa fede la spec `docs/superpowers/specs/2026-10-13-palle-girate-design.md` (ordine di prevalenza: spec, poi questa v2, poi la v1).

## 0. Stato del lavoro e istruzioni per la nuova chat

Agisci come **architetto software e sviluppatore senior**. Rispondi in italiano.

**Fase attuale:** la v1 è **completa e integrata in `main`**. Il **piano 6** (ritiro di prenotazioni speciali e serie ricorrenti, chiusure su più giorni) e il **piano 7** (restyling: `docs/superpowers/plans/2026-10-20-piano-7-restyling.md`) sono **fatti** sul ramo `debug/2026-10-20`, **non ancora integrati in `main`**. Restano l'integrazione del ramo, i controlli di rilascio da fare di persona e i punti minori del backlog.

**Remote git:** dal 2026-10-20 esiste il remote `origin` = https://github.com/Colab1-arch/Palle-Girate. Non è stato ancora caricato nulla: si fa `git push` solo su richiesta esplicita del proprietario.

Fatto finora:
1. Progettazione chiusa: spec in `docs/superpowers/specs/2026-10-13-palle-girate-design.md`.
2. Cinque piani scritti, implementati, rivisti e integrati in `main` (in `docs/superpowers/plans/`):
   - piano 1: fondamenta e nucleo di dominio;
   - piano 2: API HTTP e sicurezza;
   - piano 3: job automatici, contestazioni, cancellazione dell'account;
   - piano 4: frontend v1;
   - piano 5: Docker completo, sicurezza di produzione, backup e ripristino, E2E, documentazione.
3. Stato al 2026-10-20: `npm run verify` verde (554 test dopo il piano 6, 0 vulnerabilità, nessun segreto) e `npm run smoke` superato.
4. Il piano 6 (spec `docs/superpowers/specs/2026-10-20-eventi-chiusure-restyling-design.md`, Parte A) ha ritirato le prenotazioni speciali e le serie ricorrenti (migrazione 0007) e portato «Chiudi campo» a un intervallo di più giorni.
   Il piano 7 (stessa spec, restyling) ha dato all'app il nuovo aspetto: carattere Inter servito dall'app, superfici a schede, bacheca per sport con il campo scelto dall'app, accesso e registrazione in una pagina, agenda a calendario con i numeri del giorno e le cancellazioni tardive a parte.
   Stato al 2026-10-21, sul ramo `debug/2026-10-20`: `npm run verify` verde (611 test, 0 vulnerabilità, nessun segreto), `npm run smoke` e `npm run e2e` superati.
5. Telegram ed email non ci sono (decisione D21 della spec): è la reception ad avvisare i clienti.

Dove trovare le cose:
- `README.md`: avvio, sviluppo locale, comandi, test;
- `docs/operations.md`: aggiornamento, backup, ripristino, HTTPS;
- `docs/guida-admin.md`, `docs/guida-reception.md`: guide del gestionale;
- `docs/checklist-rilascio.md`: obbligatoria prima di mettere online;
- `docs/superpowers/backlog.md`: punti rinviati dalle revisioni, con il piano di riferimento.

Accesso in sviluppo (http://localhost:8080, Docker Desktop acceso):
- le password sono salvate solo come hash: non si possono recuperare;
- l'admin del database di sviluppo è `direzione`. Se la password è persa: `docker compose exec backend npm run admin:emergency-reset` in un terminale interattivo vero;
- `npm run e2e` crea l'account `e2e-reception` e clienti `e2e-…`; le password dell'ultima esecuzione stanno in `e2e/.auth/fixture-data.json` (ignorato da git).

Prossimi passi, chiedendo conferma a ogni passo:
1. **Integrare in `main`** il ramo `debug/2026-10-20` (piani 6 e 7), su richiesta del proprietario.
2. **Checklist di rilascio** (`docs/checklist-rilascio.md`). Da fare di persona: prova su un telefono vero, stampa reale della tessera ID-1, rilettura DE e FR da un madrelingua, conferma delle regole aperte con il cliente. Fattibili dalla chat: controllo del `.env`, primo backup e prova di ripristino.
3. Eventuali altri punti del backlog che non dipendono dal cliente (hardening nginx/Caddy, casi limite di backup e ripristino, crash della CLI con stdin da pipe, transazione unica in `cleanup.ts`, test CSRF del logout, test instabili, caricamento pigro di `/gestionale`).
4. Le regole confermate dal cliente vanno prima nella spec, poi in un piano.

Stile di comunicazione: risposte sintetiche, una domanda alla volta, preferibilmente a scelta multipla con un'opzione raccomandata.

**Priorità assolute:**
- impedire le doppie prenotazioni;
- applicare correttamente i limiti;
- conservare il prezzo originario;
- impedire che una tessera bloccata o non attivata possa prenotare.

---

## 1. Obiettivo

Web app per il centro sportivo **Palle Girate**. Gestisce:
- prenotazioni dei campi;
- tessere clienti;
- pagamenti in contanti;
- strike;
- account interni;
- notifiche automatiche.

L'obiettivo è eliminare le prenotazioni manuali e i conflitti. I clienti verificano le disponibilità e prenotano da soli.

## 2. Requisiti confermati (dalla v1, ancora validi)

### Stack e distribuzione
- Frontend React, backend Node.js, PostgreSQL 18. Container separati gestiti con Docker Compose.
- Si usa dal browser, senza app da installare. Nuovo indirizzo web, nessuna integrazione con il sito esistente.
- Responsive per **telefono, tablet e PC**, con priorità al mobile. Il desktop deve restare professionale e completo.
- Configurazione tramite variabili d'ambiente, segreti fuori dal codice, volume persistente per il DB.
- Healthcheck, migrazioni del DB, istruzioni di avvio/arresto/aggiornamento, documentazione per proprietario e admin.
- **Nessun backup automatico** (scelta voluta). Vanno spiegati i rischi di perdita dati e va fornita una procedura manuale di backup e ripristino (`pg_dump`/`pg_restore`, script documentato).

### Campi, orari e prezzi
| Campo | Quantità | Durata | Prezzo iniziale |
|---|---|---|---|
| Calcio | 1 | 90 min | 60 € |
| Tennis | 2 | 60 min | 18 € |
| Canestro | 1 | 60 min | 25 € |
| Bocce | 1 | 60 min | 10 € |

- Aperto tutti i giorni dalle 08:00 alle 23:00, a **fasce fisse**: calcio ogni 90 minuti (10 fasce), gli altri ogni 60 minuti (15 fasce). L'ultima fascia termina entro le 23:00.
- L'admin modifica prezzi (separatamente per ogni campo) e orari. La **durata non è modificabile** dalla normale configurazione.
- Ogni prenotazione **memorizza il prezzo al momento della conferma**: le modifiche ai prezzi non toccano le prenotazioni esistenti.
- Niente abbonamenti, pacchetti o crediti prepagati.

### Bacheca pubblica (senza login)
- Mostra disponibilità attuali e calendario del giorno, della settimana e delle 2 settimane successive. Indica fasce libere e occupate, prezzi e info sulla struttura.
- Le fasce occupate mostrano solo **«Prenotato»**, senza dati personali.
- Ha una vista con tutti i campi affiancati.
- È accessibile anche a chi ha la tessera bloccata.

### Regole di prenotazione
- Per prenotare serve una tessera **attiva** e non bloccata.
- La conferma è automatica se il campo è libero. Con due richieste simultanee sulla stessa fascia, una sola va a buon fine.
- Si possono avere più prenotazioni nello stesso giorno, ma **non in fasce sovrapposte**, anche su sport diversi.
- Una prenotazione occupa il campo subito, anche se non è ancora pagata.
- Giornate intere, eventi e casi speciali li gestisce la reception.
- Cancellazione gratuita fino a 2 ore prima dell'inizio.
- Sotto le 2 ore l'importo intero è dovuto, ma il campo torna comunque disponibile.

### Manutenzione e chiusure
- Admin e reception possono dichiarare un campo fuori servizio.
- Le prenotazioni future coinvolte vengono **annullate** e il cliente viene notificato. Nessuno spostamento automatico.
- Calendario e disponibilità restano coerenti.

### Pagamenti
- Solo contanti, alla reception, **prima dell'inizio**.
- Il personale registra il pagamento, collegato alla prenotazione e all'operatore.
- Chi arriva in ritardo e paga usa il tempo residuo. Niente pagamenti online.

### Strike: regole confermate
- Strike automatico se la prenotazione termina senza pagamento registrato (vale anche per la mancata presentazione).
- Gli strike si possono assegnare anche a mano.
- Con **2 strike la tessera è bloccata**: si può consultare la bacheca ma non prenotare.
- Multa = somma degli importi non pagati.
- Il cliente può contestare un pagamento. Ogni contestazione e ogni operazione amministrativa finisce nello **storico**.

### Ruoli
**Cliente**
- Gestisce solo il proprio account e le proprie prenotazioni.

**Reception**
- Gestisce le prenotazioni, comprese le speciali.
- Registra i pagamenti.
- Assegna strike manuali.
- Blocca e riattiva tessere.
- Dichiara campi fuori servizio.
- Non modifica prezzi, regole globali o permessi.

**Amministratore** (un solo account)
- Accesso completo al sistema.
- Crea, modifica e disattiva gli account della reception: nome utente e password temporanea, da cambiare al primo accesso.
- Gestisce prezzi, orari, regole e campi.
- Consulta statistiche, report e storico.

Per tutti gli account è previsto il recupero password.

### Lingue
- Italiano, inglese, tedesco e francese, **anche nel gestionale**.
- Lingua rilevata dal browser, modificabile manualmente.

### Tornei
- **Esclusi.** Non implementare iscrizioni, tabelloni o quote senza una nuova richiesta esplicita.

### Report
- Export in Excel/CSV di prenotazioni, clienti e pagamenti.
- Storico delle operazioni degli operatori.
- Statistiche di utilizzo e incassi, visibili in base ai permessi.

### Identità visiva
- Stile moderno, sportivo, **pulito e intuitivo**.
- Palette: verde scuro `#043725`, crema `#FBF1D6`, verde salvia `#93A670`.
- La prenotazione da smartphone deve essere particolarmente semplice.

---

## 3. Decisioni prese in progettazione (prevalgono sulla v1)

### Linguaggio
**D1. TypeScript ovunque.** Frontend e backend condividono tipi e schemi.

### Tessera e accesso
**D2. Tessera e attivazione in presenza.**
- L'account creato online nasce nello stato **"in attesa"**.
- In reception l'operatore verifica un documento, consegna la tessera fisica con QR e la **attiva**.
- **Solo dopo l'attivazione si può prenotare.**
- Il numero tessera viene generato alla creazione dell'account: casuale, univoco, non indovinabile. Il QR contiene solo il numero tessera.

**D3. Limite 3 prenotazioni in 14 giorni.**
- Si prenota al massimo **14 giorni avanti**.
- Contano solo le prenotazioni **attive** con inizio tra *adesso* e *adesso + 14 giorni*.
- Le prenotazioni giocate o cancellate, comprese le cancellazioni tardive, **non contano più**.

### Strike e debiti
**D4. Cancellazione tardiva (meno di 2 ore prima).**
- Funziona come la mancata presentazione: l'importo resta dovuto e il campo si libera.
- Se l'importo non è pagato entro la **fine della fascia originale**, scatta lo strike automatico e l'importo entra nella multa.

**D5. Gli strike NON scadono.**
- La regola dei 6 mesi della v1 è **eliminata**.
- La tessera resta bloccata finché la multa non viene pagata, oppure finché l'admin non interviene.

**D6. Pagare il dovuto azzera gli strike.**
- Saldare tutto il dovuto azzera gli strike, che siano 1 o 2, e sblocca la tessera.

**D7. Condoni solo dall'amministratore.**
- Solo l'admin può togliere strike o sbloccare **senza pagamento**: per esempio dopo una contestazione accolta, oppure togliendo l'ultimo strike.
- La motivazione è obbligatoria e viene registrata nello storico.
- La reception assegna strike manuali e registra i pagamenti, che azzerano gli strike.
- La reception può bloccare o riattivare tessere solo per motivi **non legati agli strike** (es. tessera persa o sostituita).

### Permessi della reception
**D8. Reception sui clienti: vede, crea, attiva; non modifica.**
- Vede i dati dei clienti.
- Crea account in presenza per chi non si è registrato online.
- Attiva o sostituisce la tessera.
- **Non modifica** nome, data di nascita, email o telefono: li modifica il cliente dal profilo, oppure l'admin.

### Prenotazioni
**D9. Prenotazioni ricorrenti solo per la reception.**
- I clienti prenotano solo fasce singole.
- La reception crea serie ricorrenti come prenotazioni speciali: **senza limite 3/14**, anche oltre i 14 giorni, sempre senza conflitti.

**D10. Prenotazioni speciali con cliente opzionale.**
- La reception può collegarle a un cliente con tessera: in quel caso valgono pagamento e strike.
- In alternativa usa un'etichetta libera (es. "Evento scuola"), senza strike automatici.
- In bacheca appaiono sempre come «Prenotato».

**D12. Modifica della prenotazione da parte del cliente.**
- Permessa solo fino a **2 ore prima** dell'inizio.
- È uno spostamento **atomico**: se la nuova fascia non è libera, resta la vecchia.
- Si applica il **prezzo attuale** del nuovo campo e della nuova fascia, come per una nuova conferma.
- Sotto le 2 ore si può solo cancellare (cancellazione tardiva).

### Account e dati
**D11. Cancellazione dell'account per anonimizzazione.**
- Il cliente la richiede dal profilo.
- Con **debiti aperti** la richiesta resta in attesa finché non salda.
- Poi le prenotazioni future vengono annullate, i dati personali sostituiti con "Cliente cancellato #id" e la tessera disattivata.
- Pagamenti e storico restano per la contabilità, senza dati identificativi.

**D13. Procedura di emergenza per l'amministratore.**
- L'admin recupera la password come gli altri utenti (via Telegram, vedi D14).
- In più, chi ha accesso al server lancia un **comando documentato** che reimposta la password admin con una temporanea.
- Il comando va reso **il più difficile possibile da eseguire per errore**, con **3 conferme successive**:
  1. avviso iniziale;
  2. «Sei sicuro? Non potrai rientrare!»;
  3. «Se sei sicuro premi Procedi».
- Ogni esecuzione viene registrata nello storico.
- Resta **un solo** account admin.

### Notifiche
**D14. Telegram al posto delle email.** Cambia la v1 in modo importante:
- **Nessun invio email.** Niente servizio SMTP. L'email resta solo come **dato di contatto** nel profilo.
- Il cliente **collega il proprio Telegram** al bot dell'app dal profilo, con un deep link e un token monouso. Il collegamento è **consigliato ma non obbligatorio**.
- Via bot il cliente riceve: conferme, cancellazioni, chiusure e manutenzioni, **promemoria 24 ore prima** e comunicazioni sulla cancellazione dell'account.
- La **verifica email al primo accesso è eliminata**: la sostituisce l'attivazione in presenza (D2).
- **Recupero password:** tramite bot Telegram, se collegato, oppure in reception (password temporanea da cambiare al primo accesso).
- **Staff:** notifiche nel gruppo Telegram privato per:
  - nuove prenotazioni;
  - cancellazioni;
  - prenotazioni non pagate;
  - strike;
  - richieste di assistenza;
  - eventi operativi.
- Le notifiche staff contengono il **minimo dei dati personali** (es. nome abbreviato e numero tessera).
- Bot token e ID del gruppo staff vanno nel `.env`.

### Server e repository
**D15. Server.**
- Server **personale**, con Docker già installato, **pulito** (nessun altro sito sulle porte 80/443).
- **Per ora non si collega né si fa il deploy.**
- Va preparato Docker Compose per l'uso locale, più la configurazione HTTPS pronta ma disattivata.
- Il dominio verrà indicato più avanti.

**D16. Git.**
- Creare un **repo git dedicato** dentro `progetto_PalleGirate` con un `.gitignore` completo: `.env`, `node_modules`, build, dump del DB, log, file dell'IDE e del sistema operativo.
- Il **remoto** (dove pubblicare) lo indicherà il cliente più avanti: non aggiungerlo per ora.
- Nota: anche la cartella utente `C:\Users\Ramon` risulta un repo git vuoto. Il repo del progetto deve restare separato. Va segnalato al cliente, ma non va modificato.

### Sicurezza
**D17. Chiavi, segreti e test di sicurezza.**
- **Segreti nel `.env`**, mai nel codice o nel git. Fornire un `.env.example` senza valori reali.
- **Password hashate con Argon2id**: hash, non cifratura reversibile. È lo standard: nemmeno chi ottiene il DB deve poterle recuperare.
- **Dati sensibili da poter rileggere** (telefono, chat ID Telegram, token di collegamento) **cifrati nel DB con AES-256-GCM**. La chiave sta nel `.env`; prevedere una procedura di rotazione della chiave.
- **Test di sicurezza obbligatori:**
  - test automatici sui permessi per ogni ruolo;
  - test di concorrenza sulle doppie prenotazioni;
  - `npm audit` e controllo delle dipendenze;
  - analisi statica (ESLint con regole di sicurezza);
  - scansione dei segreti;
  - verifica di rate limiting, header di sicurezza, protezione CSRF, cookie `httpOnly`/`Secure`/`SameSite` e validazione di tutti gli input.

---

## 4. Approccio tecnico scelto

**Backend Fastify + Kysely, SQL-first.** Il cliente lo ha scelto contro NestJS+Prisma e Express+Drizzle.
- **Fastify:** veloce, con validazione a schemi integrata.
- **Kysely:** query builder TypeScript tipizzato, con migrazioni SQL.
- **Doppie prenotazioni impedite dal database:** vincolo di esclusione PostgreSQL (`btree_gist` + `tstzrange` per campo), a prova di concorrenza anche in presenza di bug applicativi.
- **Limite 3/14 e divieto di fasce sovrapposte per lo stesso cliente:** applicati in transazione con lock per cliente (advisory lock o `SELECT … FOR UPDATE`), con test di concorrenza.
- **Sessioni lato server** salvate in PostgreSQL e **revocabili subito**, per esempio quando si blocca una tessera o si disattiva un account della reception.

## 5. Design — Blocco 1 di 3: architettura e componenti (presentato, IN ATTESA DI APPROVAZIONE)

### Servizi Docker Compose
- **`db`:** PostgreSQL 18, con volume persistente e healthcheck `pg_isready`.
- **`migrate`:** servizio one-shot che applica le migrazioni prima dell'avvio del backend.
- **`backend`:** Node.js 24 LTS con Fastify, API su `/api`. Nello stesso processo girano:
  - i **job pianificati** (strike automatici a fine fascia, promemoria a 24 ore), protetti da lock PostgreSQL contro le esecuzioni doppie;
  - il **bot Telegram** (grammY).
- **`frontend`:** build React servita da nginx, che fa anche da proxy per `/api` verso il backend. Stessa origine: cookie sicuri e niente CORS.
- **`caddy`:** reverse proxy con HTTPS automatico (Let's Encrypt), **pronto ma disattivato** (profilo `production`), da attivare quando si collega il server.

### Repository (monorepo con npm workspaces)
- **`apps/backend`:** moduli per dominio, ciascuno con route, servizio e accesso dati separati:
  - `auth`, `customers`, `cards`, `courts`;
  - `bookings`, `payments`, `strikes`;
  - `notifications`, `audit`, `reports`.
- **`apps/frontend`:** tre aree nella stessa SPA, con rotte protette per ruolo:
  - bacheca pubblica;
  - area cliente;
  - gestionale (reception/admin).
- **`packages/shared`:** schemi Zod, tipi condivisi e calcolo delle fasce orarie. Frontend e backend applicano le stesse regole.

### Frontend
- React con Vite, React Router e TanStack Query.
- Tailwind CSS, con la palette definita come token di colore.
- i18next (IT/EN/DE/FR) con rilevamento automatico della lingua.
- Layout **mobile-first**, con breakpoint per tablet e desktop.

### Tessera fisica
- Il gestionale genera la tessera stampabile con il QR.
- La reception scansiona il QR con la fotocamera di tablet o PC e apre subito la scheda cliente.

## 6. Contenuti previsti per i Blocchi 2 e 3 (da presentare)

### Blocco 2: dati e flussi
- **Tabelle principali:**
  - `users` (cliente/reception/admin);
  - `customers`, `cards`;
  - `courts`, `court_prices` (storico prezzi);
  - `bookings` (stato, prezzo memorizzato, tipo normale/speciale, serie ricorrente);
  - `payments` (con operatore);
  - `strikes`, `debts`/`fines`, `disputes`;
  - `court_closures`;
  - `sessions`;
  - `telegram_links`;
  - `audit_log`.
- **Stati della prenotazione:** confermata, pagata, cancellata, cancellata in ritardo, annullata per chiusura, non pagata con strike.
- **Flussi:**
  - prenotazione con vincolo di esclusione e lock per cliente;
  - modifica atomica;
  - cancellazione (gratuita o tardiva);
  - chiusura del campo;
  - pagamento, con azzeramento degli strike;
  - job a fine fascia, con strike e notifica;
  - multa e sblocco;
  - condono da parte dell'admin.
- **Fuso orario:** Europe/Rome. Timestamp `timestamptz`; fasce calcolate in ora locale, con gestione del cambio dell'ora legale.

### Blocco 3: sicurezza, integrazioni e operatività
- Autenticazione: sessioni, password temporanee, primo accesso, recupero via Telegram o reception.
- Matrice ruoli/permessi applicata sul server.
- Sicurezza (D17).
- Bot Telegram: collegamento del cliente e gruppo staff.
- i18n.
- Design system UI e schermate principali per mobile, tablet e desktop.
- Docker Compose e ambienti (dev/prod).
- Script manuali di backup e ripristino, con spiegazione dei rischi.
- Strategia di test: unità, integrazione su PostgreSQL reale, concorrenza, permessi, sicurezza, E2E.
- Documentazione per proprietario e admin.

## 7. Punti ancora aperti (da verificare nei Blocchi 2-3, senza inventare regole commerciali)
- Testi e contenuti delle "informazioni generali sulla struttura" in bacheca (indirizzo, contatti, foto).
- Dettaglio delle statistiche e dei report desiderati dall'admin.
- Flusso esatto della contestazione: il cliente scrive dove? Nella v1 era via email, ora va deciso: modulo in app o bot Telegram.
- Dominio e remoto git: verranno comunicati più avanti dal cliente.
