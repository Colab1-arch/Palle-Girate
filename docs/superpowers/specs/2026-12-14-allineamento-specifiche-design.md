# Allineamento alle specifiche del cliente — design della parte di logica

- **Data:** 2026-12-14
- **Stato:** approvato il 2026-12-14
- **Fonti:** `specifiche_corrette.txt` (65 requisiti, uguale a `Requirements_ASD_Palle_Girate.md`), note Q&A del
  cliente (`docs/note-qa-cliente.md`), confronto requisito per requisito
  (`docs/superpowers/confronto-requisiti-2026-12-14.md`), brainstorming
  (`docs/superpowers/brainstorming-2026-10-27-migliorie.md`).
- **Prevalenza:** dove questo documento contraddice la spec della v1
  (`docs/superpowers/specs/2026-10-13-palle-girate-design.md`), vale questo documento.

## 1. Perché

La v1 è stata costruita da `requirments.txt` e `HANDOFF_PalleGirate_v2.md`, non dalle specifiche del cliente. Ne sono
uscite funzioni che il cliente non ha chiesto e alcune mancanze. Questo lavoro porta l'app a fare quello che chiedono
le specifiche e le note Q&A, prima di mostrarla al cliente. Le funzioni in più non si cancellano: si spengono e si
propongono al cliente (`docs/proposte-per-cliente.md`).

## 2. Obiettivi, non obiettivi, anti-obiettivi

**Obiettivi**
- Coprire i requisiti mancanti o parziali delle specifiche (tabella del confronto), tranne gli inizi ogni 15 minuti
  (fase 2, §9).
- Spegnere le funzioni che le specifiche non chiedono, in modo che non si possano usare: né dai menu né chiamando il
  server.
- Un solo account admin condiviso al gabbiotto, accesso con email e password per tutti.

**Non obiettivi (fase 2, con la skill impeccable)**
- Inizi ogni 15 minuti (M1) e liberare il campo a partita in corso (M5), che ne dipende.
- I punti di interfaccia dell'utente: finestra «Sposta prenotazione» e chiusura delle finestre (2), voce «Prenota» (3),
  navigazione (5), agenda (6), prima schermata del cliente (7).

**Anti-obiettivi** (il lavoro fallisce anche se funziona)
- Una funzione «nascosta» che resta raggiungibile chiamando direttamente il server.
- Perdere o alterare dati esistenti durante l'aggiornamento.
- Indebolire una delle priorità assolute della v1: niente doppie prenotazioni, limiti applicati, prezzo originario
  conservato, nessuna prenotazione con tessera bloccata, non attiva o scaduta.
- Inviare qualcosa fuori dall'app (email, SMS, Telegram): resta tutto dentro l'app (D21).

## 3. Vincoli

- Stack, struttura e test della v1 restano. `npm run verify` deve restare verde; ogni regola nuova ha i suoi test
  (unitari e con il database, come nella v1) e gli E2E esistenti vanno aggiornati.
- Interfaccia in italiano e inglese. Ogni testo nuovo va in tutte e due le lingue.
- Ora locale Europe/Rome per date di scadenza e regole sui giorni (come nella v1).
- Il codice delle funzioni spente resta, con i suoi test.

## 4. Approcci considerati

**Come spegnere le funzioni in più**
- **A. Interruttori su interfaccia e server (scelto).** Ogni funzione ha un interruttore nella configurazione. Spenta,
  sparisce dai menu e il server rifiuta le sue richieste. Si riaccende se il cliente la vuole.
- B. Nascondere solo i menu. Più veloce, ma le API restano attive: per esempio `POST /api/auth/register` è pubblica e
  permetterebbe di registrarsi da casa, contro le specifiche. Scartato.
- C. Togliere il codice. Escluso dalla regola «non si elimina, si nasconde».

**Quando fare gli inizi ogni 15 minuti (M1)**
- **A. Nella fase 2, insieme ai punti di interfaccia (scelto).** M1 cambia proprio le schermate che saranno rifatte
  con impeccable (bacheca, prenotazione, spostamento, agenda, evento speciale): ogni schermata si tocca una volta sola.
- B. Subito, adattando le schermate di oggi al minimo. Lavoro fatto due volte. Scartato.

## 5. Funzioni spente

Un interruttore per funzione, in un solo punto della configurazione (variabili d'ambiente come il resto), **spento per
impostazione predefinita** e documentato in `docs/operations.md`. Il backend comunica al frontend quali funzioni sono
accese, così i menu si adattano. Con l'interruttore spento le API della funzione rispondono come se non esistessero
(404) e le pagine non sono raggiungibili né dai menu né dall'indirizzo.

| Funzione | Interfaccia | API | Note |
|---|---|---|---|
| Registrazione online | `/registrati`, link «Registrati» | `POST /api/auth/register` | |
| Account reception | `/gestionale/account` | `/api/admin/staff*` | Gli account reception esistenti non possono entrare (§6.1) |
| Contestazioni e assistenza | `/area/assistenza`, `/gestionale/richieste` | `/api/me/disputes`, `/api/staff/disputes*` | |
| Chiusura dei campi | `/gestionale/chiudi-campo` | `POST /api/staff/closures` | Le chiusure già inserite restano valide fino alla loro fine |
| Strike manuali | — (nessuna schermata) | `POST /api/staff/customers/:id/strikes` | |
| Sostituzione della tessera | — | `POST /api/staff/customers/:id/replace-card` | |
| Serie ricorrenti | — | `/api/staff/series*` | |
| Prenotazione speciale intestata a un cliente | scelta «Cliente» in `/gestionale/evento-speciale` | `POST /api/staff/bookings/special` con `customerId` | Resta solo l'etichetta |
| Prezzi e orari modificabili | `/gestionale/prezzi`, `/gestionale/orari` | `PUT /api/admin/courts/:id/price`, `PATCH /api/admin/settings` | Tariffe, orari e regole restano quelli di oggi |
| Informazioni sulla struttura | riquadro in bacheca | testo della struttura in `/api/public/info` | Senza la pagina admin resterebbe il testo provvisorio |
| Tedesco e francese | scelta della lingua | — | Chi ha `de`/`fr` nel profilo o nel browser vede l'inglese |

- **Dati già creati:** prenotazioni, chiusure e serie create prima con le funzioni ora spente restano valide; con
  l'interruttore spento non se ne creano di nuove. *Scelta mia, da controllare.*
- **Restano accesi:** «Rimborsi da effettuare» (`/gestionale/rimborsi`), perché lo usano la cancellazione dell'account
  e la cancellazione straordinaria (§7.3). *Scelta mia, da controllare.*
- **Storico, report ed export:** le schermate non sono mai state costruite. La tabella `audit_log` continua a essere
  scritta come oggi; non c'è niente da spegnere.

## 6. Account e accesso

### 6.1 Un solo account admin, accesso con email
- Accedono con **email e password** tutti: clienti e admin. La pagina di accesso chiede solo email e password.
- **Un solo account admin, condiviso** da chi lavora al gabbiotto (REQ-ADMIN-02). Tutto quello che la v1 permetteva a
  reception e admin lo fa l'admin.
- Un'email appartiene a un solo account.
- L'admin nasce dal comando sul server (`cli/admin-create.ts`), che chiede un'email invece del nome utente.
- Recupero password invariato: per i clienti l'admin genera una password temporanea; per l'admin c'è il reset di
  emergenza dal server (cerca l'admin per ruolo, non cambia).
- **Passaggio:** l'admin di oggi ha un nome utente. Serve un comando sul server che gli assegna un'email, da lanciare
  una volta dopo l'aggiornamento e descritto in `docs/operations.md`. Gli account reception esistenti restano nel
  database, ma con l'interruttore spento non possono entrare e le loro sessioni sono revocate.

### 6.2 Privacy
- Pagina **«Privacy»** con l'informativa dell'ASD, raggiungibile dal fondo della bacheca e dall'area cliente.
- Al primo accesso del cliente, dopo il cambio della password temporanea, l'informativa si mostra una volta con il
  pulsante **«Ho letto»**. L'app salva la data. Finché non preme «Ho letto» il cliente non entra nell'area. I clienti
  che esistono già la vedono al prossimo accesso.
- Nessun consenso da spuntare: per tessera e prenotazioni il GDPR chiede di informare, non il consenso.
- Il testo lo fornisce l'ASD (domanda aperta per il cliente). Fino ad allora c'è un testo provvisorio ben
  riconoscibile, e `docs/checklist-rilascio.md` vieta la messa online senza il testo vero.

## 7. Regole

### 7.1 Clienti e tessere (punto 1, M2, M3)
- **Il cliente nasce solo al gabbiotto**, con «Nuovo cliente»: dati (nome, cognome, data di nascita, email, telefono,
  lingua), tessera attiva subito con il codice generato dall'app, password temporanea mostrata una volta, stampa.
  La schermata finale mostra anche la scadenza.
- **La quota di 5 € non si registra nell'app.** L'admin crea o rinnova la tessera dopo aver incassato.
- **Nessuna verifica del documento:** si tolgono i testi che la chiedono (per esempio «passa in reception con un
  documento») e il passaggio nelle guide.
- **Stampa della tessera:** formato ID-1 come oggi, senza QR, con nome, cognome, data di nascita e codice. Niente email
  e niente scadenza sulla tessera.
- **Scadenza (M2):** ogni tessera ha una data di inizio e una data di fine.
  - Alla creazione: inizio = oggi, fine = stesso giorno dell'anno dopo meno un giorno (attivata il 14/12/2026 → valida
    fino al 13/12/2027 compreso).
  - **«Rinnova»** (admin, nella scheda del cliente): se la tessera non è ancora scaduta, la fine si sposta di un anno
    dalla vecchia fine; se è già scaduta, riparte da oggi come una tessera nuova. Il codice resta lo stesso, non si
    ristampa. Si può rinnovare in anticipo quanto si vuole. Si rinnova solo una tessera attiva o scaduta, non una
    bloccata. *Scelta mia, da controllare.*
  - Scaduta = oggi è dopo la data di fine. Il cliente vede la bacheca ma non prenota: il messaggio è **«Tessera
    scaduta»** (REQ-MEM-07).
  - Non si prenota una partita che inizia dopo la data di fine (REQ-MEM-08). Il messaggio indica la data di scadenza.
  - Vale per le prenotazioni nuove, per gli spostamenti del cliente e per quelli dell'admin (§7.3). *Scelta mia per lo
    spostamento dell'admin, da controllare.*
  - Area cliente: numero della tessera, data di scadenza e avviso nei 30 giorni prima della scadenza.
- **Passaggio dei dati:**
  - tessere già attive: inizio e fine calcolati dalla data di attivazione registrata (`cards.activated_at`); se la
    scadenza calcolata è già passata, la tessera risulta scaduta;
  - tessere in attesa da registrazioni online passate: restano; l'admin le attiva dalla scheda del cliente, e
    l'attivazione fissa inizio e fine;
  - prenotazioni future già fatte che cadono dopo la nuova scadenza: restano; la regola vale per quelle nuove. *Scelta
    mia, da controllare.*

### 7.2 Mancati pagamenti (M4, M6, punto 4)
- **Invariato:** lo strike arriva quando una partita finisce senza essere stata pagata (anche per una cancellazione
  tardiva); con 2 strike attivi il cliente non prenota; saldando tutto il blocco cade. La soglia resta 2 (le note Q&A;
  REQ-PAY-10 scartato). Limite di 3 prenotazioni attive nei prossimi 14 giorni come oggi: quelle iniziate non contano
  più.
- **Al blocco (M6):** quando il cliente arriva a 2 strike attivi, nella stessa transazione tutte le sue prenotazioni
  future (che non sono ancora iniziate) e **non pagate** si cancellano senza costi. Quelle già pagate restano. Il
  cliente lo legge nella sua area. Se il blocco cade (saldo o condono), le prenotazioni cancellate non tornano.
  Vale qualunque sia la causa del secondo strike: fine di una partita non pagata o annullo di un pagamento che
  riattiva gli strike. *Scelta mia, da controllare.*
- **Avviso (M4):** pulsante **«Avvisa»** per l'admin, nella lista dei non pagati e nella scheda del cliente.
  - Mette in cima all'area del cliente un messaggio in evidenza con l'importo da pagare, le prenotazioni interessate e
    l'avvertenza «con 2 strike non potrai più prenotare».
  - Il messaggio sparisce quando il cliente non ha più niente da pagare.
  - L'admin vede «avvisato il …» (l'ultima volta). Premere di nuovo aggiorna la data.
  - Nessun invio fuori dall'app. Lo stato di oggi nell'area (strike, importo da pagare) resta.

### 7.3 Interventi straordinari dell'admin (M7)
- **Cancellazione straordinaria** (REQ-ADM-01/03): solo admin, prima dell'inizio della partita, anche a meno di 2 ore.
  - Il motivo è obbligatorio. Il cliente vede nella sua area: «[campo] del [data] alle [ora] cancellata dall'ASD:
    [motivo]».
  - Il cliente non paga niente: nessun debito e nessuno strike.
  - Se la prenotazione era già pagata, finisce in «Rimborsi da effettuare», come per la cancellazione dell'account.
  - Dopo l'inizio vale «Libera il campo» (M5, fase 2). *Scelta mia, da controllare.*
- **Spostamento straordinario** (REQ-ADM-02): solo admin, su un'altra data, ora o campo liberi.
  - Ignora le regole del socio: le 2 ore, i 14 giorni e il limite di 3.
  - Rispetta i campi occupati, le sovrapposizioni del cliente e la scadenza della tessera.
  - Il motivo è obbligatorio e il cliente lo vede nella sua area.
  - **Il prezzo resta quello originale**, anche se il campo nuovo costa di più: lo spostamento lo decide l'ASD. *Scelta
    mia, da controllare.*
  - Si può spostare anche una prenotazione già pagata: il pagamento resta valido.
  - Il cliente può cancellare gratis la prenotazione spostata, anche a meno di 2 ore, purché prima dell'inizio.
  - In fase 1 lo spostamento usa le fasce fisse di oggi; in fase 2 i quarti d'ora.

### 7.4 Prenotazioni con etichetta (E7)
- Le crea l'admin, come oggi, senza i limiti del socio (REQ-BOOK-05/11). L'etichetta fa anche da nota per la cessione
  a un socio (REQ-BOOK-12).
- **Prezzo:** proposto dall'app, l'admin lo cambia. Se cambia, la **nota è obbligatoria**, come oggi.
- **Cambio del prezzo dopo la creazione:** l'admin può cambiarlo finché la prenotazione non è pagata, sempre con nota.
  Nella scheda della prenotazione resta la traccia di ogni cambio: prezzo vecchio e nuovo, data e ora, nota. La traccia
  si vede anche se lo storico è spento. Non dice chi l'ha fatto: l'account è condiviso.
- **Cancellazione:** l'admin cancella una prenotazione con etichetta senza costi in qualsiasi momento prima della fine:
  è sua. Oggi invece vale la regola delle 2 ore e una cancellazione tardiva resta «da pagare». *Scelta mia, da
  controllare.*
- **Prezzo 0 €** (per esempio «Manutenzione»): la prenotazione non ha niente da pagare e non compare mai tra i non
  pagati.
- Una prenotazione con etichetta con un prezzo, finita e non segnata come pagata, compare tra i non pagati come oggi.
- **Fase 2 (con M1):** inizio e fine a qualsiasi quarto d'ora, durata libera; prezzo proposto in proporzione alla
  tariffa (tennis 3 h 30 = 63 €). In fase 1 resta il numero di fasce di oggi.

### 7.5 Cancellazione dell'account (punto 8)
- Con un debito aperto la richiesta **si rifiuta**, con il messaggio dell'importo da pagare al gabbiotto. Non nasce più
  lo stato `deletion_pending`.
- Il debito si calcola come oggi (`deletionDebtCents`: debito aperto più partite già iniziate e non pagate).
- Senza debito tutto come oggi: prenotazioni future cancellate gratis (quelle pagate in «Rimborsi da effettuare»),
  anonimizzazione subito.
- Le richieste già in attesa al momento dell'aggiornamento si completano al saldo, come promesso: il job resta per
  quelle, e il cliente in attesa può ancora ritirare la richiesta.

### 7.6 Cosa resta come oggi
Orizzonte di 14 giorni; cancellazione gratuita fino a 2 ore prima; tariffe fisse per campo e per partita (60/18/25/10 €);
apertura 08:00–23:00 con ogni partita che finisce entro le 23:00; bacheca senza login con solo «Prenotato»; spostamento
del cliente (2 ore prima, non pagata, prezzo del campo di arrivo); formato del codice della tessera; una tessera per
persona; condoni e annullo dei pagamenti dell'admin; lista dei non pagati e «Salda tutto».

## 8. Documenti da aggiornare
- `docs/guida-admin.md`: assorbe i compiti della reception e aggiunge rinnovo, avviso, cancellazione e spostamento
  straordinari, cambio del prezzo.
- `docs/guida-reception.md`: da segnare come valida solo con l'interruttore della reception acceso.
- `docs/operations.md`: interruttori, comando per l'email dell'admin.
- `docs/checklist-rilascio.md`: testo vero dell'informativa privacy; tolta la rilettura di tedesco e francese.
- `docs/proposte-per-cliente.md`: «Chiusura dei campi» senza i rimborsi, che restano accesi.

## 9. Fase 2 (dopo questa, con impeccable)
- **M1:** inizi ogni 15 minuti; durate standard 90/60; ogni partita finisce entro le 23:00 (ultimo inizio 21:30 per il
  calcio, 22:00 per gli altri); i buchi tra le prenotazioni si accettano. Riguarda bacheca, prenotazione, spostamento
  del cliente e dell'admin, agenda, prenotazione con etichetta (durata libera, prezzo proporzionale). Le prenotazioni
  esistenti sono già sulla griglia dei quarti d'ora.
- **M5 «Libera il campo»:** solo admin, solo a partita in corso. La prenotazione resta dovuta (strike a fine partita se
  non pagata); il campo è libero dal quarto d'ora successivo e l'admin crea una prenotazione normale per chi subentra.
  Dipende da M1: con le fasce fisse il tempo liberato non si potrebbe prenotare.
- I punti di interfaccia 2, 3, 5, 6, 7.

## 10. Lasciato a chi costruisce
- Formato degli interruttori, purché in un solo punto, spenti per impostazione predefinita e documentati.
- Come il frontend riceve l'elenco delle funzioni accese.
- Dove salvare date della tessera, traccia dei cambi di prezzo, avviso, motivo delle cancellazioni straordinarie e
  «Ho letto» della privacy (colonne o tabelle nuove), con migrazioni che conservano i dati.
- Codici di errore nuovi e testi IT/EN dei messaggi.
- Dove sta il testo dell'informativa privacy, purché si possa sostituire senza toccare la logica.
- Come rappresentare nello stato della prenotazione la cancellazione al blocco e quella straordinaria, purché si
  distinguano da quelle del cliente nell'area e nella scheda.
