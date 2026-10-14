# Palle Girate — Specifica di progetto

- **Data:** 2026-10-13
- **Stato:** in revisione da parte del cliente
- **Fonti:** `requirments.txt` (v1) e `HANDOFF_PalleGirate_v2.md` (v2). In caso di conflitto prevale questa spec, poi la v2, poi la v1.
- **Revisione 2026-10-14 (D21): Telegram eliminato, nessun server email, massima semplicità.**
  - **Prevalenza:** questa decisione prevale su ogni parte del documento che parla di Telegram (§2.5, §2.8, §2.9, §2.11, §5.2 `telegram_links`, §6.7, §7.1, §8, §9.2).
  - **Notifiche:** nessuna notifica esce dall'app.
    - Gli eventi continuano a essere registrati internamente (`notification_outbox`), senza invio, per un eventuale uso futuro.
    - Lo staff vede ciò che serve nel gestionale (agenda, non pagate, contestazioni).
    - Il cliente vede lo stato delle sue prenotazioni nell'app.
  - **Recupero password:** solo in reception, con una password temporanea.
  - **Funzioni già realizzate che risultassero troppo complesse:** non si rimuovono, si **nascondono** dall'interfaccia.

---

## 1. Obiettivo e perimetro

Web app per il centro sportivo **Palle Girate**. Sostituisce le prenotazioni manuali: i clienti verificano le disponibilità e prenotano da soli, il personale gestisce tessere, pagamenti in contanti, strike e casi speciali.

**Priorità assolute**, in ordine:
1. impedire le doppie prenotazioni;
2. applicare correttamente i limiti;
3. conservare il prezzo originario di ogni prenotazione;
4. impedire che una tessera bloccata o non attivata possa prenotare.

**Fuori perimetro:**
- tornei (iscrizioni, tabelloni, quote);
- pagamenti online;
- abbonamenti, pacchetti, crediti prepagati;
- invio di email (nessun server email, D21);
- backup automatici;
- Telegram in qualunque forma: bot, notifiche, recupero password (D21);
- integrazione con il sito esistente.

## 2. Requisiti funzionali

### 2.1 Campi, orari, prezzi

| Campo | Quantità | Durata fascia | Prezzo iniziale |
|---|---|---|---|
| Calcio | 1 | 90 min | 60 € |
| Tennis | 2 (Tennis 1, Tennis 2) | 60 min | 18 € |
| Canestro | 1 | 60 min | 25 € |
| Bocce | 1 | 60 min | 10 € |

- Apertura iniziale tutti i giorni, 08:00–23:00, a **fasce fisse**. Le fasce partono dall'orario di apertura e si susseguono finché la successiva termina entro l'orario di chiusura:
  - calcio: 10 fasce (08:00, 09:30 … 21:30);
  - altri campi: 15 fasce (08:00 … 22:00).
- L'admin modifica gli orari di apertura e i prezzi, separatamente per ogni campo (anche i due campi da tennis).
  - Le modifiche valgono per le nuove operazioni.
  - Le prenotazioni esistenti mantengono prezzo e orario.
  - Se un cambio d'orario lascia prenotazioni future fuori dal nuovo orario, il gestionale le mostra in un avviso. Non vengono toccate automaticamente.
- La durata della fascia **non è modificabile** dalle API né dall'interfaccia.
- Ogni prenotazione memorizza il prezzo in vigore al momento della conferma.

### 2.2 Bacheca pubblica (senza login)

- Mostra:
  - le disponibilità attuali;
  - il calendario di oggi, della settimana e delle 2 settimane successive;
  - le fasce libere e occupate;
  - i prezzi correnti;
  - le informazioni sulla struttura.
- Le fasce occupate mostrano solo **«Prenotato»**, anche per le prenotazioni speciali. Nessun dato personale viene mai inviato dall'API pubblica.
- I campi fuori servizio mostrano **«Chiuso»**.
- Ha una vista con tutti i campi affiancati.
- È accessibile anche agli utenti con la tessera bloccata.
- Le informazioni sulla struttura sono testi in IT/EN/DE/FR modificabili dall'admin. In questa fase non si inventa alcun contenuto: il primo avvio mostra un testo segnaposto.

### 2.3 Account cliente e tessera (D2)

**Registrazione online**
- Dati richiesti: nome, cognome, data di nascita, email, telefono, password.
- L'età si calcola dalla data di nascita.
- L'email è un dato di contatto e serve per il login. Non viene verificata (D14).
- L'account nasce con la tessera **in attesa** (`pending`).

**Numero tessera**
- Generato alla creazione: 10 caratteri in alfabeto Crockford base32, da CSPRNG, univoco.
- Il QR contiene solo il numero tessera.

**Attivazione in presenza**
- L'operatore verifica un documento d'identità e consegna la tessera fisica stampata con il QR, poi la **attiva**.
- Si registrano solo l'operatore e la data, **non** gli estremi del documento (minimizzazione).

**Creazione in reception**
- La reception può creare l'account di chi non si è registrato online, con gli stessi dati.
- La tessera viene attivata subito.
- Il cliente riceve una password temporanea, da cambiare al primo accesso.

**Sostituzione della tessera**
- Per esempio in caso di smarrimento.
- La vecchia tessera passa a `replaced`; ne viene generata una nuova con un nuovo numero.
- Strike e debiti restano sul cliente.

**Una persona, una tessera:** al massimo una tessera non sostituita per cliente.

**Idoneità a prenotare** (verificata a ogni prenotazione, in transazione):
- account `active`;
- tessera `active`;
- strike attivi < 2.

### 2.4 Regole di prenotazione

**Prenotazione standard** (cliente, oppure reception per conto di un cliente)
- Il cliente deve essere idoneo (§2.3).
- La fascia deve:
  - essere sulla griglia del campo;
  - iniziare dopo l'istante attuale ed entro **14 giorni** (`starts_at <= now + 14 giorni`);
  - essere su un campo attivo, non chiuso.
- **Limite 3/14 (D3):**
  - si contano le prenotazioni standard del cliente con `state='active'` e `starts_at` in `[now, now + 14 giorni]`;
  - con 3 o più prenotazioni conteggiate, la nuova viene rifiutata;
  - le prenotazioni giocate, cancellate (anche tardive) o annullate non contano.
- **Fasce sovrapposte:** lo stesso cliente non può avere prenotazioni standard sovrapposte, nemmeno su sport diversi.
- **Conferma:** automatica se il campo è libero. Il campo è occupato subito, anche se la prenotazione non è ancora pagata.

**Prenotazione speciale** (solo reception e admin; D9, D10)
- Copre una o più fasce consecutive sulla griglia di un campo, fino a una giornata intera.
- È collegata a un cliente con tessera **oppure** porta un'etichetta libera (es. «Evento scuola»).
- **Se collegata a un cliente:**
  - il cliente deve essere idoneo;
  - valgono pagamento e strike;
  - **non** valgono il limite 3/14, l'orizzonte di 14 giorni e il divieto di sovrapposizione per cliente.
- **Con etichetta:** niente strike automatici.
- **Prezzo:** di default è la somma dei prezzi correnti delle fasce. La reception può indicare un importo diverso, con nota obbligatoria registrata nello storico *(assunzione A6)*.
- **Serie ricorrenti:** si creano indicando giorno della settimana, fascia, data di inizio e data di fine. La serie si crea **tutta o niente**:
  - prima della conferma il gestionale mostra le occorrenze in conflitto;
  - la reception può escluderle esplicitamente e confermare le restanti.
- In bacheca appaiono sempre come «Prenotato».

**Modifica da parte del cliente (D12)**
- Consentita solo se mancano almeno 2 ore all'inizio e la prenotazione non è già pagata *(assunzione A1)*.
- È uno spostamento atomico: la vecchia prenotazione viene cancellata e la nuova creata nella stessa transazione. Se la nuova fascia non è libera resta la vecchia.
- Alla nuova prenotazione si applica il **prezzo attuale**.
- Il limite 3/14 si calcola escludendo la prenotazione che viene spostata.

**Cancellazione**
- **Gratuita:** con almeno 2 ore di anticipo sull'inizio (esattamente 2 ore incluse). Diventa `cancelled`, nulla è dovuto.
- **Tardiva (D4):** con meno di 2 ore di anticipo, purché prima dell'inizio. Diventa `late_cancelled`.
  - L'importo intero resta dovuto e il campo torna disponibile.
  - Se non viene pagato entro la fine della fascia originale scatta lo strike automatico.
- **Dopo l'inizio:** il cliente non può più cancellare.
- **Prenotazioni già pagate:** non si cancellano né si modificano dall'app. Se ne occupa la reception, che restituisce i contanti e registra lo storno *(assunzione A1)*.
- **Reception:** cancella per conto del cliente con le **stesse regole**. Solo l'admin può applicare eccezioni (condono).

### 2.5 Manutenzione e chiusure

- Admin e reception dichiarano un campo fuori servizio per un intervallo (inizio, fine, motivo).
- Le prenotazioni attive che si sovrappongono all'intervallo:
  - diventano `closure_cancelled`;
  - non generano alcun debito;
  - vengono notificate al cliente via Telegram, se collegato, e al gruppo staff;
  - non vengono spostate automaticamente.
- Le prenotazioni già pagate e annullate per chiusura finiscono nella lista **«Rimborsi da effettuare»**.
- La bacheca mostra il campo come «Chiuso» nell'intervallo. In quell'intervallo non si accettano nuove prenotazioni.

### 2.6 Pagamenti

- Solo contanti, alla reception. Il personale registra il pagamento, collegato a prenotazione, importo e operatore.
- Il pagamento è previsto prima dell'inizio, ma si registra anche durante la fascia. Chi arriva in ritardo e paga usa il tempo residuo.
- Dopo la fine della fascia, il pagamento salda il debito (multa).
- L'importo registrato è sempre l'**intero** prezzo memorizzato: niente pagamenti parziali.
- **«Salda tutto»** registra in un'unica transazione i pagamenti di tutti i debiti aperti del cliente.
- **Storno per rimborso:** reception e admin, con motivazione obbligatoria.
- **Annullamento di un pagamento registrato per errore:** solo admin, con motivazione obbligatoria.
  Annullare un pagamento ripristina gli strike che quel pagamento aveva azzerato (D18), e la prenotazione torna in multa se il suo strike è di nuovo attivo.
- I pagamenti non si cancellano mai.

### 2.7 Strike, blocco, multa (D4–D7, D18)

**Strike automatico**
- Si genera quando la fascia termina con `payment_state='due'`, su una prenotazione collegata a un cliente: attiva non pagata (anche per mancata presentazione) oppure cancellata in ritardo e non pagata.
- La prenotazione passa a `unpaid_strike`.

**Strike manuale**
- Lo assegnano reception e admin, con motivazione obbligatoria. Non ha un importo.

**Blocco e debito**
- **Blocco:** con **2 o più strike attivi** il cliente non può prenotare. Il blocco è derivato dal conteggio degli strike, non è uno stato della tessera.
- **Gli strike non scadono (D5).**
- **Multa:** è la somma dei prezzi delle prenotazioni in `unpaid_strike`. È calcolata, non memorizzata.
- **Debito aperto:** è la multa più le cancellazioni tardive non ancora pagate.

**Azzeramento (D6, D18)**
- Si attiva quando un pagamento salda una prenotazione in `unpaid_strike` **e** porta a zero la multa del cliente (nessuna prenotazione rimasta in `unpaid_strike`).
- In quel caso **tutti** gli strike attivi vengono azzerati, compresi quelli manuali, e il blocco cade.
- Il pagamento di una prenotazione normale (non ancora in multa) **non** azzera gli strike.
- Gli strike manuali di un cliente senza multa li rimuove solo l'admin.

**Condoni (D7)** — solo admin, con motivazione obbligatoria registrata nello storico. L'admin può:
- rimuovere un singolo strike;
- condonare il debito di una prenotazione: diventa `waived` e lo strike collegato viene azzerato.

**Blocchi della reception:** la reception blocca e riattiva le tessere solo per motivi **non legati agli strike** (smarrimento, sostituzione, altro). Non può rimuovere strike.

### 2.8 Contestazioni e assistenza (D19)

- Il cliente invia contestazioni e richieste di assistenza da un **modulo nell'area cliente**. La contestazione può essere collegata a una prenotazione, a un pagamento o a uno strike.
- Il gruppo staff riceve una notifica Telegram.
- L'admin chiude la contestazione come accolta o respinta, con una motivazione. Se la accoglie applica un condono (§2.7).
- Il cliente vede l'esito nel profilo e lo riceve via Telegram, se collegato.
- Tutto viene registrato nello storico.

### 2.9 Cancellazione dell'account (D11)

- Il cliente la richiede dal profilo.
- **Con un debito aperto:** l'account passa a `deletion_pending` e resta in attesa finché il debito non è saldato (o condonato). Il cliente viene informato.
- **Quando non ci sono debiti**, si eseguono nell'ordine:
  1. annullamento senza costi delle prenotazioni future (quelle già pagate entrano nei «Rimborsi da effettuare»);
  2. messaggio finale via Telegram;
  3. sostituzione dei dati personali con «Cliente cancellato #id», cancellazione di telefono, chat Telegram e testi delle contestazioni;
  4. disattivazione della tessera;
  5. revoca delle sessioni;
  6. disattivazione del login.
- Pagamenti, prenotazioni passate e storico restano per la contabilità, senza dati identificativi.

### 2.10 Ruoli e permessi

| Azione | Cliente | Reception | Admin |
|---|---|---|---|
| Consultare la bacheca | ✓ (anche senza login) | ✓ | ✓ |
| Prenotare per sé (se idoneo), modificare e cancellare le proprie prenotazioni | ✓ | — | — |
| Prenotazioni standard per conto di clienti, speciali, ricorrenti | — | ✓ | ✓ |
| Vedere i dati dei clienti | solo i propri | ✓ | ✓ |
| Creare clienti in presenza, attivare e sostituire tessere | — | ✓ | ✓ |
| Modificare l'anagrafica (nome, nascita, email, telefono) | solo la propria | — | ✓ |
| Generare la password temporanea di un cliente | — | ✓ | ✓ |
| Registrare pagamenti, storni per rimborso | — | ✓ | ✓ |
| Annullare un pagamento registrato per errore | — | — | ✓ |
| Assegnare strike manuali | — | ✓ | ✓ |
| Rimuovere strike, condonare debiti, accogliere contestazioni | — | — | ✓ |
| Bloccare e riattivare tessere (motivi non legati agli strike) | — | ✓ | ✓ |
| Dichiarare chiusure dei campi | — | ✓ | ✓ |
| Prezzi, orari, regole, campi, informazioni sulla struttura | — | — | ✓ |
| Creare, modificare e disattivare account reception | — | — | ✓ |
| Statistiche, report, export, storico | — | — | ✓ |
| Inviare contestazioni e richieste di assistenza | ✓ | — | — |
| Vedere contestazioni e richieste | le proprie | ✓ | ✓ |

- Esiste **un solo** admin, garantito da un vincolo nel database.
- Gli account reception li crea l'admin con nome utente e password temporanea, da cambiare al primo accesso.

### 2.11 Notifiche (D14, superata da D21)

> **D21:** nessuna notifica viene inviata: niente email e niente Telegram. Gli eventi qui sotto vengono solo registrati internamente (`notification_outbox`), senza invio, per un eventuale uso futuro.
> - Il cliente vede tutto nell'app (stato delle prenotazioni, strike, debito).
> - Lo staff lo vede nel gestionale (agenda, non pagate, contestazioni, rimborsi).
>
> Il testo che segue descrive il progetto originale, **non attivo**.

Non si inviano email. Le notifiche passano solo da Telegram.

**Al cliente**, se ha collegato Telegram, nella sua lingua:
- conferma, modifica e cancellazione della prenotazione;
- annullamento per chiusura;
- promemoria 24 ore prima;
- strike e blocco;
- esito delle contestazioni;
- comunicazioni sulla cancellazione dell'account;
- link per il recupero password.

Il collegamento è consigliato ma facoltativo.

**Promemoria a 24 ore:** si invia una volta sola per prenotazione. Chi prenota con meno di 24 ore di anticipo non lo riceve.

**Al gruppo staff** (ID nel `.env`, lingua configurabile, default IT). Eventi notificati:
- nuove prenotazioni;
- cancellazioni;
- prenotazioni non pagate;
- strike;
- contestazioni e richieste di assistenza;
- eventi operativi: chiusure, reset di emergenza dell'admin, notifiche non consegnate.

Contengono il **minimo dei dati personali**: iniziale del nome, cognome, ultime 3 cifre della tessera. Esempio: «Nuova prenotazione · Tennis 1 · 14/10 18:00 · M. Rossi · tessera …Q2F».

### 2.12 Report e statistiche (D20)

Sono riservati all'admin e si filtrano per periodo:
- **occupazione:** per campo, sport e fascia oraria;
- **incassi:** per periodo e per operatore;
- **situazione aperta:** prenotazioni non pagate, strike attivi, multe aperte;
- **export CSV e XLSX** di prenotazioni, clienti e pagamenti. Il CSV è in UTF-8 con BOM e separatore `;`, così Excel in italiano lo apre correttamente;
- **storico delle operazioni**, consultabile e filtrabile per operatore, azione e periodo.

### 2.13 Lingue

- Italiano, inglese, tedesco e francese, **anche nel gestionale**.
- Lingua rilevata dal browser e modificabile manualmente. Per gli utenti autenticati si salva nel profilo.
- I testi tedeschi e francesi li scrive lo sviluppatore; **vanno riletti da un madrelingua** prima della messa in produzione.

---

## 3. Registro delle decisioni

**Dalla v2 (D1–D17)**
- D1. TypeScript ovunque.
- D2. Tessera e attivazione in presenza.
- D3. Limite di 3 prenotazioni in 14 giorni.
- D4. Cancellazione tardiva.
- D5. Gli strike non scadono.
- D6. Pagare il dovuto azzera gli strike.
- D7. Condoni solo dall'admin.
- D8. La reception vede, crea e attiva i clienti, ma non ne modifica i dati.
- D9. Prenotazioni ricorrenti solo per la reception.
- D10. Prenotazioni speciali con cliente opzionale.
- D11. Cancellazione dell'account per anonimizzazione.
- D12. Modifica atomica fino a 2 ore prima.
- D13. Reset di emergenza dell'admin.
- D14. Telegram al posto delle email. **Superata da D21.**
- D15. Server non ancora collegato.
- D16. Repo git dedicato.
- D17. Segreti e test di sicurezza.

I testi completi sono in `HANDOFF_PalleGirate_v2.md`, §3.

**Nuove (progettazione del 2026-10-13)**
- **D18.** Saldare l'intero debito azzera **tutti** gli strike, anche quelli manuali. Gli strike manuali senza debito li toglie solo l'admin.
- **D19.** Contestazioni e assistenza arrivano tramite un modulo nell'app; lo staff le vede nel gestionale (con D21 non c'è più l'avviso su Telegram).
- **D20.** Report della prima versione: il set essenziale descritto al §2.12.

**Nuove (2026-10-14)**
- **D21.** Telegram eliminato e nessun server email: il cliente vuole una web app il più semplice possibile.
  - Nessuna notifica esterna; gli eventi restano solo registrati internamente.
  - Recupero password solo in reception.
  - Le funzioni già realizzate che risultassero troppo complesse si nascondono dall'interfaccia, non si rimuovono. Si potranno aggiungere funzioni in futuro.

**Assunzioni** (prese in progettazione, da confermare in revisione)
- **A1.** Il cliente non modifica né cancella una prenotazione già pagata: se ne occupa la reception (rimborso in contanti e storno).
- **A2.** I clienti accedono con l'email, lo staff con il nome utente.
- **A3.** Sessioni: 30 giorni scorrevoli per i clienti, 12 ore per lo staff.
- **A4.** I token monouso (collegamento Telegram, reset password) si salvano come hash SHA-256 invece che cifrati: si confrontano soltanto, nessuno li rilegge.
- **A5.** Nessuna tabella delle multe: la multa è calcolata.
- **A6.** Le prenotazioni speciali hanno come prezzo predefinito la somma delle fasce; la reception può cambiarlo con una nota.
- **A7.** Gli account mai attivati non vengono eliminati automaticamente. Un'eventuale politica di pulizia si decide più avanti.

---

## 4. Architettura

### 4.1 Stack

| Livello | Tecnologia |
|---|---|
| Linguaggio | TypeScript (strict) |
| Backend | Node.js 24 LTS, Fastify 5, Kysely (SQL-first), Zod, grammY, `argon2`, pino, Luxon (fuso Europe/Rome) |
| Database | PostgreSQL 18, estensione `btree_gist` |
| Frontend | React 19, Vite, React Router, TanStack Query, Tailwind CSS, i18next, lettore QR via browser |
| Test | Vitest, Testcontainers (PostgreSQL reale), Playwright |
| Qualità e sicurezza | ESLint (`typescript-eslint` strict, `eslint-plugin-security`), `npm audit`, gitleaks |
| Esecuzione | Docker Compose; nginx per il frontend; Caddy per HTTPS in produzione |

Le versioni esatte delle dipendenze si fissano nel piano di implementazione.

### 4.2 Servizi Docker Compose

- **`db`:** PostgreSQL 18, volume persistente, healthcheck `pg_isready`. Non è esposto all'host, tranne in sviluppo (solo `127.0.0.1`).
- **`migrate`:** one-shot, applica le migrazioni con il ruolo DB `owner`. Il backend parte solo dopo che `migrate` è terminato con successo.
- **`backend`:** Fastify, API su `/api`. Nello stesso processo girano:
  - i **job pianificati** (strike a fine fascia, promemoria, invio dell'outbox), con advisory lock PostgreSQL contro le esecuzioni doppie;
  - il **bot Telegram** in long polling, che non richiede un dominio pubblico.
- **`frontend`:** build React servita da nginx, che fa anche da proxy per `/api` verso il backend. Stessa origine: niente CORS, cookie sicuri.
- **`caddy`:** HTTPS automatico (Let's Encrypt), nel profilo `production`, **disattivato** finché non si collega il server (D15).

### 4.3 Struttura del repository (monorepo con npm workspaces)

```
progetto_PalleGirate/
├─ apps/
│  ├─ backend/
│  │  ├─ src/
│  │  │  ├─ modules/        # auth, customers, cards, courts, bookings, payments,
│  │  │  │                  # strikes, disputes, closures, notifications, audit, reports, settings
│  │  │  │  └─ <modulo>/    # routes.ts · service.ts · repository.ts · *.test.ts
│  │  │  ├─ jobs/           # end-of-slot, reminders, outbox-worker
│  │  │  ├─ telegram/       # bot grammY
│  │  │  ├─ security/       # sessioni, CSRF, cifratura, rate limit, permessi
│  │  │  ├─ db/             # Kysely, tipi, migrations/*.sql, seed
│  │  │  └─ cli/            # admin:create, admin:emergency-reset, keys:rotate
│  │  └─ test/              # helper Testcontainers, test di concorrenza e di permessi
│  └─ frontend/
│     └─ src/
│        ├─ features/       # board, booking, account, backoffice, admin
│        ├─ components/     # design system
│        └─ lib/            # client API, i18n, formattazione
├─ packages/
│  └─ shared/               # schemi Zod, tipi, calcolo fasce, regole, traduzioni
├─ e2e/                     # Playwright
├─ docker/                  # Dockerfile, nginx.conf, Caddyfile
├─ scripts/                 # backup.sh, restore.sh, verify
├─ docs/                    # operations.md, guida-admin.md, guida-reception.md, specs/, plans/
├─ compose.yaml · compose.dev.yaml
└─ .env.example · .gitignore · README.md
```

Ogni modulo del backend ha tre livelli: route (validazione e permesso), servizio (regole e transazioni) e repository (query Kysely). Le regole pure (calcolo delle fasce, finestra delle 2 ore, orizzonte di 14 giorni) stanno in `packages/shared`, così frontend e backend le applicano allo stesso modo. Il server comunque **ricontrolla sempre tutto**.

---

## 5. Modello dati (PostgreSQL 18)

### 5.1 Convenzioni

- **Chiavi primarie:** `uuid DEFAULT uuidv7()`.
- **Importi:** centesimi di euro in `integer`, con `CHECK >= 0`.
- **Istanti:** `timestamptz`.
- **Calcolo delle fasce:** in ora `Europe/Rome`, poi conversione in UTC.
  - L'apertura 08:00–23:00 non tocca mai la finestra 02:00–03:00 del cambio d'ora, quindi la griglia è identica tutti i giorni.
  - Il calcolo si testa comunque nelle date del cambio d'ora.
- **Testo case-insensitive** (email, nome utente): `citext`.
- **Cifratura dei campi:** AES-256-GCM, formato `v<keyId>:<iv>:<ciphertext>:<tag>`, in colonne `bytea`/`text` con suffisso `_enc`.

### 5.2 Tabelle

**`users`**
- `id`, `role` (`customer` | `reception` | `admin`), `login` (citext, unico).
- `password_hash`, `must_change_password`, `status` (`active` | `disabled`).
- `locale` (`it` | `en` | `de` | `fr`), `created_at`, `updated_at`.
- Indice unico parziale `ON users ((true)) WHERE role = 'admin'`: **un solo admin**.

**`customers`**
- `user_id` (PK, FK `users`), `first_name`, `last_name`, `birth_date`, `email` (citext, unico), `phone_enc`.
- `status` (`active` | `deletion_pending` | `anonymized`), `deletion_requested_at`, `anonymized_at`, `created_at`.
- **Anonimizzazione:**
  - `email`, `phone_enc` e `birth_date` diventano `NULL`;
  - un `CHECK` permette valori `NULL` solo con `status='anonymized'`;
  - `users.login` diventa `deleted:<id>`.

**`cards`**
- `id`, `customer_id`, `number` (unico), `status` (`pending` | `active` | `blocked` | `replaced` | `deactivated`).
- `block_reason` (`lost` | `replaced` | `other`, con nota), `activated_at`, `activated_by`, `created_at`.
- Indice unico parziale su `customer_id` per gli stati diversi da `replaced`/`deactivated`: al massimo una tessera valida per cliente.

**`courts`**
- `id`, `sport` (`calcio` | `tennis` | `canestro` | `bocce`), `name`, `slot_minutes` (`CHECK IN (60, 90)`).
- `active`, `sort_order`.

**`court_prices`**
- `id`, `court_id`, `price_cents`, `valid_from`, `created_by`, `created_at`.
- Il prezzo corrente è quello con il `valid_from` più recente non successivo all'istante attuale.

**`settings`** (riga unica)
- `open_time`, `close_time`, `cancellation_window_minutes` (120), `booking_horizon_days` (14), `max_active_bookings` (3), `strike_block_threshold` (2).
- `facility_info` (jsonb, testi per lingua), `updated_by`, `updated_at`.

**`booking_series`**
- `id`, `court_id`, `customer_id` (null ammesso), `label`, `weekday`, `slot_start_local`, `slot_count`.
- `date_from`, `date_to`, `created_by`, `created_at`.

**`bookings`**
- **Identificazione e tipo:** `id`, `court_id`, `customer_id` (null ammesso), `label`, `kind` (`standard` | `special`), `series_id`, `rescheduled_from`.
- **Orari:** `starts_at`, `ends_at`, `period tstzrange GENERATED ALWAYS AS (tstzrange(starts_at, ends_at, '[)')) STORED`.
- **Importo:** `price_cents`, `price_note`.
- **Stato:**
  - `state`: `active` | `cancelled` | `late_cancelled` | `closure_cancelled`;
  - `payment_state`: `due` | `paid` | `unpaid_strike` | `waived` | `none`.
- **Tracciamento:** `created_by`, `created_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `reminder_sent_at`.
- **Vincoli:**
  - `EXCLUDE USING gist (court_id WITH =, period WITH &&) WHERE (state = 'active')`: **niente doppie prenotazioni dello stesso campo**;
  - `EXCLUDE USING gist (customer_id WITH =, period WITH &&) WHERE (state = 'active' AND kind = 'standard')`: niente fasce sovrapposte per lo stesso cliente;
  - `CHECK`: una prenotazione `standard` ha sempre `customer_id`; una `special` ha `customer_id` oppure `label`; `ends_at > starts_at`;
  - `CHECK` sulle combinazioni ammesse di `state` e `payment_state`:

| `state` | `payment_state` ammessi | Stato della v1 |
|---|---|---|
| `active` | `due`, `paid`, `unpaid_strike`, `waived` | confermata / pagata / non pagata con strike |
| `cancelled` | `none` | cancellata (gratuita) |
| `late_cancelled` | `due`, `paid`, `unpaid_strike`, `waived` | cancellata in ritardo |
| `closure_cancelled` | `none`, `paid` (rimborso da effettuare) | annullata per chiusura |

> `paid` + `cancelled` non esiste: la cancellazione di una prenotazione pagata passa dalla reception, che registra lo storno e riporta `payment_state` a `none` (A1).

**`payments`**
- `id`, `booking_id`, `amount_cents`, `kind` (`payment` | `refund`), `received_by`, `received_at`, `note`.
- `voided_at`, `voided_by`, `void_reason`.

**`strikes`**
- `id`, `customer_id`, `booking_id` (null per i manuali), `kind` (`automatic` | `manual`), `reason`, `created_by` (null = sistema), `created_at`.
- `cleared_at`, `cleared_by`, `clear_reason` (`payment` | `admin_waiver`), `clear_note`.
- Indice unico parziale su `booking_id WHERE kind = 'automatic' AND cleared_at IS NULL`: mai due strike automatici attivi per la stessa prenotazione. Uno strike già azzerato non impedisce un nuovo strike se il pagamento che l'aveva azzerato viene annullato.

**`disputes`**
- `id`, `customer_id`, `type` (`dispute` | `support`), `booking_id`, `payment_id`, `strike_id`, `message`.
- `status` (`open` | `accepted` | `rejected` | `closed`), `resolution_note`, `resolved_by`, `resolved_at`, `created_at`.

**`court_closures`**
- `id`, `court_id`, `starts_at`, `ends_at`, `reason`, `created_by`, `created_at`.

**`sessions`**
- `id`, `token_hash` (unico), `user_id`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`.
- `csrf_secret`, `user_agent` (troncato).

**`telegram_links`**
- `user_id` (PK), `chat_id_enc`, `linked_at`, `active`.

**`one_time_tokens`**
- `id`, `token_hash` (unico), `user_id`, `purpose` (`telegram_link` | `password_reset`), `expires_at`, `used_at`.

**`notification_outbox`**
- `id`, `channel` (`customer` | `staff`), `user_id`, `template`, `params` (jsonb, senza dati sensibili non necessari), `dedupe_key` (unico).
- `scheduled_for`, `attempts`, `last_error`, `sent_at`, `failed_at`.

**`audit_log`**
- `id`, `at`, `actor_type` (`user` | `system` | `cli`), `actor_id`, `action`, `entity_type`, `entity_id`, `reason`, `details` (jsonb).
- Non contiene dati personali in chiaro, solo ID e valori non identificativi.

### 5.3 Ruoli del database

- **`palle_owner`:** proprietario dello schema, usato solo da `migrate`.
- **`palle_app`:** usato dal backend.
  - Ha `SELECT`/`INSERT`/`UPDATE`/`DELETE` solo dove serve.
  - Su `audit_log` ha **solo** `INSERT` e `SELECT`: lo storico è append-only.

---

## 6. Flussi

Regole comuni a tutti i flussi:
- ogni flusso è **una transazione**;
- l'audit e le notifiche (outbox) si scrivono nella stessa transazione: se l'operazione fallisce non resta traccia parziale e non parte alcun messaggio;
- i lock seguono sempre lo stesso ordine (campo → cliente) per evitare deadlock;
- le violazioni dei vincoli `EXCLUDE` (SQLSTATE `23P01`) diventano errori 409 con un messaggio tradotto.

### 6.1 Prenotazione standard
1. Validare l'input con Zod: campo, data e ora d'inizio.
2. Verificare che la fascia sia sulla griglia e calcolare `ends_at`.
3. `SELECT … FROM courts WHERE id = $1 FOR NO KEY UPDATE` (serializza le prenotazioni dello stesso campo ed evita i deadlock sul vincolo `EXCLUDE`). Il campo deve essere attivo.
4. `SELECT … FROM customers WHERE user_id = $1 FOR UPDATE`.
5. Verificare:
   - l'idoneità (§2.3);
   - l'orizzonte (`now < starts_at <= now + 14 giorni`);
   - l'assenza di chiusure sovrapposte;
   - il conteggio 3/14.
6. Leggere il prezzo corrente e fare `INSERT` (`state='active'`, `payment_state='due'`).
7. Scrivere l'audit e l'outbox (conferma al cliente, avviso allo staff). Commit.

### 6.2 Modifica (D12)
- Lock come in 6.1.
- Verifiche: la prenotazione è del cliente, è `active` con `payment_state='due'`, e mancano almeno 2 ore all'inizio.
- La vecchia passa a `cancelled`/`none`; si inserisce la nuova con il prezzo attuale e `rescheduled_from`.
- Il conteggio 3/14 esclude la vecchia.
- Qualsiasi errore causa il rollback completo: resta la vecchia prenotazione.

### 6.3 Cancellazione
- Con almeno 2 ore di anticipo: `cancelled`/`none`.
- Con meno di 2 ore, prima dell'inizio: `late_cancelled`/`due`.
- Il campo si libera subito in entrambi i casi, perché il vincolo vale solo per `state='active'`.

### 6.4 Chiusura del campo
1. `SELECT … FROM courts WHERE id = $1 FOR UPDATE`: attende le prenotazioni in corso di inserimento su quel campo.
2. `INSERT court_closures`.
3. Le prenotazioni attive sovrapposte passano a `closure_cancelled`:
   - `payment_state` `due` → `none`;
   - `paid` resta `paid` ed entra nella lista dei rimborsi.
4. Scrivere l'outbox per ogni cliente coinvolto e per lo staff.

### 6.5 Pagamento
1. Lock sul cliente (se presente).
2. Verificare `payment_state IN ('due', 'unpaid_strike')`.
3. `INSERT payments` con l'importo intero; `payment_state='paid'`.
4. Se la prenotazione pagata era in `unpaid_strike` e non ne restano altre del cliente in quello stato, tutti gli strike attivi passano a `cleared` con motivo `payment` (D6, D18).
5. Scrivere audit e outbox.

«Salda tutto» ripete i passi 2–3 per ogni debito aperto e applica il passo 4 una sola volta.

L'annullamento del pagamento (solo admin) ripristina gli strike che quel pagamento aveva azzerato (D18): la prenotazione torna in `unpaid_strike` se il suo strike automatico è di nuovo attivo, altrimenti in `due`.

### 6.6 Job di fine fascia (ogni minuto)
- Si esegue solo se ottiene `pg_try_advisory_lock`.
- Seleziona le prenotazioni con:
  - `ends_at <= now`;
  - `payment_state = 'due'`;
  - `state IN ('active', 'late_cancelled')`;
  - `customer_id` non nullo.
- Per ciascuna, in una transazione con lock sul cliente:
  1. ricontrolla lo stato;
  2. la prenotazione passa a `unpaid_strike`;
  3. `INSERT strikes` (`automatic`; `ON CONFLICT DO NOTHING`);
  4. se gli strike attivi arrivano alla soglia, notifica il blocco;
  5. scrive audit e outbox.
- Le prenotazioni speciali con etichetta e non pagate generano solo un avviso allo staff (una volta, tramite `dedupe_key`).
- Il job seleziona per `ends_at <= now`: dopo un fermo del server recupera tutti gli arretrati.
- Pagamento e job prendono lo stesso lock sul cliente, quindi un pagamento registrato prima della fine della fascia non può ricevere lo strike.

### 6.7 Promemoria e invio dell'outbox
- **Promemoria:** ogni minuto il job accoda il promemoria per le prenotazioni che soddisfano tutte queste condizioni:
  - `state='active'`;
  - `now < starts_at <= now + 24 ore`;
  - create almeno 24 ore prima dell'inizio;
  - `reminder_sent_at` nullo.

  Usa `dedupe_key = reminder:<booking_id>`. Dopo un fermo del server il job recupera i promemoria non inviati, purché la prenotazione non sia già iniziata.
- **Invio dell'outbox:**
  - invia i messaggi con `scheduled_for <= now`;
  - in caso di errore riprova con attesa crescente (1, 2, 4 … minuti);
  - dopo 8 tentativi segna il messaggio come `failed`, visibile nel gestionale;
  - rispetta i limiti di frequenza di Telegram.
- Se il cliente ha bloccato il bot (errore 403), il collegamento passa a `active=false`.

### 6.8 Condono (admin)
- **Singolo strike:** passa a `cleared` con motivo `admin_waiver` e nota.
- **Debito di una prenotazione:** `payment_state` diventa `waived` e lo strike collegato viene azzerato.
- In entrambi i casi la motivazione è obbligatoria e viene registrata nello storico.

### 6.9 Contestazione
- Il cliente invia il modulo: si crea una riga in `disputes` con stato `open` e parte un avviso allo staff.
- L'admin risolve con stato `accepted` o `rejected` e una nota; se la accoglie applica il condono.
- L'esito arriva al cliente via outbox.

### 6.10 Cancellazione dell'account
- La richiesta porta l'account a `deletion_pending`.
- Ogni pagamento o condono che azzera il debito riesamina la richiesta.
- Senza debiti si esegue l'anonimizzazione (§2.9) in un'unica transazione. Il messaggio finale su Telegram viene accodato prima della cancellazione del chat ID.

---

## 7. Autenticazione e sicurezza

### 7.1 Autenticazione
- **Password:** Argon2id con m = 19 MiB, t = 2, p = 1 (minimo OWASP, da alzare se il server lo regge); almeno 10 e al massimo 128 caratteri; blocco delle password più comuni; nessuna regola di composizione.
- **Sessione:**
  - cookie `__Host-pg_session` con `HttpOnly`, `Secure`, `SameSite=Lax` e `Path=/`;
  - token casuale a 256 bit, nel DB c'è solo lo SHA-256;
  - il token viene rigenerato al login.
- **Scadenze (A3):** 30 giorni scorrevoli per i clienti, 12 ore per lo staff.
- **Revoca delle sessioni:** al cambio o reset della password, alla disattivazione di un account staff, all'anonimizzazione e al reset di emergenza.
- **Nessuna revoca al blocco della tessera:** i permessi e l'idoneità vengono riletti dal DB a ogni richiesta, quindi il blocco ha effetto immediato.
- **Password temporanea:** con `must_change_password` attivo, tutte le API tranne cambio password, logout e `me` rispondono 403.
- **Recupero password:**
  - **via Telegram:** se il login è collegato, il bot invia un link monouso valido 15 minuti. La risposta dell'API è sempre identica, per non rivelare quali account esistono;
  - **in presenza:** la reception genera la temporanea per i clienti, l'admin per gli account della reception.
- **Tentativi di login:** rate limit per IP e per account, con rallentamento progressivo temporaneo. Niente blocco permanente.

### 7.2 Reset di emergenza dell'admin (D13)
`docker compose exec backend npm run admin:emergency-reset`
- Si rifiuta di partire se stdin non è un terminale interattivo.
- Chiede 3 conferme in sequenza:
  1. avviso iniziale con le conseguenze;
  2. «Sei sicuro? Non potrai rientrare!»;
  3. «Se sei sicuro premi Procedi», a cui bisogna rispondere digitando esattamente `Procedi`.
- Genera una password temporanea, la mostra **una sola volta** e imposta `must_change_password`.
- Revoca le sessioni dell'admin, scrive nello storico (`actor_type='cli'`) e avvisa il gruppo staff.
- Non crea un secondo admin.

### 7.3 Permessi
- Ogni route dichiara il proprio permesso (es. `bookings:create:self`, `payments:create`).
- Un hook globale nega l'accesso alle route che non lo dichiarano. Un test elenca tutte le route e fallisce se una ne è priva.
- Le route dei clienti verificano anche la proprietà della risorsa.

### 7.4 Protezioni HTTP e applicative
- **Header** (`@fastify/helmet`):
  - CSP restrittiva (`default-src 'self'`, nessuno script inline, `frame-ancestors 'none'`);
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`;
  - HSTS in produzione.
- **CSRF:** token sincronizzato legato alla sessione, più controllo dell'header `Origin` su tutte le richieste che modificano dati.
- **Rate limiting** (`@fastify/rate-limit`): limiti più stretti su login, registrazione, recupero password, prenotazioni e contestazioni.
- **Validazione:** schemi Zod su body, query e parametri; i campi sconosciuti vengono rifiutati e la dimensione del body è limitata.
- **SQL:** solo query parametrizzate con Kysely; SQL grezzo vietato fuori dai repository, con revisione obbligatoria.
- **Cifratura:** AES-256-GCM per telefono e chat ID Telegram. Le chiavi stanno nel `.env` (`ENCRYPTION_KEYS`, `ENCRYPTION_ACTIVE_KEY_ID`). Lo script `keys:rotate` ricifra tutto con la chiave attiva; poi la vecchia chiave si può rimuovere.
- **Log:** pino con redazione di password, token, cookie, telefono e chat ID.
- **Container:** utente non-root, `no-new-privileges`, filesystem in sola lettura dove possibile.

### 7.5 Segreti
- Tutti i segreti stanno nel `.env`, mai nel codice né in git: credenziali DB, chiavi di cifratura, token del bot, ID del gruppo staff.
- Il repository contiene `.env.example` senza valori reali.
- gitleaks gira in pre-commit e in `npm run verify`.

---

## 8. Telegram — ELIMINATO (D21, non va implementato)

- **Libreria:** grammY in long polling, dentro il processo backend.
- **Collegamento:**
  1. il cliente sceglie «Collega Telegram» nel profilo;
  2. si genera un token monouso valido 15 minuti e si apre `https://t.me/<bot>?start=<token>`;
  3. il bot riceve `/start <token>`, salva il chat ID cifrato e conferma.
- **Scollegamento:** dal profilo oppure con `/stop`.
- **Comandi del bot:** `/start`, `/stop`, `/help`. Non si prenota dal bot.
- **Testi:** template tradotti in `packages/shared`. Al cliente arrivano nella sua lingua, allo staff nella lingua da `.env` (default IT).
- Bot token e ID del gruppo staff stanno nel `.env`.

---

## 9. Interfaccia

### 9.1 Design system
- Token Tailwind:
  - `brand-900` = `#043725` (testo, azioni primarie);
  - `cream` = `#FBF1D6` (sfondo);
  - `sage` = `#93A670` (superfici, accenti; **mai per il testo** sul crema, perché il contrasto è insufficiente).
- Colori di stato (libero, occupato, chiuso, non pagato) verificati automaticamente per il contrasto **WCAG 2.2 AA**.
- Componenti accessibili: focus visibile, etichette, `aria-live` per gli esiti, aree di tocco di almeno 44 px.
- Layout mobile-first, con breakpoint per tablet (≥ 768 px) e desktop (≥ 1200 px).

### 9.2 Schermate principali

**Bacheca**
- Si sceglie tra oggi, settimana e 2 settimane.
- La griglia mostra tutti i campi affiancati. Su telefono ogni campo è una colonna scorrevole in orizzontale e la colonna degli orari resta fissa.
- In fondo: prezzi e informazioni sulla struttura.

**Prenotazione da telefono:** sport → giorno → fascia libera → riepilogo (prezzo, regola delle 2 ore, data e ora) → conferma.

**Area cliente**
- prenotazioni future e passate (indica se la cancellazione è gratuita o tardiva);
- stato della tessera, strike e debito;
- profilo e lingua;
- collegamento Telegram;
- contestazioni e assistenza;
- cancellazione dell'account.

**Gestionale reception**
- agenda del giorno di tutti i campi;
- prenotazioni non pagate;
- ricerca cliente con scanner QR (fotocamera, richiede HTTPS o localhost);
- scheda cliente, con tessera, strike, debito, prenotazioni e storico;
- cassa;
- chiusure;
- prenotazioni speciali e serie ricorrenti;
- stampa della tessera.

**Gestionale admin:** tutto quello della reception, più:
- prezzi, orari, regole e informazioni sulla struttura;
- account reception;
- report ed export;
- storico;
- rimborsi da effettuare;
- notifiche fallite;
- condoni e contestazioni.

**Tessera stampabile:** formato ID-1 (85,6 × 54 mm), con nome, numero e QR, tramite CSS di stampa.

### 9.3 Lingue
- i18next e react-i18next; risorse in `packages/shared/i18n/{it,en,de,fr}`.
- La lingua si rileva in quest'ordine: profilo, `localStorage`, browser. Il default è `it`.
- Date, ore e prezzi si formattano con `Intl`, sempre in fuso `Europe/Rome`.

### 9.4 Frontend v1: decisioni del 2026-10-14 (D22, D23)

Queste decisioni prevalgono sulle parti di §9 in conflitto.

- **D22. Funzioni visibili: set «essenziale».**
  - **Clienti:**
    - bacheca;
    - registrazione e accesso, con cambio password obbligatorio al primo accesso;
    - prenotazione;
    - le mie prenotazioni (cancella e sposta);
    - stato della tessera, strike e debito;
    - profilo.
  - **Reception:**
    - agenda del giorno;
    - ricerca cliente (anche digitando o scansionando il numero tessera);
    - scheda cliente;
    - nuovo cliente in presenza;
    - attivazione e blocco della tessera;
    - password temporanea;
    - incasso e «salda tutto»;
    - prenotazione per un cliente;
    - eventi speciali (fasce consecutive, cliente o etichetta);
    - chiusura di un campo;
    - prenotazioni non pagate;
    - rimborsi;
    - tessera stampabile con QR.
  - **Admin:** tutto quello della reception, più:
    - prezzi dei campi;
    - orari di apertura;
    - account della reception;
    - annullo di un pagamento errato;
    - rimozione di strike e condono.
  - **Nascoste** (presenti nell'API, assenti nell'interfaccia):
    - serie ricorrenti;
    - strike manuali;
    - regole avanzate (finestra di cancellazione, orizzonte, limite, soglia strike);
    - sostituzione della tessera;
    - scansione QR con la fotocamera: si usa il campo di testo, compatibile con i lettori USB o Bluetooth che «digitano» il numero.
- **D23. Lingue:**
  - bacheca e area cliente in IT, EN, DE e FR, con lingua rilevata dal browser e selettore;
  - gestionale solo in italiano per ora (struttura i18n già pronta);
  - DE e FR da far rileggere a un madrelingua.
- **Semplicità (D21):**
  - **Leggibilità:** testo base ≥ 18 px, pulsanti grandi (≥ 44 px), una sola azione principale per schermata.
  - **Linguaggio:** messaggi d'errore in parole semplici, mai codici tecnici.
  - **Conferme:** richieste prima di ogni azione che costa o cancella (prenotare, cancellare, incassare, chiudere un campo).
  - **Navigazione:** nessun menu annidato.
- **Tecnica:**
  - React 19, Vite 8, React Router 7, TanStack Query 5, Tailwind CSS 4 (token dei colori §9.1), i18next, `qrcode` per la tessera stampabile;
  - in sviluppo Vite inoltra `/api` al backend: stessa origine, quindi `APP_ORIGIN=http://localhost:5173`;
  - test dei componenti con Vitest, jsdom e Testing Library; i test E2E restano nel piano 5.

---

## 10. Docker, ambienti, operatività

- **`compose.yaml`:** `db`, `migrate`, `backend` e `frontend`. Il frontend è su `http://localhost:8080`.
- **`compose.dev.yaml`:** hot reload per backend e frontend; DB esposto su `127.0.0.1:5432`.
- **Profilo `production`:** `caddy` sulle porte 80/443, con il dominio da `.env`. Si attiva solo al collegamento del server.
- **Immagini:** multi-stage, versioni base fissate, utente non-root.
- **Healthcheck:**
  - `db`: `pg_isready`;
  - `backend`: `/api/health` (processo vivo) e `/api/ready` (DB raggiungibile);
  - `frontend`: risposta di nginx.
- **Primo avvio:** `cp .env.example .env` → compilare i segreti → `docker compose up -d --build` (migrazioni e seed di campi e prezzi) → `docker compose exec backend npm run admin:create`. Il comando chiede la password ed esce con errore se esiste già un admin.
- **Aggiornamento:** backup manuale → `git pull` → `docker compose up -d --build` (le migrazioni partono da sole).
- **Arresto:** `docker compose down`. **Non** usare `-v`, che cancella il volume del DB: la documentazione lo spiega con un avviso evidente.

### 10.1 Backup e ripristino manuali (nessun backup automatico, scelta voluta)

- **`scripts/backup.sh`:** `pg_dump -Fc` eseguito nel container `db`, salvato in `backups/palle_girate_<YYYYMMDD-HHMMSS>.dump`. La cartella è esclusa da git.
- **`scripts/restore.sh <file>`:**
  1. chiede conferma esplicita;
  2. ferma il backend;
  3. esegue `pg_restore --clean --if-exists`;
  4. riavvia il backend.
- ⚠ **La chiave di cifratura del `.env` va conservata insieme ai backup.** Senza la chiave, telefoni e chat Telegram nel dump sono illeggibili.
- **Rischi documentati:** guasto del disco, cancellazione accidentale (`down -v`), ransomware, errore umano. In ciascuno di questi casi **si perde tutto ciò che è successo dopo l'ultimo backup manuale**: prenotazioni, pagamenti, strike.
- **Raccomandazioni (non automatizzate):**
  - un backup alla settimana e prima di ogni aggiornamento;
  - una copia fuori dal server;
  - una prova di ripristino ogni tanto.
- Un test automatico verifica il ciclo di dump e ripristino su un DB di test.

### 10.2 Documentazione (in italiano)
- `README.md`: panoramica e sviluppo locale.
- `docs/operations.md`:
  - avvio, arresto e aggiornamento;
  - backup e ripristino, con i rischi;
  - rotazione delle chiavi e reset di emergenza;
  - configurazione di Telegram e attivazione di HTTPS.
- `docs/guida-admin.md`: guida per proprietario e admin.
- `docs/guida-reception.md`: guida per la reception.

---

## 11. Strategia di test

| Livello | Cosa | Strumento |
|---|---|---|
| Unità | calcolo delle fasce (anche nelle date del cambio d'ora), finestra delle 2 ore, orizzonte 14 giorni, conteggio 3/14, formattazione degli importi, cifratura (cifra/decifra e rotazione) | Vitest |
| Integrazione | ogni flusso del §6 su PostgreSQL 18 reale, vincoli `EXCLUDE` e `CHECK`, ruoli DB (append-only dello storico) | Vitest + Testcontainers |
| Concorrenza | 20 prenotazioni parallele sulla stessa fascia → **esattamente 1** riesce; stesso cliente in parallelo su campi diversi → limite 3/14 rispettato; prenotazione contro chiusura; pagamento contro job degli strike; blocco della tessera contro prenotazione | Vitest + Testcontainers |
| Permessi | matrice completa route × ruolo (anonimo, cliente idoneo, cliente bloccato, cliente in attesa, reception, admin); controllo di proprietà; nessuna route senza permesso | Vitest + `fastify.inject` |
| Sicurezza | header, CSRF, flag dei cookie, rate limit, rifiuto dei campi sconosciuti, risposte identiche nel recupero password, redazione dei log | Vitest |
| Statica e dipendenze | ESLint strict + security, `tsc --noEmit`, `npm audit --audit-level=high`, gitleaks | script |
| E2E | registrazione → attivazione in reception → prenotazione da mobile → pagamento → strike da mancato pagamento; bacheca senza dati personali | Playwright (viewport mobile e desktop) |
| i18n | tutte le chiavi presenti nelle 4 lingue | Vitest |
| Backup | dump e ripristino su un DB di test | script + Vitest |

- **`npm run verify`** esegue tutto. La CI si configura quando verrà indicato il remoto git.
- **Prerequisito:** Docker in esecuzione per i test di integrazione. Al momento della stesura **Docker Desktop su questo PC è spento**.

---

## 12. Punti ancora aperti (non bloccanti per lo sviluppo)

- Testi, contatti e foto delle informazioni sulla struttura. Saranno modificabili dall'admin; al primo avvio c'è un segnaposto.
- Dominio di produzione e remoto git: li indicherà il cliente.
- Rilettura da parte di un madrelingua dei testi DE e FR.
- Conferma delle assunzioni A1–A7 (§3).

## 13. Note sull'ambiente

- `C:\Users\Ramon` risulta essere un repository git vuoto. Il repo del progetto è separato (`progetto_PalleGirate/.git`) e quel repository **non è stato modificato** (D16).
- Il repo del progetto usa un'identità git locale (`user.name`/`user.email`) impostata solo per questo repository, perché a livello globale non ne è configurata nessuna.
