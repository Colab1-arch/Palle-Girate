# Brainstorming migliorie post-v1 (in corso, 2026-10-27)

Stato al 2026-12-14: brainstorming della **parte di logica concluso**. Le decisioni sono raccolte nel documento di
design `docs/superpowers/specs/2026-12-14-allineamento-specifiche-design.md` (in attesa di approvazione), che prevale
su queste note. Nessun codice scritto. Dopo l'approvazione: piano (skill writing-plans). Fase 2: M1, M5 e punti di
interfaccia 2, 3, 5, 6, 7 con la skill impeccable.
Questo file è il registro della discussione: le voci sono in ordine di arrivo, non per argomento.

## Punti dell'utente (raw, raggruppati)

### Regole di business (cambiano la spec)
1. **Attivazione tessera con "ticket" + quota tessera.** Alla registrazione online si apre un "ticket" nel gestionale; l'attivazione avviene quando il cliente paga di persona la **quota della tessera** (nuova regola: oggi la spec non prevede quote). Rendere veloce e intuitivo l'elenco dei clienti da attivare.
4. **Blocco dopo 2 importi da pagare** (mancata presenza o cancellazione < 2 h). Oggi il blocco scatta a 2 strike, e lo strike nasce solo a fine fascia. Da chiarire se anticipare il blocco.
8. **Cancellazione account vietata con debito aperto.** Oggi: stato `deletion_pending` finché non salda. L'utente vuole il rifiuto.
9. **Login solo email + password**, niente nome utente (oggi lo staff entra col nome utente, A2) → anche staff con email.

### Interfaccia
2. **MoveDialog (sposta prenotazione):** inquadrata tutta, chiusura con clic sullo sfondo e X laterale (non solo «Indietro»), mostrare la scelta attuale e le opzioni disponibili. `Modal` oggi chiude solo con Esc/pulsante: da estendere a tutte le finestre, tranne la password temporanea (non chiudibile di proposito).
3. **Voce «Prenota»:** scelta campo → data → fasce libere (oggi si prenota solo dalla tabella della bacheca).
5. **Navigazione tra i menu** più veloce e intuitiva, con modi belli e comodi per tornare indietro.
6. **Gestionale → Agenda «tutta squadrata»:** da far descrivere all'utente.
7. **Dopo il login il cliente vede subito le disponibilità** (oggi `homePathFor('customer')` = `/area`).

## Punto 1: playback proposto (da confermare)
Fatti dal codice: non esiste un elenco dei clienti da attivare; si attiva da `CustomerPage` (pulsante «Attiva tessera», `POST /api/staff/cards/:id/activate`) dopo averlo cercato.

Proposta:
- nuova voce di menu «Da attivare» con contatore; ogni registrazione online = una riga;
- riga con nome, data registrazione, data di nascita, numero tessera; attivazione in un passo;
- attivazione = cliente presente + quota tessera pagata in contanti;
- *ipotesi:* resta la verifica del documento (attivare = «documento visto + quota incassata»);
- *ipotesi:* dalla riga si apre subito la stampa della tessera;
- *ipotesi:* chi non si presenta resta in elenco (A7: nessuna pulizia automatica).

## Prossima domanda (punto 1)
La quota va **registrata come incasso** (importo configurabile dall'admin, nei report incassi) o basta una **spunta «quota pagata»** senza importi?

Poi, ancora per il punto 1: chi può attivare (solo admin o anche reception, che oggi lo fa)? Quota anche per i clienti creati in reception? Quota anche alla sostituzione della tessera?

## Deviazione (2026-10-30)
Prima di riprendere: l'utente passa le specifiche originali; si confrontano con la spec attuale
(`docs/superpowers/specs/2026-10-13-palle-girate-design.md`) e col codice per trovare le funzioni in più,
decidendo punto per punto se tenerle. Poi si riprende dalla «Prossima domanda» del punto 1.

Specifiche originali: `specifiche_corrette.txt` (il testo è ripetuto due volte, identico).

### Funzioni in più rispetto all'originale (da decidere una per una)
- E1. Ruolo reception con account separati (l'originale: un solo account admin condiviso, REQ-ADMIN-01/02).
- E2. Storico operazioni (audit log), report, statistiche, export CSV/XLSX (l'originale: niente audit log, REQ-ADMIN-05).
- E3. Contestazioni e assistenza dall'area cliente.
- E4. Cancellazione account con anonimizzazione (`deletion_pending`).
- E5. Chiusure dei campi per manutenzione + lista «Rimborsi da effettuare».
- E6. Spostamento della prenotazione da parte del cliente (l'originale prevede solo la cancellazione).
- E7. Prenotazioni speciali con etichetta, più fasce, prezzo personalizzato; serie ricorrenti (nascoste).
- E8. Strike manuali (nascosti), azzeramento degli strike al saldo, annullo pagamento che ripristina gli strike.
- E9. Dati in più: data di nascita, telefono cifrato (con rotazione delle chiavi).
- E10. Tessera stampabile con QR; sostituzione tessera (nascosta).
- E11. Prezzi e orari modificabili per campo con storico prezzi; testi della struttura in 4 lingue.
- E12. Reset di emergenza dell'admin da riga di comando.
- E13. `notification_outbox`: eventi registrati per un invio che non esiste (residuo di Telegram).

### Mancanze o differenze rispetto all'originale (da trattare dopo)
- M1. Inizi ogni 15 minuti (REQ-TIME-03) contro fasce fisse.
- M2. Scadenza della tessera: date inizio/fine, rinnovo, messaggio «Tessera scaduta», niente prenotazioni oltre la scadenza, avviso (REQ-MEM-03/05/07/08/09). Nel DB le tessere non hanno date.
- M3. Quota tessera 5 € (REQ-MEM-02) → collegata al punto 1 del brainstorming.
- M4. Notifiche avviate a mano dall'admin (REQ-NOT-01/02): oggi nessuna notifica.
- M5. Liberare il campo durante una sessione in corso (REQ-NS-04): non trovato.
- M6. Al blocco, eliminare le prenotazioni future (REQ-PAY-09): **verificato il 2026-12-14, non succede**; lo staff
  può solo cancellarle una per una, con le regole del socio.
- M7 (trovato il 2026-12-14). Cancellazione e spostamento straordinario dell'admin (REQ-ADM-01/02/03): oggi lo staff
  cancella e sposta con le regole del socio; senza costi solo con la chiusura del campo (da nascondere, E5); manca il motivo.

### Decisioni sulle mancanze
- M1 (deciso il 2026-12-14): **inizi liberi ogni 15 minuti**, i buchi tra le prenotazioni si accettano (opzione A).
  Le fasce fisse venivano da `requirments.txt:29` e `HANDOFF_PalleGirate_v2.md:81`, non dal cliente.
  *Mie proposte:* durate standard invariate (90/60); ogni prenotazione finisce entro le 23:00 (ultimo inizio calcio
  21:30, altri 22:00), come la v1; la prenotazione con etichetta inizia ogni 15 minuti e dura un multiplo della durata
  standard; spostamento con la stessa regola. Le prenotazioni esistenti cadono già sulla griglia dei 15 minuti.
  Bacheca e «Prenota» vanno ripensate: se ne parla ai punti 3, 5, 6.
  Spiegato all'utente: etichetta a multipli della durata standard così il prezzo resta tariffa × N (il prezzo diverso
  è nascosto); nello spostamento durata e prezzo li decide il campo di arrivo (es. tennis 18:00 → calcio 18:15–19:45, 60 €).
  Spostamento: **approvato** dall'utente. Etichetta: **riaperta** dall'utente, secondo cui per queste prenotazioni il
  prezzo lo decide il titolare «a tavolino» (le specifiche non ne parlano) → si discute se il prezzo diverso torna
  visibile e se la durata diventa libera.
  **Deciso il 2026-12-14 (opzione B):** prenotazione con etichetta a **durata libera**, inizio e fine a qualsiasi quarto
  d'ora; prezzo proposto **in proporzione alla tariffa** (es. tennis 3 h 30 = 63 €), che **solo l'admin** può cambiare,
  senza ostacoli. Sostituisce la regola dei multipli della durata standard e riporta visibile il prezzo diverso (solo
  per l'etichetta). *Mie proposte:* la nota sul prezzo diventa facoltativa; la reception può ancora creare prenotazioni
  con etichetta, ma solo al prezzo proposto.
- M2 (deciso il 2026-12-14): la tessera **dura un anno dall'attivazione** (opzione B). Dettagli sotto **approvati**
  dall'utente («il resto ok»). Il rinnovo si fa di persona ai campi e si può pagare in anticipo (es. una settimana
  prima, per poter prenotare oltre la vecchia scadenza): in quel caso l'anno nuovo parte dalla vecchia scadenza.
  *Mia proposta:* al rinnovo il numero di tessera resta lo stesso, cambia solo la scadenza.
- M3 + punto 1 (in corso, 2026-12-14). L'utente fa notare che la tessera non si fa nell'app. Le specifiche gli danno
  ragione: emissione e rinnovo di persona «al gabbiotto o nel punto incaricato» (MEM-02/05), l'admin registra poi il
  rinnovo e la validità; l'admin crea o associa l'account con l'«ID tessera» (MEM-04); tessera associativa con
  assicurazione, processi associativi fuori perimetro (§2.2). Numero generato dall'app e QR vengono da
  `requirments.txt:61-62`. *Mia proposta:* se la tessera si fa fuori, l'app non registra la quota (solo attivazione o
  rinnovo con la nuova scadenza). **Domanda aperta:** la tessera fisica ha già un suo numero (da inserire a mano)
  o il numero lo dà l'app? Da questo dipendono anche la stampa con QR (E10) e l'elenco «Da attivare».
  **Risposta dell'utente:** niente QR; il cliente vede il numero di tessera nella sua area (c'è già); la tessera fisica
  riporta nome, cognome, data di nascita e un codice univoco, generato dall'app lato staff.
  *Mie proposte (in playback):* il codice nasce all'attivazione in presenza, non alla registrazione online (oggi nasce
  alla registrazione, `insertNewCard`); formato di oggi (10 caratteri senza lettere ambigue); la stampa (E10) resta,
  senza QR e con la data di nascita; al rinnovo niente ristampa (sulla tessera non c'è la scadenza); la quota non si
  registra nell'app; resta la verifica del documento; chi non si presenta resta in «Da attivare».
  **Obiezione dell'utente («attieniti alle specifiche»):** se la tessera si fa al campo, nemmeno la richiesta si fa
  nell'app. Le specifiche non prevedono la registrazione online: l'account lo crea l'admin alla creazione della tessera
  (MEM-04, §11 n. 7). La quota non va registrata: MEM-05 chiede solo rinnovo e validità, PAY-03 riguarda le
  prenotazioni. La verifica del documento non è nelle specifiche: si toglie dalle proposte.
  **Deciso il 2026-12-14:**
  - account creato in reception insieme alla tessera, con password temporanea da cambiare al primo accesso: per
    l'utente è in linea con le specifiche. La **registrazione online si nasconde** e va nelle proposte;
  - la quota **non si registra** nell'app (le specifiche non chiedono né cassa né report: verificato, nessuna menzione);
  - niente verifica del documento.
  Effetto sul punto 1: niente elenco «Da attivare». La pagina «Nuovo cliente» fa già tutto in un passaggio (dati →
  codice, password temporanea mostrata una volta, stampa). *Mia proposta:* il punto 1 si chiude così, con in più la
  scadenza (M2) nella schermata finale e la stampa senza QR e con la data di nascita.

- M4 (deciso il 2026-12-14, opzione C): **solo un avviso dentro l'app del cliente**, niente canali esterni. Il cliente
  (l'ASD) i non paganti li va a cercare da solo. *Mie proposte (in playback):* l'area cliente continua a mostrare strike
  e importo da pagare (c'è già); in più un pulsante «Avvisa» per reception e admin (lista non pagate e scheda
  cliente) che mette un messaggio in evidenza nell'area del cliente, finché non paga; lo staff vede «avvisato il …».
  Il pulsante serve perché NOT-01/02 vogliono che l'avviso lo avvii l'admin.
- M5 (proposta, 2026-12-14): stretto alla lettera di NS-04, solo **a sessione in corso** (il caso delle note Q&A è la
  mancata presentazione, che si scopre solo dopo l'inizio; la cancellazione prima dell'inizio è M7). Pulsante
  «Libera il campo» nell'agenda per reception e admin; la prenotazione resta dovuta (NS-01: strike a fine fascia se non
  pagata); il campo è libero dal quarto d'ora successivo e la reception crea una prenotazione normale per chi subentra
  («cancella e ricrea» delle note).

- M4 e M5: proposte sopra **approvate** dall'utente il 2026-12-14.

- M6 (deciso il 2026-12-14, opzione A): al blocco (secondo strike) **tutte le prenotazioni future del cliente si
  cancellano in automatico, senza costi**; il cliente lo legge nella sua area. Approvate anche le due regole: le
  prenotazioni già pagate restano; quelle cancellate non tornano se il cliente salda o riceve un condono.
- M7 (in corso). *Mie proposte:* «Cancellazione straordinaria» solo admin, senza costi (niente debito né strike), senza
  limite delle 2 ore, con motivo obbligatorio che il cliente vede nella sua area (ADM-03, avviso solo in app come M4);
  se era pagata, rimborso in contanti con lo storno che c'è già. Lo spostamento dell'admin ignora le regole del socio
  (2 ore, 14 giorni) ma non i campi occupati né le sovrapposizioni del cliente.
  **Deciso il 2026-12-14 (opzione A):** lo spostamento lo decide l'admin, il socio lo vede nella sua area con il
  motivo e, se non gli va, lo cancella gratis anche sotto le 2 ore. Proposte sopra approvate.

**Mancanze M1–M7 chiuse il 2026-12-14.** Il punto 1 delle migliorie è chiuso (vedi M3 + punto 1).
Domande da fare al cliente raccolte in `docs/proposte-per-cliente.md`, sezione «Da confermare col cliente».

### Migliorie dell'utente
- Punto 4 (chiuso il 2026-12-14, **nessuna modifica**): oggi coincide con le specifiche (PAY-06/07 e note Q&A). Lo strike
  arriva a fine partita non pagata; anticipare il blocco colpirebbe chi sta venendo a pagare; con M6 il caso residuo
  è minimo.
- Punto 8 (in playback, 2026-12-14). Oggi (`account-deletion/service.ts`): con debito l'account va in
  `deletion_pending`, non prenota, può ritirare la richiesta; un job lo anonimizza quando il debito è saldato.
  *Mia proposta:* con debito la richiesta si **rifiuta** con il messaggio dell'importo da saldare in reception; niente
  stato di attesa; stesso calcolo del debito di oggi (debito aperto più partite iniziate e non pagate); senza debito
  tutto come oggi (prenotazioni future cancellate gratis, anonimizzazione subito). Eventuali richieste già in attesa: si
  completano al saldo, come promesso al cliente. Nota: tenere i dati finché c'è un debito è ammesso dal GDPR (art. 17.3.e).
  **Approvato** dall'utente il 2026-12-14.
- Punto 9 (in playback, 2026-12-14). Oggi: un solo campo `users.login`; per i clienti è l'email, per reception e admin
  un nome utente senza «@» (`STAFF_LOGIN_RE`, `cli/admin-create.ts`), così non si scontrano mai (A2). Le specifiche non
  dicono come si accede (§4.1, §11 n. 7 e 14). *Mie proposte:* login per tutti con email e password; la reception la crea
  l'admin con un'email e una password temporanea, l'admin nasce dal comando sul server con un'email; un'email vale per
  un solo account, quindi chi lavora in reception e gioca usa due email diverse; gli account staff esistenti ricevono
  un'email con l'aggiornamento (l'admin con il comando, la reception dall'admin); recupero password invariato.
  **Approvato** dall'utente il 2026-12-14. L'email **non** va sulla tessera (note Q&A: «eccetto per la mail basta
  mettere la tessera che contiene questi dati»; tessera persa = metà credenziali esposte; l'email può cambiare).
  La tessera resta: nome, cognome, data di nascita, codice.

Prossimi: punti di interfaccia 2, 3, 5, 6, 7. L'utente vuole farli con la skill **impeccable** (plugin scaricato ma
non abilitato in `~/.claude/settings.json` al 2026-12-14).

### Punti di logica ancora aperti (2026-12-14)
- Etichetta: confermare le due mie proposte (nota sul prezzo facoltativa; reception crea solo al prezzo proposto).
  **Nota: deciso** il 2026-12-14, resta **obbligatoria** come oggi quando il prezzo cambia. Spiegato all'utente che
  admin e reception sono account diversi (E1). Restano da confermare la reception al prezzo proposto e la modifica del
  prezzo da parte dell'admin anche dopo la creazione, finché non è pagata.
  **Deciso** il 2026-12-14: l'admin può cambiare il prezzo anche dopo, finché non è pagata, **lasciando traccia**.
  *Mia proposta:* la traccia sta nella scheda della prenotazione (prezzo vecchio → nuovo, data e ora, nota), visibile
  anche con lo storico nascosto.
  **Fatto nuovo dall'utente:** al gabbiotto c'è il titolare o un'altra persona, ma «sono sempre admin». Rimette in
  discussione E1 (ruolo reception visibile). **Deciso il 2026-12-14 (sostituisce E1):** account admin **unico e
  condiviso** come da specifiche (REQ-ADMIN-02); il ruolo **reception si nasconde** e va nelle proposte. Tutto ciò che
  sopra è detto «reception e admin» lo fa l'admin; nel punto 9 c'è una sola email dello staff; la traccia del prezzo
  dice quando e perché, non chi. La domanda sulla reception al prezzo proposto non si pone più.

### Revisione della lista «Da confermare col cliente» (in corso, 2026-12-14)
- Limite 3, direttiva dell'utente: «se ne ho tre nello stesso giorno non posso farne altre per i prossimi 14 giorni,
  se ne ho due posso farne ancora una». **Domanda aperta:** le prenotazioni già giocate liberano il posto (regola di oggi,
  3 attive) o contano per 14 giorni (3 in una finestra di 14 giorni)?
- L'utente considera già decisi prezzi dell'admin, 23:00 e durata della tessera → *proposta:* toglierli dalla lista,
  insieme allo spostamento straordinario; il blocco al terzo (PAY-10) si toglie: si blocca sempre al secondo, come
  dicono le note Q&A. Spiegati all'utente sito esistente e privacy.
- **Deciso** il 2026-12-14: limite = 3 prenotazioni attive nei prossimi 14 giorni, quelle giocate liberano subito il
  posto (regola di oggi, nessuna modifica). Blocco **sempre al secondo** strike (PAY-10 scartato). Tolti dalla lista
  anche prezzi dell'admin, 23:00, durata della tessera e spostamento straordinario. Nella lista restano sito esistente,
  password dell'account condiviso, privacy.
- Sito esistente: l'utente chiede chiarimenti (opzione «indirizzo a parte + collegamento», prevista dalle specifiche
  e già supportata da `docs/operations.md`, «Attivare l'HTTPS»).
- Privacy: l'utente chiede se basta un «accetta». *Mia proposta:* niente consenso obbligatorio (base giuridica: il
  rapporto associativo e il servizio, non il consenso); pagina «Privacy» con l'informativa dell'ASD, collegata da
  bacheca e area cliente; al primo accesso il cliente la vede una volta e preme «Ho letto» (si salva la data).
- **Deciso** il 2026-12-14: sito → direttive della v1 (indirizzo a parte, collegamento dal sito dell'ASD); privacy →
  la proposta sopra. **Parte di logica tutta decisa.**

Prossimo passo: scegliere come costruirla. Fatti: nessun meccanismo di interruttori per le funzioni (nascondere solo
i menu lascerebbe le API attive: `POST /api/auth/register` è pubblica); M1 tocca bacheca, prenotazione, spostamento,
agenda ed evento speciale, che saranno rifatti con impeccable. *Proposta:* interruttori che spengono interfaccia **e**
API; M1 insieme ai punti di interfaccia.
**Scelto** dall'utente il 2026-12-14: A su tutte e due (interruttori su interfaccia e API; M1 rimandato alla fase
dell'interfaccia con impeccable). Prossimo: documento di design della parte di logica in `docs/superpowers/specs/`.
  Fatti verificati: oggi il prezzo non si cambia dopo la creazione (`BookingDetailDialog` lo mostra solo); una
  prenotazione con etichetta finita e non segnata come pagata finisce nella lista «Non pagate» (`listUnpaid` non filtra
  le etichette).
- Informazioni sulla struttura in bacheca: **deciso** il 2026-12-14, il riquadro si nasconde anche in bacheca.
- Dati veri: **deciso** il 2026-12-14, i passaggi conservano i dati esistenti (scadenze delle tessere già attive, email
  dello staff, richieste di cancellazione in attesa, tessere in attesa dalla registrazione online).
  - valida fino al giorno prima dell'anniversario (attivata il 14/12/2026 → valida fino al 13/12/2027 compreso);
  - rinnovo prima della scadenza: l'anno nuovo parte dalla vecchia scadenza; dopo la scadenza: parte dal giorno del rinnovo;
  - rinnovano reception e admin, come l'attivazione;
  - non si prenota una partita che inizia dopo la scadenza; con tessera scaduta il messaggio è «Tessera scaduta»;
  - avviso nell'area cliente 30 giorni prima (nessuna notifica esce dall'app);
  - tessere già attive: scadenza calcolata dalla data di attivazione registrata.

Confronto completo requisito per requisito: `docs/superpowers/confronto-requisiti-2026-12-14.md`.
Note Q&A originali salvate in `docs/note-qa-cliente.md`.

### Note Q&A originali del cliente (incollate il 2026-10-30): cosa aggiungono
- E6 non è un extra: «il tesserato può spostare da un tipo di campo a un altro, se libero, col vincolo delle 2 ore».
- E8 in parte giustificato: «solo dopo aver pagato può tornare a prenotare» → l'azzeramento al saldo è voluto.
- Tariffe chiarite: prezzo per l'intera fascia standard (calcio 60 € / 90 min, ecc.).
- No-show: c'è sempre una persona che controlla presenza e pagamento. L'admin deve poter «sbloccare» un campo occupato (cancella e ricrea), senza il limite «solo a sessione in corso» → M5 più ampio.
- Limite: «non più di 3 prenotazioni all'attivo sulla giornata» → ambiguo (3 al giorno o 3 attive in totale?).
- Telefono: serve soprattutto vedere i campi occupati; prenotare da telefono non è indispensabile.
- Pagamento online: possibile in futuro («volendo»).
- Nessun limite sul numero di persone in campo.
- Nuovo extra richiesto: consiglio meteo al momento della prenotazione.

### Decisioni
- E1: **si tiene** il ruolo reception (visibile). *Superato il 2026-12-14: reception nascosta, account admin unico condiviso.*
- Regola generale: tutte le altre funzioni extra vanno in `docs/proposte-per-cliente.md`, da proporre dopo il mockup
  finale; il codice **non si elimina, si nasconde** dall'interfaccia (come D21).
- E6 tolto dagli extra (richiesto nelle note Q&A); azzeramento strike al saldo voluto (resta visibile).
- E13 (`notification_outbox`) è interno, non va nelle proposte.

- E4 cancellazione account e E9 data di nascita/telefono: **restano visibili**, tolti dalle proposte.
- E2 (anche il report incassi) ed E11 prezzi/orari: **nascosti** e proposti (non sono nelle specifiche originali:
  orari fissi 08–23, tariffe fisse, nessun report). Effetto sul punto 1: la quota non può finire «nei report incassi».
- E10 tessera stampabile: **resta visibile** per la reception (il cliente non stampa); la sostituzione resta nascosta e proposta.
- Lingue: interfaccia **solo IT ed EN** (anche bacheca e area cliente); DE e FR nascoste e proposte.

- E7 (deciso il 2026-12-14): **resta visibile** la prenotazione speciale **con etichetta**, che copre la prenotazione
  a nome dell'admin senza limiti (REQ-BOOK-05/11) e la cessione a un socio con l'etichetta come nota (REQ-BOOK-12).
  Durata libera e prezzo deciso dall'admin: vedi M1 sotto (rivisto lo stesso giorno). **Nascosti e proposti:**
  prenotazione speciale intestata a un cliente (salta i limiti del socio), serie ricorrenti.
- Annullo pagamento (deciso il 2026-12-14): **resta visibile** (REQ-PAY-04). Gli strike manuali restano nascosti e proposti.
- Le altre funzioni in più (E3 contestazioni, E5 chiusure e rimborsi, E12 reset di emergenza) seguono la regola
  generale: nascoste e proposte.

Revisione delle funzioni in più **conclusa**. Prossimo passo: le mancanze, da M1.

## Ordine di lavoro previsto
Punti uno alla volta, tutti alla pari: 1 → 4 → 8 → 9 → 2 → 3 → 5 → 6 → 7. Alla fine: documento di design in `docs/superpowers/specs/`, poi piano.
