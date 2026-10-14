# Palle Girate — Piano 4: frontend v1 (semplice)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Questo piano è volutamente compatto, su richiesta del cliente: niente bozze, costruire subito. Ogni task dà requisiti, file e criteri di accettazione; il codice lo scrive l'implementatore seguendo le convenzioni del repository.

**Goal:** una web app React semplicissima sopra l'API del piano 2. Comprende:
- bacheca;
- prenotazione da telefono;
- area cliente;
- gestionale della reception e dell'admin, con il set «essenziale» (D22).

**Spec:** `docs/superpowers/specs/2026-10-13-palle-girate-design.md`, in particolare §9, §9.4 (D22, D23) e D21. Le API sono in `apps/backend/src/http/routes/*.ts`, gli schemi delle richieste in `packages/shared/src/schemas/api.ts`.

## Global Constraints

**Stack e versioni**
- Workspace `apps/frontend` (`@palle/frontend`). Versioni esatte:
  - React 19.3.0 e React DOM 19.3.0, con i tipi `@types/react` e `@types/react-dom` 19.3.0;
  - Vite 8.3.4 e `@vitejs/plugin-react` 6.1.2;
  - `react-router` 7.18.4 e `@tanstack/react-query` 5.104.2;
  - Tailwind CSS 4.3.3 e `@tailwindcss/vite` 4.3.3;
  - i18next 26.4.4, react-i18next 17.0.16, `i18next-browser-languagedetector` 8.2.1;
  - `qrcode` 1.5.4 e `@types/qrcode` 1.5.6;
  - per i test: jsdom 30.1.2, `@testing-library/react` 16.3.3, `@testing-library/user-event` 14.6.8, `@testing-library/jest-dom` 7.0.1;
  - `eslint-plugin-react-hooks` 7.1.1.
- **Adattamenti all'API reale:** se una di queste librerie ha un'API diversa da quella attesa, si fa l'adattamento minimo e lo si documenta nel report.

**TypeScript e test**
- TypeScript strict, ESM, file con fine riga LF. Il lint della radice (`eslint .`, strictTypeChecked + security + react-hooks) deve restare pulito.
- `npm run verify` dalla radice deve passare. Il frontend ha gli script `typecheck`, `test` e `build`, ed è incluso nei comandi dei workspace.

**Accesso all'API**
- Solo l'API esistente. Si usano gli schemi Zod di `@palle/shared` quando servono, importando dai sorgenti: Vite risolve con l'alias, come nel `vitest.config` del backend.
- Il client HTTP:
  - usa `credentials: 'same-origin'`;
  - salva il `csrfToken` restituito da `/api/auth/login`, `/api/auth/me` e `/api/auth/change-password`;
  - invia `x-csrf-token` su POST, PUT, PATCH e DELETE;
  - imposta `content-type: application/json` **solo** quando c'è un corpo.
- **Errori:** l'API risponde `{ error: { code, details? } }`. L'interfaccia mostra sempre un messaggio in parole semplici, preso da `errors.<CODICE>` nel file di traduzione, mai il codice tecnico.
- **Orari:** si mostrano sempre in `Europe/Rome` con `Intl` (data, ora e prezzo in euro); gli istanti si inviano in ISO con il fuso (`toISOString()`).

**Semplicità (D21)**
- Testo base ≥ 18 px, pulsanti e aree di tocco ≥ 44 px, una sola azione principale per schermata.
- Conferma esplicita prima di prenotare, cancellare, incassare o chiudere un campo.
- Nessun menu annidato. Gli stati non sono mai affidati solo al colore: c'è sempre anche il testo.

**Colori (token Tailwind)**
- `brand` `#043725`: testo e azioni principali.
- `cream` `#FBF1D6`: sfondo.
- `sage` `#93A670`: solo superfici e accenti, mai testo su crema.
- Stati con contrasto WCAG AA: libero, occupato, chiuso, passato, non pagato.

**Lingue (D23)**
- Namespace `public`, in IT, EN, DE e FR, per bacheca, accesso, registrazione e area cliente.
- Namespace `staff` solo in IT, per il gestionale.
- Rilevamento: `localStorage`, poi browser; fallback `it`. Selettore della lingua solo nelle aree pubblica e cliente.

**Funzioni nascoste (D22):** l'interfaccia **non** mostra serie ricorrenti, strike manuali, regole avanzate, sostituzione della tessera e fotocamera QR.

**Sviluppo:** Vite sulla porta 5173 con `strictPort`, con proxy `/api` verso `http://127.0.0.1:3000`. In `.env.example` il commento di `APP_ORIGIN` deve dire che in sviluppo con Vite vale `http://localhost:5173`; il `.env` locale va aggiornato di conseguenza, senza stampare segreti.

## Task

### Task F1 — Fondamenta
**Cosa costruire:**
- **Infrastruttura:**
  - workspace `apps/frontend`, con Vite, React, TypeScript, Tailwind 4 (token nel CSS con `@theme`) e la configurazione di Vitest e jsdom;
  - l'integrazione con ESLint della radice (aggiungere il plugin react-hooks per i file `.tsx`).
- **Client e stato:**
  - client API (`src/lib/api.ts`), con la classe `ApiError { status, code, details }` e la gestione del token CSRF;
  - provider di TanStack Query;
  - contesto di autenticazione basato su `GET /api/auth/me` (401 = anonimo).
- **i18n:** namespace `public` nelle 4 lingue, namespace `staff` in IT, messaggi di errore per tutti i codici di `DomainErrorCode` più `INTERNAL`, `TOO_MANY_REQUESTS` e `INVALID_INPUT`.
- **Router:**
  - aree pubblica (`/`), cliente (`/area`) e gestionale (`/gestionale`), con guardie per ruolo;
  - utente con `mustChangePassword` → sempre `/cambia-password`.
- **Layout:** header con nome «Palle Girate», link essenziali, selettore della lingua dove serve, «Esci».
- **Pagine:**
  - **Accedi:** con login riuscito porta all'area giusta per ruolo.
  - **Registrati:** dopo la registrazione mostra il numero tessera e il messaggio «passa in reception con un documento per attivare la tessera».
  - **Cambia password:** mostra il motivo dell'errore `WEAK_PASSWORD` in parole semplici.
- **Script npm:** `dev`, `build`, `preview`, `typecheck`, `test`. `README.md` aggiornato con l'avvio di frontend e backend insieme.

**Test:**
- il client API (header CSRF solo sui metodi che modificano dati, parsing degli errori, nessun `content-type` senza corpo);
- le chiavi del namespace `public` presenti in tutte e 4 le lingue;
- la guardia che reindirizza al cambio password;
- il login che porta all'area corretta, con fetch simulato.

### Task F2 — Bacheca, prenotazione e area cliente
**Bacheca (`/`):**
- Selettore del giorno: oggi più 14 giorni, a pulsanti scorrevoli.
- Tabella con i campi affiancati e le fasce:
  - su telefono scorre in orizzontale, con la colonna degli orari fissa;
  - ogni cella mostra «Libero», «Prenotato», «Chiuso» o «Passato», con colore e testo.
- Prezzi e informazioni sulla struttura da `/api/public/info`.

**Prenotazione:**
- Toccando una fascia libera:
  - se non hai fatto l'accesso, vai all'accesso e poi torni al giorno e alla fascia scelti;
  - altrimenti si apre una finestra di conferma con campo, giorno, ora, prezzo e «Cancellazione gratuita fino a 2 ore prima».
- Prenotazione via `POST /api/me/bookings`.
- Gli errori di dominio danno un messaggio chiaro. Per esempio, con `CARD_NOT_ACTIVE`: «La tua tessera non è ancora attiva: passa in reception».

**Area cliente (`/area`):**
- **Le mie prenotazioni** (prossime e passate):
  - **Cancella:** la conferma spiega se è gratuita o tardiva («importo comunque dovuto»), in base a `cancellation`.
  - **Sposta:** scegli un nuovo giorno e una nuova fascia, poi `modify`.
- **Stato:**
  - stato della tessera in parole semplici;
  - strike attivi;
  - debito aperto («da pagare in reception»).
- **Profilo:** modifica dei dati (`PATCH /api/me/profile`) e cambio password.

**Test:**
- rendering degli stati delle fasce;
- testo della conferma di cancellazione, gratuita e tardiva;
- reindirizzamento all'accesso da una fascia libera quando non hai fatto l'accesso;
- invio della prenotazione con l'istante corretto in ISO.

### Task F3 — Gestionale reception (solo italiano)
**Layout:** per PC e tablet, con menu laterale piatto: Agenda, Cerca cliente, Nuovo cliente, Evento speciale, Chiudi campo, Non pagate, Rimborsi.

**Agenda (`/gestionale`):**
- Giorno selezionabile.
- Campi in colonna e fasce in riga.
- Ogni prenotazione mostra nome o etichetta, tessera e stato del pagamento.
- Azione «Incassa» con conferma, poi `POST /api/staff/bookings/:id/payments`.
- Azione «Dettaglio», che apre il dettaglio da `GET /api/staff/bookings/:id`.

**Cerca:** un unico campo per nome, email o numero tessera. Con Invio:
- un numero tessera esatto (`GET /api/staff/cards/by-number/:n`) apre subito la scheda;
- altrimenti mostra l'elenco dei risultati.

**Scheda cliente (`/gestionale/clienti/:id`):**
- dati e telefono;
- tessera, con le azioni «Attiva» e «Blocca» (motivo «smarrita» o «altro») oppure «Sblocca»;
- strike attivi;
- debito, con «Salda tutto» e conferma;
- prenotazioni, con «Incassa» e «Cancella»;
- «Password temporanea»: mostra la password una sola volta, in grande;
- «Prenota per questo cliente» (`POST /api/staff/bookings`);
- «Stampa tessera».

**Nuovo cliente:** modulo con la stessa validazione dello schema condiviso. Al termine mostra numero tessera, password temporanea e il pulsante «Stampa tessera».

**Tessera stampabile (`/gestionale/tessera/:customerId`):**
- Formato ID-1 (85,6 × 54 mm) con CSS di stampa.
- Contiene nome, numero tessera e QR del solo numero, generato con `qrcode` come data URL.

**Evento speciale:** campo, giorno, ora di inizio sulla griglia, numero di fasce, poi cliente (ricerca) oppure etichetta; prezzo diverso solo con nota. Invio con `POST /api/staff/bookings/special`.

**Chiudi campo:** campo, dalle/alle e motivo, con conferma che dice «le prenotazioni coinvolte verranno annullate». Invio con `POST /api/staff/closures`; il risultato mostra quante prenotazioni sono state annullate.

**Non pagate e rimborsi:** elenchi con «Incassa» o «Rimborsato» e conferma.

**Test:**
- la ricerca per numero tessera va diretta alla scheda;
- la conferma dell'incasso chiama l'endpoint giusto;
- la password temporanea è visibile solo dopo la generazione e non viene salvata;
- la tessera stampabile contiene un QR con il numero.

### Task F4 — Gestionale admin (solo italiano)
Le voci di menu aggiuntive sono visibili solo all'admin.

- **Prezzi:** elenco dei campi con prezzo modificabile, poi `PUT /api/admin/courts/:id/price` con conferma.
- **Orari:** apertura e chiusura, poi `PATCH /api/admin/settings` con `{ hours }`. Mostra l'avviso con il numero di prenotazioni future fuori orario restituite.
- **Account reception:**
  - elenco;
  - «Nuovo» (login): mostra la password temporanea una sola volta;
  - «Disattiva», «Riattiva», «Nuova password temporanea».
- **Annullo di un pagamento:** nel dettaglio della prenotazione, l'admin vede «Annulla pagamento» sui pagamenti non annullati. La motivazione è obbligatoria; invio con `POST /api/admin/payments/:id/void`.
- **Condoni** (nella scheda cliente, solo admin):
  - «Rimuovi strike» con nota obbligatoria;
  - «Condona» il debito di una prenotazione in multa o cancellata in ritardo, con nota obbligatoria.

**Nessuna interfaccia** per le regole avanzate, gli strike manuali, le serie e la sostituzione della tessera (D22).

**Test:**
- le voci admin non compaiono alla reception;
- l'annullo del pagamento richiede la motivazione;
- la password temporanea di un nuovo account viene mostrata una sola volta.

## Fine
- Revisione finale dell'intero branch.
- `npm run verify` deve passare.
- Prova manuale con backend e frontend avviati:
  - `npm run dev -w @palle/backend` e `npm run dev -w @palle/frontend`;
  - `GET http://localhost:5173/` deve rispondere con la pagina e `GET http://localhost:5173/api/health` con `{"status":"ok"}` attraverso il proxy.
